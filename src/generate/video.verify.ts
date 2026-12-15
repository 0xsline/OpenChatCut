import assert from 'node:assert/strict';
import type { TimelineState } from '../editor/types';
import {
  GenerationReferencePreflightError,
  preflightGenerationReferences,
  submitVideo,
  type GenerationReference,
} from './video';
import { trackGenerationProgress } from './progress';

const state = {
  fps: 25,
  width: 1920,
  height: 1080,
  tracks: [],
  items: [{
    id: 'clip-1',
    track: 'V1',
    startFrame: 50,
    durationInFrames: 50,
    name: 'Trimmed source',
    kind: 'video',
    src: '/media/uploads/source.mp4',
    srcInFrame: 100,
    playbackRate: 2,
    sourceRevision: 'clip-revision-2',
  }],
  assets: [{
    id: 'asset-1',
    name: 'Source master',
    kind: 'video',
    src: '/media/uploads/source.mp4',
    durationInFrames: 600,
    sourceRevision: 'asset-revision-1',
  }],
} as unknown as TimelineState;

const originalFetch = globalThis.fetch;
let submitted: Record<string, unknown> | undefined;
globalThis.fetch = (async (_input, init) => {
  submitted = JSON.parse(String(init?.body)) as Record<string, unknown>;
  return new Response(JSON.stringify({
    operationId: submitted.operationId,
    jobId: submitted.operationId,
    status: 'queued',
    provider: 'kling',
    providerTaskId: 'provider-1',
  }), { status: 202, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

try {
  await submitVideo({
    operationId: 'operation-1',
    model: 'kling',
    prompt: 'Keep the visible action',
    refVideos: ['clip-1'],
  }, state);
} finally {
  globalThis.fetch = originalFetch;
}

const references = submitted?.generationReferences as GenerationReference[];
assert.equal(references.length, 1);
assert.deepEqual(references[0], {
  kind: 'timeline-slice',
  role: 'reference-video',
  assetId: 'asset-1',
  itemId: 'clip-1',
  path: '/media/uploads/source.mp4',
  sourceRevision: 'clip-revision-2',
  srcInFrame: 100,
  srcOutFrame: 200,
  playbackRate: 2,
  timelineDurationInFrames: 50,
  fps: 25,
}, 'a timeline reference must retain its visible source window instead of falling back to the full asset');
assert.deepEqual(submitted?.sourceRevisions, ['clip-revision-2']);

assert.throws(
  () => preflightGenerationReferences('kling', [{
    kind: 'asset-master',
    role: 'reference-audio',
    assetId: 'audio-1',
    path: '/media/uploads/reference.wav',
  }]),
  (error: unknown) => error instanceof GenerationReferencePreflightError
    && error.issues.some((issue) => issue.code === 'kling_audio_unsupported'),
  'unsupported provider/model/role combinations must fail before fetch',
);

// byteplus (BytePlus ModelArk Seedance) shares seedance2's reference limits.
assert.throws(
  () => preflightGenerationReferences('byteplus', [
    { kind: 'asset-master', role: 'last-frame', assetId: 'img-1', path: '/media/uploads/last.jpg' },
    { kind: 'asset-master', role: 'reference-image', assetId: 'img-2', path: '/media/uploads/ref.jpg' },
  ]),
  (error: unknown) => error instanceof GenerationReferencePreflightError
    && error.issues.some((issue) => issue.code === 'seedance_last_frame_conflict'),
  'byteplus lastFrame cannot combine with reference arrays, same as seedance2',
);

// Generative edit mode: source resolution/clamping, request shape, and clear errors.
const editState = {
  ...state,
  assets: [
    ...(state.assets ?? []),
    {
      id: 'img-1', name: 'Reference still', kind: 'image',
      src: '/media/uploads/ref.jpg', durationInFrames: 1,
    },
  ],
} as unknown as TimelineState;

let editSubmitted: Record<string, unknown> | undefined;
globalThis.fetch = (async (_input, init) => {
  editSubmitted = JSON.parse(String(init?.body)) as Record<string, unknown>;
  return new Response(JSON.stringify({
    operationId: editSubmitted.operationId,
    jobId: editSubmitted.operationId,
    status: 'queued',
    provider: 'fal',
    providerTaskId: 'fal:edit-task',
  }), { status: 202, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

try {
  const editResult = await submitVideo({
    operationId: 'operation-edit-1',
    model: 'fal',
    mode: 'edit',
    falModel: 'kling-o3-edit-standard',
    prompt: 'Make the jacket red; keep the motion',
    name: 'Red jacket take',
    sourceAssetId: 'asset-1',
    sourceStartSeconds: 2,
    sourceDurationSeconds: 20,
    keepAudio: false,
    refImages: ['img-1'],
  }, editState);
  assert.deepEqual(editResult.edit, {
    falModel: 'kling-o3-edit-standard',
    sourceAssetId: 'asset-1',
    sourceStartSeconds: 2,
    sourceEndSeconds: 17.04,
    durationSeconds: 15.04,
    requestedDurationSeconds: 20,
    clamped: true,
    keepAudio: false,
  }, 'a range above the model maximum must be clamped and reported');
} finally {
  globalThis.fetch = originalFetch;
}

assert.equal(editSubmitted?.mode, 'edit');
assert.equal(editSubmitted?.falModel, 'kling-o3-edit-standard');
assert.equal(editSubmitted?.sourceAssetId, 'asset-1');
assert.deepEqual(editSubmitted?.refImagePaths, ['/media/uploads/ref.jpg']);
const editReferences = editSubmitted?.generationReferences as GenerationReference[];
const editSourceReference = editReferences.find((reference) => reference.role === 'reference-video');
assert.deepEqual(editSourceReference, {
  kind: 'timeline-slice',
  role: 'reference-video',
  assetId: 'asset-1',
  path: '/media/uploads/source.mp4',
  sourceRevision: 'asset-revision-1',
  srcInFrame: 50,
  srcOutFrame: 426,
  playbackRate: 1,
  timelineDurationInFrames: 376,
  fps: 25,
  preserveAudio: false,
}, 'edit mode must slice the source asset range at normal speed');
assert.ok(editReferences.some((reference) => reference.role === 'reference-image'),
  'edit reference images must remain reference-image roles');

let clipSubmitted: Record<string, unknown> | undefined;
globalThis.fetch = (async (_input, init) => {
  clipSubmitted = JSON.parse(String(init?.body)) as Record<string, unknown>;
  return new Response(JSON.stringify({
    operationId: clipSubmitted.operationId,
    jobId: clipSubmitted.operationId,
    status: 'queued',
    provider: 'fal',
  }), { status: 202, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;
let clipResult!: Awaited<ReturnType<typeof submitVideo>>;
try {
  clipResult = await submitVideo({
    operationId: 'operation-edit-2',
    model: 'fal',
    mode: 'edit',
    falModel: 'wan-2.7-edit',
    prompt: 'Turn the shot into a watercolor painting',
    sourceClipId: 'clip-1',
  }, editState);
} finally {
  globalThis.fetch = originalFetch;
}
assert.deepEqual(clipResult.edit, {
  falModel: 'wan-2.7-edit',
  sourceAssetId: 'asset-1',
  sourceClipId: 'clip-1',
  sourceStartSeconds: 4,
  sourceEndSeconds: 8,
  durationSeconds: 4,
  requestedDurationSeconds: 4,
  clamped: false,
}, 'a clip edit defaults to its visible source window at normal speed');
assert.deepEqual(
  (clipSubmitted?.generationReferences as GenerationReference[])[0],
  {
    kind: 'timeline-slice',
    role: 'reference-video',
    assetId: 'asset-1',
    itemId: 'clip-1',
    path: '/media/uploads/source.mp4',
    sourceRevision: 'clip-revision-2',
    srcInFrame: 100,
    srcOutFrame: 200,
    playbackRate: 1,
    timelineDurationInFrames: 100,
    fps: 25,
    preserveAudio: true,
  },
);

const failingFetch = (async () => {
  throw new Error('validation must fail before fetching a paid provider');
}) as typeof fetch;
globalThis.fetch = failingFetch;
try {
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'wan-2.7-edit', prompt: 'x',
    }, editState),
    /requires sourceAssetId or sourceClipId/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'wan-2.7-edit', prompt: 'x',
      sourceAssetId: 'missing-asset',
    }, editState),
    /asset not found/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', sourceEndSeconds: 30,
    }, editState),
    /source asset is only 24\.00s/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', sourceDurationSeconds: 1,
    }, editState),
    /at least 3s/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', sourceStartSeconds: 24,
    }, editState),
    /outside the source asset/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', sourceClipId: 'clip-1',
    }, editState),
    /not both/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', sourceEndSeconds: 5, sourceDurationSeconds: 2,
    }, editState),
    /not both/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'seedance2', mode: 'edit', prompt: 'x',
    }, editState),
    /does not support generative video edit mode/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'seedance-2.5', prompt: 'x',
      sourceAssetId: 'asset-1',
    }, editState),
    /does not support generative video edit/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', falModel: 'wan-2.7-edit', prompt: 'x',
    }, editState),
    /edit-only Fal model/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard',
      prompt: 'x'.repeat(2501), sourceAssetId: 'asset-1',
    }, editState),
    /at most 2500 characters/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', durationSeconds: 5,
    }, editState),
    /instead of durationSeconds/,
  );
  await assert.rejects(
    () => submitVideo({
      model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
      sourceAssetId: 'asset-1', refVideos: ['clip-1'],
    }, editState),
    /selects its source through sourceAssetId or sourceClipId/,
  );
} finally {
  globalThis.fetch = originalFetch;
}

// Candidate-take provenance survives the normal progress-response asset path.
const originalProgressFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response(JSON.stringify({
  reports: [{
    jobId: 'job-edit-progress',
    status: 'succeeded',
    results: [{
      assetId: 'edit-result-1',
      kind: 'video',
      name: 'Red jacket take',
      path: '/media/uploads/edit-result-1.mp4',
      durationSeconds: 4,
      width: 1920,
      height: 1080,
      props: {
        openchatcutDerivedFrom: {
          kind: 'video-edit',
          model: 'kling-o3-edit-standard',
          prompt: 'Make the jacket red',
          sourceAssetId: 'asset-1',
        },
      },
    }],
  }],
}), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
let progressResult!: Awaited<ReturnType<typeof trackGenerationProgress>>;
try {
  progressResult = await trackGenerationProgress({ action: 'wait', jobIds: ['job-edit-progress'] }, editState);
} finally {
  globalThis.fetch = originalProgressFetch;
}
assert.deepEqual(progressResult.completedAssets[0]?.props, {
  openchatcutDerivedFrom: {
    kind: 'video-edit',
    model: 'kling-o3-edit-standard',
    prompt: 'Make the jacket red',
    sourceAssetId: 'asset-1',
  },
}, 'generated edit assets must keep provenance when track_progress adds them to the media pool');
assert.equal(progressResult.completedAssets[0]?.durationInFrames, 100);

console.log('video generation reference checks passed');
