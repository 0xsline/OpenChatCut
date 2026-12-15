import assert from 'node:assert/strict';
import type { TimelineState } from '../../editor/types';
import type { AgentContext } from '../context';
import { executeGenerateCommand } from './generate-tool-handlers';

const state = {
  fps: 30,
  width: 1920,
  height: 1080,
  tracks: [],
  items: [{
    id: 'clip-1',
    track: 'V1',
    startFrame: 30,
    durationInFrames: 150,
    name: 'Hero shot',
    kind: 'video',
    src: '/media/uploads/hero.mp4',
    srcInFrame: 30,
    playbackRate: 1,
    sourceRevision: 'hero-revision',
  }],
  assets: [{
    id: 'asset-1',
    name: 'Hero master',
    kind: 'video',
    src: '/media/uploads/hero.mp4',
    durationInFrames: 300,
    sourceRevision: 'hero-revision',
  }],
} as unknown as TimelineState;

let submitted: Record<string, unknown> | undefined;
const originalFetch = globalThis.fetch;
globalThis.fetch = (async (_input, init) => {
  submitted = JSON.parse(String(init?.body)) as Record<string, unknown>;
  return new Response(JSON.stringify({
    operationId: submitted.operationId,
    jobId: submitted.operationId,
    status: 'queued',
    provider: 'fal',
    providerTaskId: 'fal:edit-task',
  }), { status: 202, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

try {
  const context = {
    getProjectId: () => undefined,
    getState: () => state,
  } as unknown as AgentContext;
  const result = await executeGenerateCommand('submit_video', {
    __operationId: 'operation-edit-tool',
    model: 'fal',
    mode: 'edit',
    falModel: 'kling-o3-edit-standard',
    prompt: 'Replace the jacket with a red leather jacket',
    name: 'Red jacket take',
    sourceClipId: 'clip-1',
  }, context) as Record<string, unknown>;

  assert.equal(result.ok, true);
  assert.equal(result.candidateTake, true);
  assert.equal(result.sourceUnchanged, true);
  assert.equal(result.resultKind, 'candidate-take');
  assert.deepEqual(result.edit, {
    falModel: 'kling-o3-edit-standard',
    sourceAssetId: 'asset-1',
    sourceClipId: 'clip-1',
    sourceStartSeconds: 1,
    sourceEndSeconds: 6,
    durationSeconds: 5,
    requestedDurationSeconds: 5,
    clamped: false,
  });
  assert.match(String(result.howToUse), /edit_item/);
  assert.match(String(result.howToUse), /itemId: "clip-1"/);
  assert.match(String(result.next), /track_progress/);
  assert.equal(submitted?.mode, 'edit');
  assert.equal(submitted?.sourceClipId, 'clip-1');
  assert.equal((submitted?.generationReferences as unknown[]).length, 1);
} finally {
  globalThis.fetch = originalFetch;
}

console.log('video edit tool response checks passed');
