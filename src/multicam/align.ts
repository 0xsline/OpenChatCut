import { fft } from '../audio/beats';
// Pure audio alignment (DOM-free): cross-correlate two
// mono signals and return the lag that best lines them up.
// lagSamples > 0 → `other` content peaks later than `ref` → start other earlier on the timeline.

const TARGET_RATE = 4_000; // coarse rate for speed; ±1 sample ≈ 0.25ms
const MAX_LAG_SEC = 90;    // search window ±90s (multicam clock skew)
const MAX_SIGNAL_SEC = 45; // only correlate the first N seconds (enough for a match)

/** Mix AudioBuffer-like channel data to mono Float32Array at the given rate. */
export function mixToMono(channels: Float32Array[], length: number): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0]!.subarray(0, length);
  const out = new Float32Array(length);
  const n = channels.length;
  for (let i = 0; i < length; i++) {
    let s = 0;
    for (const ch of channels) s += ch[i] ?? 0;
    out[i] = s / n;
  }
  return out;
}

/** Linear resample mono samples from `srcRate` → `targetRate` (default 4 kHz). */
export function downsample(samples: Float32Array, srcRate: number, targetRate = TARGET_RATE): Float32Array {
  if (srcRate <= 0 || samples.length === 0) return new Float32Array(0);
  if (Math.abs(srcRate - targetRate) < 1) return samples;
  const ratio = srcRate / targetRate;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const t = src - i0;
    out[i] = samples[i0]! * (1 - t) + samples[i1]! * t;
  }
  return out;
}

/** Zero-mean the signal (DC offset kills correlation peaks). */
export function removeDc(samples: Float32Array): Float32Array {
  if (!samples.length) return samples;
  let mean = 0;
  for (let i = 0; i < samples.length; i++) mean += samples[i]!;
  mean /= samples.length;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i]! - mean;
  return out;
}

export interface AlignResult {
  /** samples of `other` relative to `ref` at `sampleRate` (other delayed when > 0) */
  lagSamples: number;
  lagSeconds: number;
  /** 0..1-ish peak strength (normalized by energies); low → unreliable */
  confidence: number;
  sampleRate: number;
}

/** Correlate every candidate lag at the actual sample resolution. Decimating
 * without filtering lost even exact copies when delay was not a multiple
 * of the decimation step. Reverse one input to turn correlation into convolution. */
export function findLag(ref: Float32Array, other: Float32Array, sampleRate = TARGET_RATE): AlignResult {
  const none = { lagSamples: 0, lagSeconds: 0, confidence: 0, sampleRate };
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || Math.min(ref.length, other.length) < 128) return none;
  const cap = Math.min(Math.floor(MAX_SIGNAL_SEC * sampleRate), 262144);
  const a = removeDc(ref.subarray(0, cap));
  const b = removeDc(other.subarray(0, cap));
  const size = 2 ** Math.ceil(Math.log2(a.length + b.length));
  const ar = new Float64Array(size), ai = new Float64Array(size);
  const br = new Float64Array(size), bi = new Float64Array(size);
  for (let i = 0; i < a.length; i++) ar[a.length - 1 - i] = a[i]!;
  br.set(b);
  fft(ar, ai);
  fft(br, bi);
  for (let i = 0; i < size; i++) {
    const real = ar[i]! * br[i]! - ai[i]! * bi[i]!;
    ai[i] = -(ar[i]! * bi[i]! + ai[i]! * br[i]!);
    ar[i] = real;
  }
  fft(ar, ai); // real part of inverse FFT, scaled by size
  const minOverlap = Math.max(64, Math.floor(Math.min(a.length, b.length) / 3));
  const bound = Math.floor(MAX_LAG_SEC * sampleRate);
  const first = Math.max(-bound, minOverlap - a.length);
  const last = Math.min(bound, b.length - minOverlap);
  let lag = 0, peak = 0;
  for (let i = first; i <= last; i++) {
    const value = Math.abs(ar[a.length - 1 + i]!);
    if (value > peak) { lag = i; peak = value; }
  }
  if (!peak) return none;
  // Near-tied peaks (e.g. a test tone or repeating click) are ambiguous.
  for (let i = first; i <= last; i++) {
    if (Math.abs(i - lag) > sampleRate * 0.015 && Math.abs(ar[a.length - 1 + i]!) >= peak * 0.94) return none;
  }
  const start = Math.max(0, -lag);
  const end = Math.min(ref.length, other.length - lag);
  let confidence = 1, matches = 0;
  // A single translation must also fit distant audio, including beyond the
  // search prefix. Never silently accept drifting clocks or a common intro.
  for (let k = 0; k < 3; k++) {
    const width = Math.min(Math.floor((end - start) / 3), Math.floor(sampleRate * 5));
    const from = start + Math.floor((end - start - width) * k / 2);
    let x = 0, y = 0, xx = 0, yy = 0, xy = 0;
    for (let j = from; j < from + width; j++) {
      const u = ref[j]!, v = other[j + lag]!;
      x += u; y += v; xx += u * u; yy += v * v; xy += u * v;
    }
    xx -= x * x / width;
    yy -= y * y / width;
    if (Math.min(xx, yy) < width * 1e-10) continue;
    const score = Math.abs(xy - x * y / width) / Math.sqrt(xx * yy);
    if (!Number.isFinite(score) || score < 0.32) return none;
    confidence = Math.min(confidence, score);
    matches++;
  }
  if (!matches) return none;
  return { lagSamples: lag, lagSeconds: lag / sampleRate, confidence, sampleRate };
}

/** Prepare mono 4 kHz float samples from channel data + rate. */
export function prepareSignal(channels: Float32Array[], length: number, srcRate: number): Float32Array {
  if (srcRate <= TARGET_RATE) return downsample(mixToMono(channels, length), srcRate, TARGET_RATE);
  // Average over input bins before decimation. In particular do not pick a
  // single arbitrary phase of high-frequency content at 44.1/48 kHz.
  const ratio = srcRate / TARGET_RATE;
  const out = new Float32Array(Math.floor(length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio), end = Math.floor((i + 1) * ratio);
    let value = 0;
    for (const channel of channels) for (let j = start; j < end; j++) value += channel[j]!;
    out[i] = value / ((end - start) * Math.max(1, channels.length));
  }
  return out;
}

export { TARGET_RATE };
