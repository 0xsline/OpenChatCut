import assert from 'node:assert/strict';
import type { CaptionsData } from '../../captions/types';
import { resolveCaptionWords } from '../../captions/resolve';
import type { TimelineItem, TimelineState } from '../../editor/types';
import type { AgentContext } from '../context';
import { sourceAdd, sourceSet } from './captions-sources';

// "Caption V1" used to resolve the track to its FIRST transcribed clip, so a
// timeline of three videos was captioned for the first one only. A track now
// means every transcribed clip on it, merged into one caption stream (separate
// per-clip lanes would stack two rows at each cut while a caption lingers).
// fps 1000 → ms are frames.
const clip = (id: string, track: string, startFrame: number, text: string): TimelineItem => ({
  id, kind: 'video', name: id, src: `/m/${id}.mp4`, track, startFrame, durationInFrames: 100,
  transcript: [{ text, start: 0, end: 100 }],
} as TimelineItem);
const S = {
  fps: 1000, width: 1920, height: 1080, selectedId: null,
  tracks: { V1: { kind: 'video' }, A1: { kind: 'audio' } },
  items: [clip('v3', 'V1', 200, 'three'), clip('v1', 'V1', 0, 'one'), clip('v2', 'V1', 100, 'two'), clip('voice', 'A1', 0, 'voice')],
} as unknown as TimelineState;
const base = { enabled: true, template: 'plain', pacing: 'phrase', sourceItemId: 'v1' } as CaptionsData;
const ctxRecording = () => {
  const patches: Partial<CaptionsData>[] = [];
  return { patches, ctx: { commands: { updateCaptions: (patch: Partial<CaptionsData>) => { patches.push(patch); } } } as unknown as AgentContext };
};

{
  const { patches, ctx } = ctxRecording();
  const result = sourceSet({ sources: [{ trackId: 'V1' }] }, base, ctx, S) as Record<string, unknown>;
  assert.equal(result.ok, true);
  const captions = { ...base, ...patches[0]! } as CaptionsData;
  assert.deepEqual(captions.sources, ['v1', 'v2', 'v3'], 'every transcribed V1 clip, in timeline order; A1 is not included');
  assert.equal(captions.sourceEntries, undefined, 'one merged caption stream, not one stacked lane per clip');
  assert.deepEqual(resolveCaptionWords(captions, S.items, S.fps).map((w) => w.text), ['one', 'two', 'three'],
    'captions cover all three videos');
}

{
  const { patches, ctx } = ctxRecording();
  const withOptions = sourceSet({ sources: [{ trackId: 'V1', label: 'host' }] }, base, ctx, S) as Record<string, unknown>;
  assert.match(String(withOptions.error), /several clips/, 'lane options on a multi-clip track are refused, not applied to its first clip');
  const mixed = sourceSet({ sources: [{ trackId: 'V1' }, { trackId: 'A1' }] }, base, ctx, S) as Record<string, unknown>;
  assert.match(String(mixed.error), /several clips/);
  assert.equal(patches.length, 0);
}

{
  const { patches, ctx } = ctxRecording();
  const result = sourceSet({ sources: [{ itemId: 'v1' }, { trackId: 'A1' }] }, base, ctx, S) as Record<string, unknown>;
  assert.equal(result.ok, true, 'a one-clip track still makes a lane, as before');
  assert.deepEqual(patches[0]!.sourceEntries?.map((e) => e.itemId), ['v1', 'voice']);
}

{
  const { patches, ctx } = ctxRecording();
  sourceAdd({ source: { trackId: 'V1' } }, base, ctx, S);
  assert.deepEqual(patches[0]!.sources, ['v1', 'v2', 'v3'], 'adding a track adds its other clips once');
}

console.log('captions-track-source.verify: a track source captions every clip on it');
