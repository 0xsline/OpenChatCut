import assert from 'node:assert/strict';
import { combinePersonConfidence, foregroundChannels, visibleFullFigure } from '../../geometry/person-confidence';
import { makeDraft } from '../../editor/store.ts';
import type { AgentContext } from '../context.ts';
import type { ProjectDoc, Timeline } from '../../editor/types.ts';
import { execEffectTool } from './effect-tools.ts';
import { CURRENT_PROJECT_VERSION } from '../../../shared/project-version';

const timeline: Timeline = {
  id: 'tl_effect_response',
  name: 'effect response',
  order: 0,
  fps: 30,
  width: 1920,
  height: 1080,
  items: [{
    id: 'item_visual',
    kind: 'image',
    name: 'Still',
    src: '/still.jpg',
    track: 'V1',
    startFrame: 0,
    durationInFrames: 90,
  }],
  selectedId: null,
  trackOrder: ['V1'],
  tracks: { V1: { kind: 'video', name: 'Video' } },
};
const doc: ProjectDoc = {
  version: CURRENT_PROJECT_VERSION,
  assets: [],
  mediaFolders: [],
  timelines: [timeline],
  activeTimelineId: timeline.id,
};
const draft = makeDraft(doc);
const ctx: AgentContext = {
  commands: draft.commands,
  getState: draft.getState,
  getDoc: draft.getDoc,
  getCreativeMode: () => null,
  templates: [],
  audio: [],
};

const matte = (args: Record<string, unknown>) =>
  execEffectTool('manage_effects', { action: 'isolate_person', ...args }, ctx) as Promise<{ error?: string }>;
assert.match((await matte({ sourceAssetId: 'missing', backgroundColor: 'red' })).error ?? '', /#RRGGBB/);
assert.match((await matte({ sourceAssetId: 'missing', backgroundColor: '#00ff00' })).error ?? '', /sourceAssetId/);
const labels = ['background', 'hair', 'body-skin', 'face-skin', 'clothes', 'others'];
assert.deepEqual(foregroundChannels(labels, true), { background: 0, other: 5 });
assert.equal(foregroundChannels(labels, false).other, undefined);
assert.throws(() => foregroundChannels([...labels].reverse(), true), /labels/);
const confidence = new Float32Array(4);
const bg = new Float32Array([1, 0, 0.25, Number.NaN]);
combinePersonConfidence(confidence, bg, new Float32Array([0, 0, 0.5, 0]));
assert.deepEqual([...confidence], [0, 1, 0.25, 0]);
combinePersonConfidence(confidence, bg);
assert.deepEqual([...confidence], [0, 1, 0.75, 0]);
assert.throws(() => combinePersonConfidence(confidence, new Float32Array(1)), /Mismatched/);
assert.match((await matte({ personMode: 'other', backgroundColor: '#00ff00' })).error ?? '', /personMode/);
assert.match((await matte({ personMode: 'portrait', excludeAccessories: true, backgroundColor: '#00ff00' })).error ?? '', /accessories/);
const aborted = new AbortController();
aborted.abort(new Error('cancelled by the user'));
await assert.rejects(
  execEffectTool('manage_effects', { action: 'isolate_person' }, ctx, { signal: aborted.signal }),
  /cancelled by the user/,
);
const imported = ['video-a', 'video-b'].map(id => ({
  id, kind: 'video' as const, name: id, src: '/media/uploads/' + id + '.mp4',
  durationInFrames: 30, width: 640, height: 480,
}));
const mediaCtx = { ...ctx, getDoc: () => ({ ...ctx.getDoc(), assets: imported }) };
const checkMedia = (sourceAssetId: string) => execEffectTool('manage_effects', {
  action: 'isolate_person', sourceAssetId, backgroundColor: '#04FF00',
}, mediaCtx) as Promise<{ error?: string }>;
assert.match((await checkMedia('video-')).error ?? '', /unique/);
assert.match((await checkMedia('video-a')).error ?? '', /editor/);
imported[0]!.src = 'https://example.invalid/movie.mp4';
assert.match((await checkMedia('video-a')).error ?? '', /local/);
assert.strictEqual(ctx.getDoc().assets?.length, 0);
assert.strictEqual(ctx.getState().items.length, 1);

const added = await execEffectTool('manage_effects', {
  action: 'add',
  targetItemId: 'item_visual',
  assetId: 'builtin:fx-rgb-split',
  propertyOverrides: { amount: 0.2 },
}, ctx) as { effect: { assetId: string; overrides: { amount: number } }; effects: unknown[] };
assert.equal(added.effect.assetId, 'builtin:fx-rgb-split');
assert.equal(added.effect.overrides.amount, 0.2);
assert.equal(added.effects.length, 1);

console.log('effect tool immediate response check passed');

const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.6, visibility: 0 }));
for (const i of [11, 23, 27]) pose[i]!.visibility = 0.8;
assert.equal(visibleFullFigure(pose), true);
pose[27]!.y = 1.2;
assert.equal(visibleFullFigure(pose), false);
pose[31]!.visibility = 0.6;
assert.equal(visibleFullFigure(pose), true);
pose[11]!.visibility = 0.1;
assert.equal(visibleFullFigure(pose), false);
assert.equal(visibleFullFigure([]), false);
