import { ASR_INFERENCE_CONTRACT } from '../../shared/asr-inference-contract';
import type { AsrChunk, AsrResult } from './local-asr-types';

const SAMPLE_RATE = ASR_INFERENCE_CONTRACT.sampleRate;
// Whisper handles its own 30s overlapping windows within each request. Keep
// host requests bounded too: postMessage clones the whole backing buffer.
const BATCH_SECONDS = Math.min(5 * 60, ASR_INFERENCE_CONTRACT.maxAudioSeconds);
const BATCH = BATCH_SECONDS * SAMPLE_RATE;
const TAIL = ASR_INFERENCE_CONTRACT.chunkSeconds * SAMPLE_RATE;
const SEARCH = ASR_INFERENCE_CONTRACT.strideSeconds * SAMPLE_RATE;
const BLOCK = Math.round(0.16 * SAMPLE_RATE);

/** Prefer a pause near the end. Never drop or replay samples between calls. */
function batchEnd(samples: Float32Array, start: number): number {
  const edge = start + BATCH;
  if (edge + TAIL >= samples.length) return samples.length;
  let best = edge;
  let quietest = Infinity;
  for (let end = edge; end >= edge - SEARCH + BLOCK; end -= BLOCK) {
    let energy = 0;
    for (let i = end - BLOCK; i < end; i++) energy += samples[i] ** 2;
    if (energy < quietest) {
      quietest = energy;
      best = end - BLOCK / 2;
    }
  }
  return best;
}

/** Local word timestamps are milliseconds relative to each decoded batch. */
export async function transcribeInBatches(
  samples: Float32Array,
  infer: (audio: Float32Array) => Promise<AsrResult>,
  progress?: (completedMs: number, totalMs: number) => void,
): Promise<AsrResult> {
  if (samples.length <= BATCH + TAIL) return infer(samples);
  const chunks: AsrChunk[] = [];
  const texts: string[] = [];
  const ms = (n: number) => Math.round(n * 1000 / SAMPLE_RATE);
  for (let start = 0; start < samples.length;) {
    const end = batchEnd(samples, start);
    // Do not use subarray: its buffer would still contain the full recording.
    const result = await infer(samples.slice(start, end));
    const offset = ms(start);
    const limit = ms(end);
    for (const word of result.chunks) {
      if (!Number.isFinite(word.start) || !Number.isFinite(word.end)) continue;
      const from = Math.max(offset, offset + word.start);
      if (from >= limit || word.end < 0) continue;
      chunks.push({
        text: word.text,
        start: from,
        end: Math.min(limit, Math.max(from + 1, offset + word.end)),
      });
    }
    const text = result.text.trim() || result.chunks.map(word => word.text).join('');
    if (text) texts.push(text);
    progress?.(limit, ms(samples.length));
    start = end;
  }
  return { text: texts.join(' '), chunks };
}
