import assert from 'node:assert/strict';
import { historyReduce } from '../editor/reduce';
import type { ProjectDoc, TimelineItem, TimelineState } from '../editor/types';
import { analyzeBeats } from './beats';
import { arrangeMusic, musicWindows } from './fitMusic';

const sampleRate = 44100;
const samples = Float32Array.from({ length: sampleRate * 12 }, (_, i) => {
  const sec = i / sampleRate;
  return 0.06 * Math.sin(2 * Math.PI * 440 * sec)
    + Math.exp(-(sec % 0.5) * 45) * Math.sin(2 * Math.PI * 78 * sec) * (Math.floor(sec * 2) % 4 ? 0.55 : 0.9);
});
const analysis = analyzeBeats(samples, sampleRate);
assert.ok(analysis.beats.length >= 10, JSON.stringify(analysis));
const music: TimelineItem = {
  id: 'bg', kind: 'audio', track: 'a', startFrame: 13, srcInFrame: 15, durationInFrames: 315,
  name: 'bg', src: '/music.wav', volume: 0.57,
};
const bed = (target: number): TimelineState => ({
  fps: 30, width: 1920, height: 1080, selectedId: 'bg', tracks: { a: { kind: 'audio' }, v: { kind: 'video' }, h: { kind: 'video', hidden: true } },
  items: [music,
    { id: 'video', name: 'shot', kind: 'video', startFrame: 0, durationInFrames: 13 + target, track: 'v' },
    { id: 'hidden', name: 'hidden', kind: 'video', startFrame: 0, durationInFrames: 30000, track: 'h' },
    { ...music, id: 'dialog', durationInFrames: 2000, track: 'voice' }],
});
let seq = 0;
const id = () => 'part' + ++seq;
for (const target of [147, 411, 1157]) {
  const before = bed(target);
  const result = arrangeMusic(before, music, analysis, id);
  const clips = result.state.items.filter(c => c.track === 'a');
  assert.equal(result.beatMatched, true);
  assert.equal(clips[0]!.id, music.id);
  assert.equal(clips[0]!.srcInFrame, 15);
  assert.ok(clips.at(-1)!.fadeOutFrames! > 0);
  let next = music.startFrame;
  const beats = analysis.beats.map(b => Math.round(b * 30));
  for (const [i, c] of clips.entries()) {
    assert.equal(c.startFrame, next);
    assert.equal(c.volume, music.volume);
    assert.ok(c.srcInFrame! >= 15 && c.srcInFrame! + c.durationInFrames <= 330);
    if (i) assert.ok(beats.includes(c.srcInFrame!), 'resume on a beat');
    if (i < clips.length - 1) assert.ok(beats.includes(c.srcInFrame! + c.durationInFrames), 'leave on a beat');
    next += c.durationInFrames;
  }
  assert.equal(next, target + 13);
  const doc: ProjectDoc = {
    version: 3, assets: [], mediaFolders: [], activeTimelineId: 'tl',
    timelines: [{ ...before, id: 'tl', name: 'main', order: 0 }],
  };
  const applied = historyReduce({ past: [], present: doc, future: [] }, { type: 'setFullState', state: result.state });
  assert.deepEqual(applied.present.timelines[0]!.items.filter(c => c.track === 'a'), clips);
  assert.deepEqual(historyReduce(applied, { type: 'undo' }).present, doc);
}
for (let frames = 1; frames < 1600; frames++) {
  const windows = musicWindows(315, frames, analysis.beats.map(b => Math.round(b * 30)), 30);
  assert.ok(windows.every(w => w.source >= 0 && w.frames > 0 && w.source + w.frames <= 315));
  assert.equal(windows.reduce((s, w) => s + w.frames, 0), frames);
}
const blocked = bed(999);
blocked.items.push({ ...music, id: 'obstacle', startFrame: 430 });
assert.throws(() => arrangeMusic(blocked, music, analysis, id), /重叠/);
assert.equal(arrangeMusic(bed(600), music, analyzeBeats(new Float32Array(0), sampleRate), id).beatMatched, false);
console.log('Music fit: PCM', analysis.bpm, 'BPM; shortening, looping, beat seams, exact end, trim, undo and 1599 target lengths passed.');
