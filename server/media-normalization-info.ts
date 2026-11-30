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
