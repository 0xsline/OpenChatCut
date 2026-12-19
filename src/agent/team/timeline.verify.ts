import assert from 'node:assert/strict';
import { CURRENT_PROJECT_VERSION } from '../../../shared/project-version';
import { makeDraft } from '../../editor/store';
import { historyReduce } from '../../editor/reduce';
import type { ProjectDoc, Timeline } from '../../editor/types';
import { captureTeamTimeline } from './timeline';
import type { Review } from './review';

const timeline: Timeline = {
  id: 'scene', order: 1, name: 'Review', fps: 24, width: 720, height: 1280, selectedId: null,
  items: [
    { id: 'private', kind: 'text', name: 'Title', startFrame: 0, durationInFrames: 48, track: 'V1', props: { text: 'helo', fontSize: 36 } },
    { id: 'audio', kind: 'audio', name: 'A', startFrame: 0, durationInFrames: 48, track: 'A1', volume: 1 },
    { id: 'locked', kind: 'text', name: 'Other', startFrame: 0, durationInFrames: 24, track: 'V2', props: { text: 'secret' } },
  ], tracks: { V2: { locked: true } },
};
const doc: ProjectDoc = { version: CURRENT_PROJECT_VERSION, assets: [], mediaFolders: [], timelines: [timeline], activeTimelineId: 'scene' };
const draft = makeDraft(doc);
const shot = captureTeamTimeline(draft, false);
assert.equal(shot.clips.length, 2);
assert(!JSON.stringify(shot.clips).includes('private'));
const reviews: Review[] = [
  { role: 'copy', state: 'done', summary: 'correct', edits: [{ id: 'c1', field: 'text', before: 'helo', value: 'hello' }] },
  { role: 'layout', state: 'done', summary: 'resize', edits: [{ id: 'c1', field: 'fontSize', before: 36, value: 48 }] },
  { role: 'sound', state: 'done', summary: 'lower', edits: [{ id: 'c2', field: 'gainDb', before: 0, value: -20 }] },
];
const subset = new Set(['c2:gainDb', 'c1:text']);
assert.equal(shot.apply(reviews, subset), true);
assert.deepEqual(draft.getState().items[0].props, { text: 'hello', fontSize: 36 });
assert.equal(draft.getState().items[1].volume, 0.1);
assert.equal(shot.apply(reviews, subset), false);
const actions = draft.takeActions();
assert.equal(actions.length, 1);
const history = historyReduce({ past: [], present: doc, future: [] }, actions[0]);
assert.deepEqual(historyReduce(history, { type: 'undo' }).present, doc);
const stale = captureTeamTimeline(draft, false);
draft.commands.batch([{ type: 'setVolume', id: 'audio', volume: 0.75 }]);
assert.equal(stale.apply(reviews, subset), false);
assert.equal(draft.getState().items[1].volume, 0.75);

const trimDraft = makeDraft(doc);
const trimShot = captureTeamTimeline(trimDraft, false);
assert.equal(trimShot.apply([{ role: 'pace', state: 'done', summary: 'Trim', edits: [
  { id: 'c1', field: 'durationSec', value: 1, before: 2 },
] }], new Set(['c1:durationSec'])), true);
assert.deepEqual(trimDraft.getState().items.map(i => i.durationInFrames), [24, 48, 24]);
