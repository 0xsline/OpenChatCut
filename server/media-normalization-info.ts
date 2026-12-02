/** Data-only contract for the normalization preflight and renderer status. */
export interface NormalizationInfo {
  readonly required: boolean;
  readonly reason: string;
  readonly mode: 'source' | 'remux' | 'audio-transcode' | 'video-transcode' | 'video-audio-transcode';
  readonly sourceBytes: number;
  /** Peak new derivative bytes while source and old cache still exist. An estimate, not a size guarantee. */
  readonly estimatedAdditionalBytes: number;
  readonly reused: boolean;
}

import type { NormalizeStreamPlan, ProbeMeta } from './media-normalization.ts';

export function normalizationInfo(
  meta: ProbeMeta,
  reason: string | null,
  streams: NormalizeStreamPlan,
  targetBitrate: number,
): NormalizationInfo {
  const mode = !reason ? 'source' : streams.transcodeVideo
    ? (streams.transcodeAudio ? 'video-audio-transcode' : 'video-transcode')
    : (streams.transcodeAudio ? 'audio-transcode' : 'remux');
  // Copying video still writes an entire container. Keep the full source size
  // as a conservative bound when the source audio bitrate is unknown.
  const duration = Math.max(0, meta.duration);
  const videoBytes = streams.transcodeVideo && duration > 0
    ? targetBitrate * duration / 8 : meta.size;
  const audioBytes = !meta.hasAudio ? 0 : streams.transcodeAudio
    ? 160_000 * duration / 8 : (streams.transcodeVideo ? meta.size : 0);
  return {
    required: reason !== null,
    reason: reason ?? 'source accepted',
    mode,
    sourceBytes: meta.size,
    estimatedAdditionalBytes: reason ? Math.ceil((videoBytes + audioBytes) * 1.05) + 1024 ** 2 : 0,
    reused: false,
  };
}
