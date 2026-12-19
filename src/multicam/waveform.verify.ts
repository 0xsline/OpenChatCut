import assert from 'node:assert/strict';
import { findLag, prepareSignal, TARGET_RATE } from './align';
import { runMulticamSync } from './sync';
import { makeId, timeline, video } from './professionalMulticam.fixtures';

const rate = 48000;
function recording(seed: number, seconds: number) {
  const signal = new Float32Array(rate * seconds);
  let level = 0;
  for (let i = 0; i < signal.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    level = 0.94 * level + (seed / 2 ** 32 - 0.5) * 0.18;
    signal[i] = level;
  }
  return signal;
}
const raw = recording(177, 6);
const offset = 533;
const delayed = new Float32Array(raw.length);
delayed.set(raw.subarray(0, raw.length - offset * 12), offset * 12);
const prep = (x: Float32Array) => prepareSignal([x], x.length, rate);
const ref = prep(raw);
const other = prep(delayed);
assert.equal(findLag(ref, other).lagSamples, offset);
assert.equal(findLag(other, ref).lagSamples, -offset);
assert.equal(findLag(ref, other.map(x => -0.55 * x + 0.03)).lagSamples, offset);
assert.equal(findLag(ref, prep(recording(971, 6))).confidence, 0);
assert.equal(findLag(ref, new Float32Array(ref.length)).confidence, 0);
assert.equal(findLag(ref, ref.map((_, i) => ref[Math.floor(i * 0.995)]!)).confidence, 0);
const driftingTail = new Float32Array(TARGET_RATE * 66);
for (let i = 0; i < driftingTail.length; i++) driftingTail[i] = ref[i % ref.length]! * Math.exp(-i / 75000);
const edited = driftingTail.slice();
edited.set(edited.subarray(-5 * TARGET_RATE - 300, -300), edited.length - 5 * TARGET_RATE);
assert.equal(findLag(driftingTail, edited).confidence, 0, 'tail drift after the search prefix');
const tone = ref.map((_, i) => Math.sin(i * Math.PI / 10));
assert.equal(findLag(tone, tone).confidence, 0, 'periodic audio is ambiguous');

// Drive the actual decode -> group persistence path. Only the browser decoder
// is replaced, fetch reads data URLs, both clocks would otherwise override audio.
const oldContext = globalThis.OfflineAudioContext;
try {
  const clips = [raw, delayed, recording(634, 6)];
  globalThis.OfflineAudioContext = class {
    async decodeAudioData(data: ArrayBuffer) {
      const pcm = clips[new Uint8Array(data)[0]!]!;
      return { numberOfChannels: 1, sampleRate: rate, length: pcm.length, getChannelData: () => pcm };
    }
  } as unknown as typeof OfflineAudioContext;
  const items = ['a', 'b', 'c'].map((id, i) => video(id, 'v' + (i + 1), 50 * i, 'data:audio/wav;base64,' + ['AA==', 'AQ==', 'Ag=='][i]));
  const state = timeline(items);
  state.assets = items.map(item => ({
    id: item.id, name: item.name, kind: 'video', src: item.src!, durationInFrames: 180,
    sourceTimecode: { frameCount: 0, frameRate: { numerator: 30, denominator: 1 }, dropFrame: false },
  }));
  const args = { state, itemIds: ['a', 'b', 'c'], waveformOnly: true, makeId };
  const result = await runMulticamSync(args);
  assert.equal(result.status, 'partial');
  assert.deepEqual(result.skippedItemIds, ['c']);
  assert.deepEqual(result.nextState!.items.map(x => x.startFrame), [4, 0, 100]);
  assert.deepEqual(state.items.map(x => x.startFrame), [0, 50, 100], 'input remains undoable');
  assert.equal(result.nextState!.multicamGroups![0]!.angles.length, 2);
  assert.equal(result.nextState!.multicamGroups![0]!.syncMethod, 'audio');
  assert.equal(result.offsets[0]!.lagSeconds, offset / TARGET_RATE);
  state.tracks!.v1!.locked = true;
  assert.equal((await runMulticamSync(args)).changed, false);
  state.tracks!.v1!.locked = false;
  state.items[1]!.track = 'v1';
  assert.equal((await runMulticamSync(args)).changed, false);
} finally {
  globalThis.OfflineAudioContext = oldContext;
}
console.log('Waveform sync passed: signed lag, gain/polarity, silence, ambiguity, drift, unrelated audio, zero lift, partial, locks, collision');
