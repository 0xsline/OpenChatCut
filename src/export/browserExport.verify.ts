import assert from 'node:assert/strict';
import { clearExportHistory, listExportHistory } from '../persist/exportHistoryStore';
import { docFromTimeline } from '../persist/projectStore';
import type { TimelineState } from '../editor/types';

import {
  browserScaledExportDimensions,
  browserTimelineBlocker,
  BROWSER_STALL_REASON,
  exportVideoWithFallback,
  isAbortError,
  renderTimelineInBrowser,
  WINDOWS_MULTISTREAM_WEBCODECS_BLOCKER,
  type BrowserExportAttempt,
} from './browserExport';
import type { ExportDestination } from './exportDestination';
import { saveBrowserResult, type VideoExportContext } from './videoExportOperation';
import { DEFAULT_RENDER_TIMEOUT_MS, resolveRenderTimeout } from '../../remotion/render-timeout.mjs';
interface Deferred<Value> {
  promise: Promise<Value>;
  resolve(value?: Value): void;
}

function deferred<Value>(): Deferred<Value> {
  let resolvePromise!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolve) => { resolvePromise = resolve; });
  return {
    promise,
    resolve: (value) => { resolvePromise(value as Value); },
  };
}

const state: TimelineState = {
  fps: 30,
  width: 1920,
  height: 1080,
  selectedId: null,
  items: [{
    id: 'solid_1',
    track: 'V1',
    startFrame: 0,
    durationInFrames: 60,
    name: 'Background',
    kind: 'solid',
    props: { color: '#111111' },
  }],
};

/**
 * The browser renders through @remotion/web-renderer, which sizes its canvas
 * with Math.ceil(dimension * scale): any scale is fine as long as both ceilings
 * are even (H.264 with yuv420p rejects an odd side). Unlike the local renderer,
 * this route is not limited to exact multiples of the aspect ratio, which is why
 * it can export canvases like 1366x768 at 480p when the server cannot.
 */
function assertRenderable(
  source: { width: number; height: number },
  resolution: Parameters<typeof browserScaledExportDimensions>[1],
  label: string,
): { width: number; height: number; scale: number } {
  const actual = browserScaledExportDimensions(source, resolution);
  assert.equal(Math.ceil(source.width * actual.scale), actual.width, `${label}: width ceiling lands on the plan`);
  assert.equal(Math.ceil(source.height * actual.scale), actual.height, `${label}: height ceiling lands on the plan`);
  assert.equal(actual.width % 2, 0, `${label}: width is even`);
  assert.equal(actual.height % 2, 0, `${label}: height is even`);
  assert.ok(actual.scale <= 16, `${label}: web-renderer rejects scale > 16`);
  return actual;
}

function assertBrowserDimensions(
  source: { width: number; height: number },
  resolution: Parameters<typeof browserScaledExportDimensions>[1],
  expected: { width: number; height: number },
): void {
  const actual = assertRenderable(source, resolution, `${source.width}x${source.height} ${String(resolution)}`);
  assert.deepEqual({ width: actual.width, height: actual.height }, expected);
}

assertBrowserDimensions(state, '4k', { width: 3840, height: 2160 });
assertBrowserDimensions(state, '1080p', { width: 1920, height: 1080 });
assertBrowserDimensions(state, '720p', { width: 1280, height: 720 });
assertBrowserDimensions(state, '480p', { width: 854, height: 480 });
assertBrowserDimensions({ width: 1080, height: 1920 }, '4k', { width: 2160, height: 3840 });
assertBrowserDimensions({ width: 1080, height: 1920 }, '480p', { width: 480, height: 854 });

// Canvases whose reduced aspect ratio leaves the local renderer no exact size
// near the preset (1366x768 has gcd 2, so it can only render at integer
// scales) still downscale here.
assertBrowserDimensions({ width: 1366, height: 768 }, '480p', { width: 854, height: 480 });
assertBrowserDimensions({ width: 1366, height: 768 }, '720p', { width: 1280, height: 720 });
assertBrowserDimensions({ width: 750, height: 1334 }, '1080p', { width: 1080, height: 1920 });
assertBrowserDimensions({ width: 1000, height: 563 }, '480p', { width: 852, height: 480 });

// A 2.69:1 anamorphic scope timeline at 4k: the 5808x2160 frame is fine here
// (ceil sizing), but exceeds the 4096 px hardware H.264 cap, so the encoder
// is asked for software rather than failing after the frames are rendered.
const scope4k = assertRenderable({ width: 1920, height: 714 }, '4k', 'scope 4k');
assert.deepEqual({ width: scope4k.width, height: scope4k.height }, { width: 5808, height: 2160 });

// Tiny canvases clamp at the largest scale the renderer accepts instead of throwing.
assertBrowserDimensions({ width: 100, height: 100 }, '4k', { width: 1600, height: 1600 });

assertRenderable({ width: 854, height: 480 }, '4k', '480p source upscaled');
assertRenderable({ width: 100, height: 138 }, '4k', 'odd portrait');
assertRenderable({ width: 25, height: 45 }, '4k', 'tiny narrow');
assertRenderable({ width: 1918, height: 1080 }, '4k', 'off-by-two width');
assertRenderable({ width: 3840, height: 1600 }, '4k', 'ultrawide 2.4:1');




let loaderCalls = 0;
const retimed = await renderTimelineInBrowser({
  state,
  codec: 'h264',
  resolution: '1080p',
  fps: 60,
  loadRenderer: async () => {
    loaderCalls += 1;
    return {} as never;
  },
});
assert.equal(retimed.status, 'unsupported');
assert.equal(loaderCalls, 0, 'frame-rate mismatch must not load the browser renderer');

// Real-render verification in this branch proved web-renderer's WebCodecs path
// reliably captures WebGL clip effects and GLSL transitions (1080p × 360f,
// zero black frames, distinct per-frame content). So a timeline carrying them is
// NO LONGER barred from the fast browser-export path — it must yield null.
assert.equal(browserTimelineBlocker({
  ...state,
  items: [{ ...state.items[0], effects: [{ id: 'fx_1', assetId: 'builtin:fx-bloom' }] }],
}), null, 'WebGL clip effect must not block the browser fast-export path');

assert.equal(browserTimelineBlocker({
  ...state,
  items: [
    { ...state.items[0], id: 'video_1', kind: 'video', src: '/a.mp4' },
    { ...state.items[0], id: 'video_2', kind: 'video', src: '/b.mp4', startFrame: 60 },
  ],
  transitions: [{
    id: 'transition_1',
    type: 'organic-dissolve',
    durationInFrames: 10,
    outgoingItemId: 'video_1',
    incomingItemId: 'video_2',
    trackId: 'V1',
  }],
}), null, 'GLSL transition must not block the browser fast-export path');

const overlappingVideos: TimelineState = {
  ...state,
  items: [
    { ...state.items[0]!, id: 'video_1', kind: 'video', src: '/a.mp4', startFrame: 0, durationInFrames: 90 },
    { ...state.items[0]!, id: 'video_2', kind: 'video', src: '/b.mp4', startFrame: 30, durationInFrames: 90 },
  ],
};
assert.equal(
  browserTimelineBlocker(overlappingVideos, undefined, undefined, 'Win32'),
  WINDOWS_MULTISTREAM_WEBCODECS_BLOCKER,
  'Windows must keep overlapping video sources off the WebCodecs browser route',
);
assert.equal(
  browserTimelineBlocker({ ...overlappingVideos, items: overlappingVideos.items.map((item) => ({ ...item, startFrame: item.id === 'video_1' ? 0 : 90 })) }, undefined, undefined, 'Win32'),
  null,
  'sequential video clips do not exhaust the simultaneous WebCodecs decoder pool',
);
assert.equal(
  browserTimelineBlocker(overlappingVideos, undefined, undefined, 'Linux x86_64'),
  null,
  'the Windows D3D11 decoder guard must not change other platforms',
);

// Nested sequences are sampled through srcInFrame/playbackRate: a trimmed
// sequence can overlap a clip even when its item box does not.
const child = docFromTimeline({
  fps: 30, width: 1920, height: 1080, selectedId: null, trackOrder: ['V1'],
  tracks: { V1: { kind: 'video' } },
  items: [{ ...state.items[0]!, id: 'child_video', kind: 'video', src: '/child.mp4', startFrame: 0, durationInFrames: 60 }],
});
const nestedState: TimelineState = {
  ...state,
  tracks: { V1: { kind: 'video' }, V2: { kind: 'video' } },
  items: [
    { ...state.items[0]!, id: 'video_1', kind: 'video', src: '/a.mp4', startFrame: 0, durationInFrames: 60, track: 'V1' },
    {
      ...state.items[0]!, id: 'seq_1', kind: 'sequence', timelineId: child.activeTimelineId,
      startFrame: 100, durationInFrames: 30, srcInFrame: 60, playbackRate: 1, track: 'V2',
    },
  ],
};
assert.equal(
  browserTimelineBlocker(nestedState, child, undefined, 'Win32'),
  WINDOWS_MULTISTREAM_WEBCODECS_BLOCKER,
  'a sequence trimmed into the clip window still overlaps after the srcInFrame mapping',
);
// A hidden track renders nothing, so it cannot exhaust the decoder pool.
assert.equal(
  browserTimelineBlocker({ ...nestedState, tracks: { V1: { kind: 'video' }, V2: { kind: 'video', hidden: true } } },
    undefined, undefined, 'Win32'),
  null,
  'hidden tracks do not count as overlapping video sources',
);

const capabilityCalls: Array<Record<string, unknown>> = [];
const renderCalls: Array<Record<string, unknown>> = [];
const progressSnapshots: number[] = [];
const blob = new Blob(['browser-video'], { type: 'video/mp4' });
const runtime = {
  canRenderMediaOnWeb: async (options: Record<string, unknown>) => {
    capabilityCalls.push(options);
    return {
      canRender: true,
      issues: [],
      resolvedVideoCodec: options.videoCodec,
      resolvedAudioCodec: options.audioCodec,
      resolvedOutputTarget: 'arraybuffer',
    };
  },
  renderMediaOnWeb: async (options: Record<string, unknown>) => {
    renderCalls.push(options);
    const onProgress = options.onProgress as undefined | ((value: Record<string, unknown>) => void);
    onProgress?.({ progress: 0.5, encodedFrames: 30, renderedFrames: 31, doneIn: null, renderEstimatedTime: 100 });
    return { getBlob: async () => blob, internalState: {} };
  },
};
const loadComposition = async () => ({ TimelineComposition: () => null });
// Node has no WebCodecs; these renders stand in a browser whose encoder accepts
// the config (browserEncoderProbe.verify.ts covers a rejecting one).
const probeVideoEncoder = async () => ({ supported: true });

const rendered = await renderTimelineInBrowser({
  state,
  codec: 'h264',
  resolution: '720p',
  fps: 30,
  onProgress: (progress) => progressSnapshots.push(progress.progress),
  loadRenderer: async () => runtime as never,
  loadComposition,
  probeVideoEncoder,
});
assert.equal(rendered.status, 'rendered');
if (rendered.status === 'rendered') assert.equal(await rendered.blob.text(), 'browser-video');
assert.deepEqual(progressSnapshots, [0.5]);
assert.deepEqual(capabilityCalls[0], {
  container: 'mp4',
  videoCodec: 'h264',
  audioCodec: 'aac',
  width: 1280,
  height: 720,
  videoBitrate: 'high',
  audioBitrate: 'high',
});
assert.equal(renderCalls[0].container, 'mp4');
assert.equal(renderCalls[0].scale, browserScaledExportDimensions(state, '720p').scale);
assert.equal((renderCalls[0].inputProps as { browserRenderer: boolean }).browserRenderer, true);

// The per-frame budget must be handed to the web renderer explicitly. Left off,
// it falls back to Remotion's 30s default and delayRender reports 30s minus its
// own 2s buffer — the "not cleared after 28000ms" export failure on sources
// that are merely slow to open, while the same project rendered fine on the
// local engine. Both engines read the same constant so they cannot drift apart.
assert.equal(
  renderCalls[0].delayRenderTimeoutInMilliseconds,
  DEFAULT_RENDER_TIMEOUT_MS,
  'browser export must pass the shared per-frame budget, not inherit Remotion\'s 30s default',
);
assert.equal(
  renderCalls[0].delayRenderTimeoutInMilliseconds,
  resolveRenderTimeout(undefined),
  'the browser budget must match what the local renderer resolves by default',
);

await renderTimelineInBrowser({
  state,
  codec: 'vp8',
  resolution: '1080p',
  fps: 30,
  videoBitrate: 12_000_000,
  loadRenderer: async () => runtime as never,
  loadComposition,
  probeVideoEncoder,
});
assert.equal(capabilityCalls[1].container, 'webm');
assert.equal(capabilityCalls[1].audioCodec, 'opus');
assert.equal(capabilityCalls[1].videoBitrate, 12_000_000);
assert.equal(renderCalls[1].videoBitrate, 12_000_000);

// GPU H.264 decoders that cap open frames froze renders at frame 8: decoders
// configured during a browser render must ask for software decoding, and ones
// configured outside it (live preview) must be left alone.
const configured: (string | undefined)[] = [];
class FakeVideoDecoder { configure(config: { hardwareAcceleration?: string }) { configured.push(config.hardwareAcceleration); } }
(globalThis as { VideoDecoder?: unknown }).VideoDecoder = FakeVideoDecoder;
await renderTimelineInBrowser({
  state, codec: 'h264', resolution: '720p', fps: 30, loadComposition, probeVideoEncoder,
  loadRenderer: async () => ({
    ...runtime,
    renderMediaOnWeb: async (options: Record<string, unknown>) => {
      await Promise.resolve();
      new FakeVideoDecoder().configure({ hardwareAcceleration: 'no-preference' });
      return runtime.renderMediaOnWeb(options);
    },
  }) as never,
});
new FakeVideoDecoder().configure({ hardwareAcceleration: 'no-preference' });
assert.deepEqual(configured, ['prefer-software', 'no-preference']);

// A decoder that stops producing frames never errors. The watchdog must turn the
// silent hang into a normal (non-abort) error so the export falls back to the
// server renderer, while each progress tick keeps a slow-but-moving render alive.
const stallStarted = Date.now();
await assert.rejects(renderTimelineInBrowser({
  state, codec: 'h264', resolution: '720p', fps: 30, stallMs: 50, probeVideoEncoder,
  loadRenderer: async () => ({
    ...runtime,
    renderMediaOnWeb: (options: Record<string, unknown>) => new Promise((_resolve, reject) => {
      const tick = options.onProgress as (value: Record<string, unknown>) => void;
      const timer = setInterval(() => tick({ renderedFrames: 1 }), 30);
      setTimeout(() => clearInterval(timer), 120);
      (options.signal as AbortSignal).addEventListener('abort', () => reject(new Error('renderMediaOnWeb() was cancelled')));
    }),
  }) as never,
  loadComposition,
}), (error: unknown) => !isAbortError(error) && (error as Error).message === BROWSER_STALL_REASON);
assert.ok(Date.now() - stallStarted >= 120, 'progress ticks must reset the stall timer');

const unsupported = await renderTimelineInBrowser({
  state,
  codec: 'h264',
  resolution: '1080p',
  fps: 30,
  loadRenderer: async () => ({
    ...runtime,
    canRenderMediaOnWeb: async () => ({
      canRender: false,
      issues: [{ type: 'webcodecs-unavailable', severity: 'error', message: 'WebCodecs unavailable' }],
      resolvedVideoCodec: null,
      resolvedAudioCodec: null,
      resolvedOutputTarget: 'arraybuffer',
    }),
  }) as never,
  loadComposition,
});
assert.deepEqual(unsupported, {
  status: 'unsupported',
  reason: 'WebCodecs unavailable',
  issues: ['WebCodecs unavailable'],
});

let serverCalls = 0;
const browserResult = await exportVideoWithFallback({
  browser: async () => ({ status: 'rendered', blob, issues: [] }),
  server: async () => { serverCalls += 1; return 'server'; },
});
assert.equal(browserResult.engine, 'browser');
assert.equal(serverCalls, 0);

let fallbackReason = '';
const serverResult = await exportVideoWithFallback({
  browser: async () => ({ status: 'unsupported', reason: 'unsupported timeline', issues: [] }),
  server: async () => { serverCalls += 1; return 'server'; },
  onFallback: (reason) => { fallbackReason = reason; },
});
assert.equal(serverResult.engine, 'server');
assert.equal(fallbackReason, 'unsupported timeline');
assert.equal(serverCalls, 1);

const failedBrowserResult = await exportVideoWithFallback({
  browser: async () => { throw new Error('encoder failed'); },
  server: async () => { serverCalls += 1; return 'server'; },
});
assert.equal(failedBrowserResult.engine, 'server');
assert.equal(serverCalls, 2);

await assert.rejects(
  exportVideoWithFallback({
    browser: async () => { throw new DOMException('cancelled', 'AbortError'); },
    server: async () => { serverCalls += 1; return 'server'; },
  }),
  (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
);
assert.equal(serverCalls, 2, 'cancel must never start a server fallback job');

interface BrowserDeliveryContextOptions {
  autoQaEnabled: boolean;
  destination: ExportDestination;
  markTargetCommitted?: () => void;
  verifyCompletedExport?: VideoExportContext['verifyCompletedExport'];
}

function browserDeliveryContext(options: BrowserDeliveryContextOptions): VideoExportContext {
  return {
    autoQaEnabled: options.autoQaEnabled,
    browserAbortRef: { current: null },
    beginTargetCommit: () => undefined,
    endTargetCommit: () => undefined,
    destination: options.destination,
    exportServerVideo: async () => ({}),
    markTargetCommitted: options.markTargetCommitted ?? (() => undefined),
    options: {
      state,
      projectId: 'project-browser-lifecycle',
      projectName: 'Lifecycle',
      base: 'browser-lifecycle',
      tab: 'video',
      codec: 'h264',
      resolution: '1080p',
      fps: 30,
      subtitleFormat: 'srt',
      subtitleCaptions: null,
      nleFormat: 'fcp_xml',
      includeMg: false,
      mgItems: [],
      onClose: () => undefined,
    },
    setBusy: () => undefined,
    setEngineInfo: () => undefined,
    setEngineReason: () => undefined,
    setProgress: () => undefined,
    setQa: () => undefined,
    setRenderEngine: () => undefined,
    t: (key) => key,
    verifyCompletedExport: options.verifyCompletedExport ?? (async () => undefined),
  };
}

const browserEngine = {
  id: 'browser-webcodecs',
  label: 'WebCodecs',
  hardware: true,
  transport: 'browser',
} as const;
const renderedAttempt: Extract<BrowserExportAttempt, { status: 'rendered' }> = {
  status: 'rendered',
  blob,
  issues: [],
};

await clearExportHistory();
const beforeWriteController = new AbortController();
beforeWriteController.abort(new DOMException('cancelled', 'AbortError'));
let beforeWriteCalls = 0;
let beforeWriteCommits = 0;
const beforeWriteDestination: ExportDestination = {
  type: 'browser-file',
  label: 'browser-lifecycle.mp4',
  handle: {
    kind: 'file',
    name: 'browser-lifecycle.mp4',
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({
      write: async () => { beforeWriteCalls += 1; },
      close: async () => undefined,
    }),
  },
};
await assert.rejects(
  saveBrowserResult(
    browserDeliveryContext({
      autoQaEnabled: false,
      destination: beforeWriteDestination,
      markTargetCommitted: () => { beforeWriteCommits += 1; },
    }),
    renderedAttempt,
    browserEngine,
    performance.now(),
    beforeWriteController.signal,
  ),
  (error) => error instanceof DOMException && error.name === 'AbortError',
);
assert.equal(beforeWriteCalls, 0, 'rendered output cancelled before save never opens the writer');
assert.equal(beforeWriteCommits, 0);
assert.equal((await listExportHistory()).length, 0);

await clearExportHistory();
const deliveryOriginalFetch = globalThis.fetch;
const qaStarted = deferred<void>();
const qaGate = deferred<void>();
const qaController = new AbortController();
let stagedCleanup = 0;
let qaWrites = 0;
let qaCommits = 0;
globalThis.fetch = (async (input, init) => {
  const url = String(input);
  if (url.startsWith('/export/stage?')) {
    assert.equal(init?.signal, qaController.signal);
    return Response.json({
      path: '/media/uploads/openchatcut-export-stage-browser-lifecycle.mp4',
      sizeBytes: blob.size,
    });
  }
  if (url.startsWith('/export/stage/')) {
    stagedCleanup += 1;
    return new Response(null, { status: 204 });
  }
  throw new Error(`unexpected request: ${url}`);
}) as typeof fetch;
const qaDestination: ExportDestination = {
  type: 'browser-file',
  label: 'browser-lifecycle.mp4',
  handle: {
    kind: 'file',
    name: 'browser-lifecycle.mp4',
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({
      write: async () => { qaWrites += 1; },
      close: async () => undefined,
    }),
  },
};
const qaSaving = saveBrowserResult(
  browserDeliveryContext({
    autoQaEnabled: true,
    destination: qaDestination,
    markTargetCommitted: () => { qaCommits += 1; },
    verifyCompletedExport: async (_completed, signal) => {
      assert.equal(signal, qaController.signal);
      qaStarted.resolve();
      await qaGate.promise;
    },
  }),
  renderedAttempt,
  browserEngine,
  performance.now(),
  qaController.signal,
);
await qaStarted.promise;
qaController.abort(new DOMException('cancelled', 'AbortError'));
qaGate.resolve();
await assert.rejects(
  qaSaving,
  (error) => error instanceof DOMException && error.name === 'AbortError',
);
globalThis.fetch = deliveryOriginalFetch;
assert.equal(stagedCleanup, 1, 'cancelled browser QA removes its staged export');
assert.equal(qaWrites, 0, 'cancelled browser QA never writes the destination');
assert.equal(qaCommits, 0);
assert.equal((await listExportHistory()).length, 0);

await clearExportHistory();
const writeStarted = deferred<void>();
const writeGate = deferred<void>();
const writeController = new AbortController();
let writerAborts = 0;
let writerCloses = 0;
let writeCommits = 0;
const pendingWriteDestination: ExportDestination = {
  type: 'browser-file',
  label: 'browser-lifecycle.mp4',
  handle: {
    kind: 'file',
    name: 'browser-lifecycle.mp4',
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({
      write: async () => {
        writeStarted.resolve();
        await writeGate.promise;
      },
      close: async () => { writerCloses += 1; },
      abort: async () => { writerAborts += 1; },
    }),
  },
};
const pendingWrite = saveBrowserResult(
  browserDeliveryContext({
    autoQaEnabled: false,
    destination: pendingWriteDestination,
    markTargetCommitted: () => { writeCommits += 1; },
  }),
  renderedAttempt,
  browserEngine,
  performance.now(),
  writeController.signal,
);
await writeStarted.promise;
writeController.abort(new DOMException('cancelled', 'AbortError'));
writeGate.resolve();
await assert.rejects(
  pendingWrite,
  (error) => error instanceof DOMException && error.name === 'AbortError',
);
assert.equal(writerAborts, 1, 'pending browser destination write aborts once');
assert.equal(writerCloses, 0);
assert.equal(writeCommits, 0);
assert.equal((await listExportHistory()).length, 0);

await clearExportHistory();
const committedCloseStarted = deferred<void>();
const committedCloseGate = deferred<void>();
const committedController = new AbortController();
let normalWrites = 0;
let normalCloses = 0;
let normalCommits = 0;
let normalAborts = 0;
const normalDestination: ExportDestination = {
  type: 'browser-file',
  label: 'browser-lifecycle.mp4',
  handle: {
    kind: 'file',
    name: 'browser-lifecycle.mp4',
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    createWritable: async () => ({
      write: async () => { normalWrites += 1; },
      close: async () => {
        normalCloses += 1;
        committedCloseStarted.resolve();
        await committedCloseGate.promise;
      },
      abort: async () => { normalAborts += 1; },
    }),
  },
};
const committedSaving = saveBrowserResult(
  browserDeliveryContext({
    autoQaEnabled: false,
    destination: normalDestination,
    markTargetCommitted: () => { normalCommits += 1; },
  }),
  renderedAttempt,
  browserEngine,
  performance.now(),
  committedController.signal,
);
await committedCloseStarted.promise;
committedController.abort(new DOMException('late cancellation', 'AbortError'));
committedCloseGate.resolve();
await committedSaving;
const historyTick = deferred<void>();
setTimeout(() => { historyTick.resolve(); }, 0);
await historyTick.promise;
assert.equal(normalWrites, 1);
assert.equal(normalCloses, 1);
assert.equal(normalAborts, 1);
assert.equal(normalCommits, 1);
assert.equal((await listExportHistory()).some((entry) => entry.name === 'browser-lifecycle.mp4'), true);

const controller = new AbortController();
controller.abort();
await assert.rejects(
  renderTimelineInBrowser({ state, codec: 'h264', resolution: '1080p', fps: 30, signal: controller.signal }),
  (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
);

console.log('browser export check passed');

let terminalAttempts = 0;
await assert.rejects(exportVideoWithFallback({
  browser: async () => ({ status: 'unsupported', reason: 'no WebCodecs', issues: [] }),
  server: async () => { terminalAttempts++; throw new Error('local encoder stopped'); },
}), /local encoder stopped/);
assert.equal(terminalAttempts, 1, 'failed server fallback must not submit the same job twice');
