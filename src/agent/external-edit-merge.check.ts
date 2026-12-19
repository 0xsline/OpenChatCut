import assert from 'node:assert/strict';
import { CURRENT_PROJECT_VERSION } from '../../shared/project-version.ts';
import type { ProjectDoc } from '../editor/types.ts';
import {
  mergeProjectEdit,
  projectEditContentEqual,
} from './external-edit-merge.ts';

type LooseTimeline = Record<string, unknown> & { id: string; items: Record<string, unknown>[] };
type LooseDoc = Record<string, unknown> & {
  activeTimelineId: string;
  assets: unknown[];
  mediaFolders: unknown[];
  timelines: LooseTimeline[];
};

function baseDoc(): LooseDoc {
  return {
    version: CURRENT_PROJECT_VERSION,
    assets: [],
    mediaFolders: [],
    activeTimelineId: 'timeline-1',
    timelines: [
      {
        id: 'timeline-1',
        name: 'Timeline 1',
        order: 0,
        fps: 30,
        width: 1920,
        height: 1080,
        items: [],
        selectedId: null,
        trackOrder: ['track-v1'],
        tracks: { 'track-v1': { kind: 'video' } },
      },
      {
        id: 'timeline-2',
        name: 'Timeline 2',
        order: 1,
        fps: 30,
        width: 1920,
        height: 1080,
        items: [],
        selectedId: null,
        trackOrder: ['track-v1'],
        tracks: { 'track-v1': { kind: 'video' } },
      },
    ],
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function merge(base: LooseDoc, ours: LooseDoc, theirs: LooseDoc) {
  return mergeProjectEdit(base as unknown as ProjectDoc, ours as unknown as ProjectDoc, theirs as unknown as ProjectDoc);
}

// View-only fields (selection and the active timeline tab) never conflict.
{
  const base = baseDoc();
  const ours = clone(base);
  ours.timelines[0]!.width = 1080;
  ours.timelines[0]!.height = 1920;
  const theirs = clone(base);
  theirs.activeTimelineId = 'timeline-2';
  theirs.timelines[0]!.selectedId = 'clip-user-clicked';
  theirs.timelines[0]!.selectedIds = ['clip-user-clicked'];
  const result = merge(base, ours, theirs);
  assert.equal(result.status, 'merged');
  if (result.status !== 'merged') throw new Error('expected merge');
  const doc = result.doc as unknown as LooseDoc;
  assert.equal(doc.timelines[0]!.width, 1080, 'agent edit survives');
  assert.equal(doc.timelines[0]!.height, 1920, 'agent edit survives');
  assert.equal(doc.timelines[0]!.selectedId, 'clip-user-clicked', 'human selection is kept');
  assert.deepEqual(doc.timelines[0]!.selectedIds, ['clip-user-clicked']);
  assert.equal(doc.activeTimelineId, 'timeline-2', 'human active tab is kept');
}

// Non-overlapping content edits on the same timeline survive together.
{
  const base = baseDoc();
  const ours = clone(base);
  ours.timelines[0]!.width = 1080;
  ours.timelines[0]!.height = 1920;
  const theirs = clone(base);
  theirs.timelines[0]!.name = '人工重命名';
  theirs.timelines[0]!.fps = 24;
  ours.assets.push({ id: 'asset-agent', name: 'agent.mp4', kind: 'video', src: '/a.mp4' });
  theirs.timelines[0]!.items.push({ id: 'clip-human', kind: 'video', startFrame: 30, durationInFrames: 60 });
  const result = merge(base, ours, theirs);
  assert.equal(result.status, 'merged');
  if (result.status !== 'merged') throw new Error('expected merge');
  const doc = result.doc as unknown as LooseDoc;
  const timeline = doc.timelines[0]!;
  assert.equal(timeline.width, 1080);
  assert.equal(timeline.height, 1920);
  assert.equal(timeline.name, '人工重命名');
  assert.equal(timeline.fps, 24);
  assert.equal(timeline.items.length, 1);
  assert.equal(timeline.items[0]!.id, 'clip-human', 'human-added clip survives');
  assert.equal(doc.assets.length, 1);
  assert.equal((doc.assets[0] as { id?: string }).id, 'asset-agent', 'agent asset survives');
}

// Same clip edited in different properties: both changes are preserved.
{
  const base = baseDoc();
  base.timelines[0]!.items = [{ id: 'clip-1', kind: 'video', startFrame: 0, volume: 1, label: 'a' }];
  const ours = clone(base);
  (ours.timelines[0]!.items[0]!)['volume'] = 0.5;
  const theirs = clone(base);
  (theirs.timelines[0]!.items[0]!)['startFrame'] = 30;
  const result = merge(base, ours, theirs);
  assert.equal(result.status, 'merged');
  if (result.status !== 'merged') throw new Error('expected merge');
  const item = (result.doc as unknown as LooseDoc).timelines[0]!.items[0]!;
  assert.equal(item['volume'], 0.5);
  assert.equal(item['startFrame'], 30);
}

// Same clip edited in the same property with different values conflicts.
{
  const base = baseDoc();
  base.timelines[0]!.items = [{ id: 'clip-1', kind: 'video', startFrame: 0, volume: 1 }];
  const ours = clone(base);
  (ours.timelines[0]!.items[0]!)['volume'] = 0.5;
  const theirs = clone(base);
  (theirs.timelines[0]!.items[0]!)['volume'] = 0.2;
  const result = merge(base, ours, theirs);
  assert.equal(result.status, 'conflict');
  if (result.status !== 'conflict') throw new Error('expected conflict');
  assert.ok(result.conflicts.some((path) => path.includes('clip-1') && path.endsWith('.volume')),
    `expected clip volume conflict, got ${result.conflicts.join(', ')}`);
}

// Delete versus modify is a conflict rather than a silent loss.
{
  const base = baseDoc();
  base.timelines[0]!.items = [{ id: 'clip-1', kind: 'video', startFrame: 0 }];
  const ours = clone(base);
  ours.timelines[0]!.items = [];
  const theirs = clone(base);
  (theirs.timelines[0]!.items[0]!)['startFrame'] = 15;
  const result = merge(base, ours, theirs);
  assert.equal(result.status, 'conflict');
}

// Independent additions from both sides are kept.
{
  const base = baseDoc();
  const ours = clone(base);
  ours.timelines[0]!.items.push({ id: 'agent-add', kind: 'text', startFrame: 60 });
  const theirs = clone(base);
  theirs.timelines[0]!.items.push({ id: 'human-add', kind: 'video', startFrame: 0 });
  const result = merge(base, ours, theirs);
  assert.equal(result.status, 'merged');
  if (result.status !== 'merged') throw new Error('expected merge');
  const ids = (result.doc as unknown as LooseDoc).timelines[0]!.items.map((item) => item['id']);
  assert.deepEqual(new Set(ids), new Set(['agent-add', 'human-add']));
  assert.equal(ids.length, 2);
}

// Content comparison ignores only view state.
{
  const base = baseDoc();
  const viewChanged = clone(base);
  viewChanged.activeTimelineId = 'timeline-2';
  viewChanged.timelines[0]!.selectedId = 'clip-x';
  assert.equal(projectEditContentEqual(base as unknown as ProjectDoc, viewChanged as unknown as ProjectDoc), true);
  const contentChanged = clone(base);
  contentChanged.timelines[0]!.items.push({ id: 'clip-y', kind: 'video' });
  assert.equal(projectEditContentEqual(base as unknown as ProjectDoc, contentChanged as unknown as ProjectDoc), false);
}

console.log('external-edit-merge.verify: ok');
