import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mediaPage, parseMediaRequest, mediaDisplayName, mediaReceiptLabel, publicToolArgs } from '../../shared/listening.ts';
import { seedKeystore } from '../keystore.ts';
import { ffmpegBin } from '../media-binaries.ts';
import { mediaReply, mediaTarget, openMediaRead, prepareMediaRead } from './media-delivery.ts';
import { generateText, type ModelMessage } from 'ai';
import { createServerLanguageModel } from '../agent-runs/model';
import { apiListeningEnabled, executeListen, audioMessages } from './api';
import type { ServerApiTurnInput } from '../agent-runs/api-turn';
import { readMedia } from './media-read.ts';

const first = mediaPage(parseMediaRequest({ assetId: 'clip' }), 250, 20000);
assert.equal(first.nextStart, 12.25);
assert.equal(mediaPage(parseMediaRequest({ assetId: 'clip', fromSeconds: first.nextStart }), 250, 20000).startMs, first.endMs);
assert.throws(() => mediaPage(parseMediaRequest({ assetId: 'clip', fromSeconds: 4 }), 0, 4000));
assert.throws(() => parseMediaRequest({}));
for (const invalid of [{ fromSeconds: -1 }, { toSeconds: 0 }, { fps: 61 }, { fps: NaN }, { resolution: 4096 },
  { src: '/tmp/not-project-media' }, { modalities: [] }, { modalities: ['speech'] },
  { itemId: 'a', assetId: 'b' }, { cuts: true, fps: 4 }, { cuts: true, assetId: 'id' }]) {
  assert.throws(() => parseMediaRequest({ assetId: 'clip', ...invalid }));
}
assert.throws(() => mediaTarget({ timelineId: 'active' }, new Map([['view_asset_frames', null]])));
const controller = new AbortController();
const signal = controller.signal;
const dir = await mkdtemp(join(tmpdir(), 'occ-media-test-'));
try {
  seedKeystore({ MEDIA_DIR: dir });
  const file = join(dir, 'test.mp4');
  execFileSync(ffmpegBin(), ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=10:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-c:a', 'aac', file]);
  const request = parseMediaRequest({ assetId: 'example', fromSeconds: 0.25, toSeconds: 0.75 });
  const ticket = openMediaRead(request, signal);
  const body = { key: ticket.key, src: '/media/uploads/test.mp4', kind: 'video', lowerMs: 0, upperMs: 2000 };
  const receipt = await prepareMediaRead(body, signal);
  assert.equal(receipt.audioDurationSeconds, 0.5);
  assert.doesNotMatch(JSON.stringify(receipt), /base64|uploads|test.mp4/);
  await assert.rejects(prepareMediaRead(body, signal));
  const result = ticket.close()!;
  assert.equal(ticket.close(), undefined);
  const args = { assetId: 'example', audioReadTicket: ticket.key };
  assert.equal(mediaDisplayName('view_asset_frames', args), 'listen_media');
  assert.equal(mediaDisplayName('read_project', args), 'read_project');
  assert.deepEqual(publicToolArgs(args), { assetId: 'example' });
  assert.equal(mediaReceiptLabel({ ...receipt, targetName: 'demo' }), 'demo · 0.25–0.75 s · 🎧 0.5 s');
  const bytes = Buffer.from(result.audio!.audioUrl.split(',')[1]!, 'base64');
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8);
  assert.equal(bytes.readUInt32LE(40), 16_000);
  assert.equal(bytes.length, 16_044);
  assert.deepEqual(mediaReply(result).contentItems.map(item => item.type),
    ['inputText', 'inputAudio']);
  assert.equal(mediaReply({ ...result, audio: null }).success, false);
  assert.match(JSON.stringify(mediaReply({ ...result, audio: null })), /No sound was delivered/);
  for (const src of ['/media/uploads/..%2Ftest.mp4', file, 'https://example.org/test.mp4']) {
    await assert.rejects(readMedia(request, { ...body, src }, signal));
  }
  // Capture the actual provider payload, including the SDK's prepareStep hook.
  const originalFetch = globalThis.fetch;
  try {
    for (const provider of ['gemini', 'openai'] as const) {
      const model = provider === 'gemini' ? 'gemini-3.5-flash' : 'gpt-audio';
      const run = { model } as ServerApiTurnInput['run'];
      const input = { run, provider, apiMode: 'chat' as const };
      assert.equal(apiListeningEnabled(input), false);
      seedKeystore({ MEDIA_DIR: dir, AGENT_MODEL_CAPABILITY_OVERRIDES: JSON.stringify([
        { backend: 'api', provider, modelId: model, allowAudioInput: true },
      ]) });
      assert.equal(apiListeningEnabled(input), true);
      if (provider === 'openai') assert.equal(apiListeningEnabled({ ...input, apiMode: 'responses' }), false);
      const call = { toolName: 'listen_media', toolCallId: 'listen-1' };
      const metadata = await executeListen({ ...input, requestIndex: 1,
        activation: { current: { allSchemas: () => [{ name: 'view_asset_frames' }] } },
      } as unknown as ServerApiTurnInput, { ...request }, call.toolCallId, signal,
      async (name, payload) => {
        assert.equal(name, 'view_asset_frames');
        return prepareMediaRead({ ...body, key: payload.audioReadTicket }, signal);
      });
      const history: ModelMessage[] = [
        { role: 'user', content: 'listen' },
        { role: 'assistant', content: [{ type: 'tool-call', ...call, input: { assetId: 'example' } }] },
        { role: 'tool', content: [{ type: 'tool-result', ...call, output: { type: 'text', value: JSON.stringify(metadata) } }] },
      ];
      let wire = '';
      globalThis.fetch = async (_, init) => {
        wire = String(init?.body);
        return Response.json({ error: { message: 'captured' } }, { status: 400 });
      };
      await assert.rejects(generateText({
        model: createServerLanguageModel(provider, model, 'chat', 'http://127.0.0.1:49999'),
        messages: history, maxRetries: 0,
        prepareStep: ({ messages }) => ({ messages: audioMessages(run, 2, messages) }),
      }));
      assert.match(wire, provider === 'gemini' ? /inlineData/ : /input_audio/);
      assert.equal(wire.split(bytes.toString('base64')).length, 2);
      assert(!JSON.stringify(history).includes('UklGR'));
      assert(!JSON.stringify(audioMessages(run, 3, history)).includes('UklGR'));
    }
  } finally {
    globalThis.fetch = originalFetch;
    seedKeystore({ MEDIA_DIR: dir });
  }
  // Repeated AAC packets can produce more samples than the presentation
  // window. The decoder should preserve timing without dropping the page.
  execFileSync(ffmpegBin(), ['-v', 'error', '-stream_loop', '5', '-i', file,
    '-c', 'copy', join(dir, 'loop.mp4')]);
  const loop = await readMedia(parseMediaRequest({ assetId: 'loop' }),
    { ...body, src: '/media/uploads/loop.mp4', upperMs: 12_000 }, signal);
  assert.equal(loop.audio?.durationSeconds, 12);
  const quiet = join(dir, 'quiet.mp4');
  execFileSync(ffmpegBin(), ['-v', 'error', '-i', file, '-an', '-c:v', 'copy', quiet]);
  const silent = await readMedia(request, { ...body, src: '/media/uploads/quiet.mp4' }, signal);
  assert.equal(silent.audio, null);
  assert.match(JSON.stringify(mediaReply(silent)), /No sound was delivered/);
  const short = openMediaRead(parseMediaRequest({ assetId: 'clip', fromSeconds: 1, toSeconds: 3 }), signal);
  const partial = await prepareMediaRead({ ...body, key: short.key, upperMs: 3000 }, signal);
  assert.ok(partial.audioDurationSeconds >= 1 && partial.audioDurationSeconds < 1.1);
  assert.match(String(partial.gaps), /ended before/);
  short.close();
  const tail = await readMedia(parseMediaRequest({ assetId: 'clip', fromSeconds: 1.993 }), body, signal);
  assert.equal(tail.audio?.durationSeconds, 0.007);
  // A real edit at 1s. The original 440 Hz camera track is muted. The
  // 880 Hz layer joins the 660 Hz bed halfway through our nonzero range.
  const { setUploadsDirProvider } = await import('../plugins/export-rendering.ts');
  setUploadsDirProvider(() => dir);
  for (const hz of [660, 880]) {
    execFileSync(ffmpegBin(), ['-v', 'error', '-f', 'lavfi', '-i',
      `sine=frequency=${hz}:sample_rate=48000:duration=2`, join(dir, `${hz}.wav`)]);
  }
  const clip = { kind: 'video', name: 'test', src: body.src, track: 'V1', durationInFrames: 30, width: 320, height: 180 };
  const state = { fps: 30, width: 320, height: 180, fit: 'contain', selectedId: null, trackOrder: ['V1', 'A1', 'A2'],
    tracks: { V1: { kind: 'video', muted: true }, A1: { kind: 'audio' }, A2: { kind: 'audio' } },
    items: [
      { ...clip, id: 'first', startFrame: 0 },
      { ...clip, id: 'second', startFrame: 30, srcInFrame: 30 },
      { id: 'bed', name: 'bed', kind: 'audio', src: '/media/uploads/660.wav', track: 'A1', startFrame: 0, durationInFrames: 60 },
      { id: 'join', name: 'join', kind: 'audio', src: '/media/uploads/880.wav', track: 'A2', startFrame: 30, durationInFrames: 30, volume: 0.5 },
    ] };
  const mix = await readMedia(parseMediaRequest({ timelineId: 'active', fromSeconds: 0.5, toSeconds: 1.5 }),
    { state, upperMs: 2000 }, signal);
  const pcm = Buffer.from(mix.audio!.audioUrl.split(',')[1]!, 'base64');
  assert.equal(pcm.length, 32044);
  function amplitude(hz: number, offset: number) {
    let x = 0, y = 0;
    for (let i = 0; i < 4000; i++) {
      const sample = pcm.readInt16LE(44 + 2 * (offset + i));
      const angle = 2 * Math.PI * i * hz / 16000;
      x += sample * Math.cos(angle);
      y += sample * Math.sin(angle);
    }
    return Math.hypot(x, y) / 2000;
  }
  assert.ok(amplitude(440, 2000) < 20 && amplitude(440, 10_000) < 20, 'muted camera must not leak');
  assert.ok(amplitude(660, 2000) > 1000 && amplitude(880, 2000) < 20, 'only the bed before the cut');
  assert.ok(Math.abs(amplitude(880, 10_000) / amplitude(660, 10_000) - 0.5) < 0.03, 'half-volume second layer');

  // Play a two-second track at 2x inside a nested sequence with fades.
  const child = { ...state, id: 'child', name: 'child', order: 1, items: [
    { ...state.items[2], playbackRate: 2, durationInFrames: 30, fadeInFrames: 10, fadeOutFrames: 10 },
  ] };
  const root = { ...state, id: 'root', name: 'root', order: 0, tracks: { V1: { kind: 'video' } }, trackOrder: ['V1'],
    items: [{ id: 'nested', name: 'nested', kind: 'sequence', timelineId: child.id, track: 'V1', startFrame: 0, durationInFrames: 30 }] };
  const project = { activeTimelineId: root.id, timelines: [root, child], assets: [], mediaFolders: [] };
  const listen = parseMediaRequest({ timelineId: 'active' });
  const nested = await readMedia(listen, { state: root, project, timelineId: root.id, upperMs: 1000 }, signal);
  const track = Buffer.from(nested.audio!.audioUrl.split(',')[1]!, 'base64');
  const peak = (from: number) => {
    let max = 0;
    for (let i = from; i < from + 800; i++) max = Math.max(max, Math.abs(track.readInt16LE(44 + i * 2)));
    return max;
  };
  assert.equal(track.length, 32044);
  assert.ok(peak(7500) > 500 && peak(0) < peak(7500) * 0.5 && peak(15000) < peak(7500) * 0.5);
  await assert.rejects(readMedia(listen, { state: root, project: { ...project, timelines: [root] },
    timelineId: root.id, upperMs: 1000 }, signal));
  const cancelled = openMediaRead(request, signal);
  controller.abort();
  await assert.rejects(prepareMediaRead({ ...body, key: cancelled.key }, signal));
  assert.equal(cancelled.close(), undefined);
} finally {
  const { disposeServeBundle } = await import('../../remotion/serve-bundle.mjs');
  await disposeServeBundle();
  await rm(dir, { recursive: true, force: true });
}
console.log('Audio listening: interval alignment, WAV, draft mix and one-time delivery passed');
