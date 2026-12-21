import assert from 'node:assert/strict';
import { transcribeInBatches } from './local-asr-batches';
import { ASR_INFERENCE_CONTRACT } from '../../shared/asr-inference-contract';

const sr = ASR_INFERENCE_CONTRACT.sampleRate;
const brief = new Float32Array(sr);
const direct = { text: 'ok', chunks: [{ text: 'ok', start: 12, end: 200 }] };
assert.equal(await transcribeInBatches(brief, async (audio) => {
  assert.equal(audio, brief);
  return direct;
}), direct);

const samples = new Float32Array(sr * 660).fill(1);
samples.fill(0, 297 * sr, 298 * sr);
let cursor = 0;
let runs = 0;
const progress: number[] = [];
const result = await transcribeInBatches(samples, async (part) => {
  assert.notEqual(part.buffer, samples.buffer);
  assert.equal(part.buffer.byteLength, part.byteLength);
  assert.deepEqual(part, samples.subarray(cursor, cursor + part.length));
  cursor += part.length;
  if (runs === 0) assert(cursor >= sr * 297 && cursor <= sr * 298);
  runs++;
  return { text: 'word' + runs, chunks: [
    { text: 'word' + runs, start: -10, end: Math.round(part.length * 1000 / sr) + 250 },
  ] };
}, (completed, total) => {
  assert.equal(total, 660_000);
  progress.push(completed);
});
assert.equal(runs, 3);
assert.equal(cursor, samples.length);
assert.equal(result.text, 'word1 word2 word3');
assert.deepEqual(result.chunks.map(word => word.start), [0, ...progress.slice(0, -1)]);
assert.deepEqual(result.chunks.map(word => word.end), progress);
assert.equal(progress.at(-1), 660_000);
let attempts = 0;
await assert.rejects(transcribeInBatches(samples, async () => {
  if (++attempts === 2) throw new Error('inference stopped');
  return direct;
}), /inference stopped/);
assert.equal(attempts, 2);

const long = new Float32Array(sr * (ASR_INFERENCE_CONTRACT.maxAudioSeconds + 1));
let covered = 0;
await transcribeInBatches(long, async (audio) => {
  assert(audio.length <= 330 * sr);
  covered += audio.length;
  return { text: '', chunks: [] };
});
assert.equal(covered, long.length);
console.log('local ASR batches: bounded buffers, quiet boundaries, error propagation, 3601s coverage and timestamps passed');
