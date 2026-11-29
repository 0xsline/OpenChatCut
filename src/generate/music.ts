const newId = () => crypto.randomUUID?.() ?? `generated_${Date.now()}_${Math.random().toString(36).slice(2)}`;

import type { MediaAsset, TimelineState } from '../editor/types';
import { findAssetByReference } from './asset-reference';

export interface SubmitMusicArgs {
  operationId?: string;
  prompt?: string;
  name?: string;
  provider?: 'mureka' | 'minimax' | 'atlas' | 'sonilo' | 'bao-wan2gp';
  wanGpModelType?: string;
  wanGpSettings?: Record<string, unknown>;
  mode?: 'instrumental' | 'song' | 'prompt-song' | 'soundtrack' | 'track' | 't2m' | 'cover' | 'v2m';
  lyrics?: string;
  isInstrumental?: boolean;
  lyricsOptimizer?: boolean;
  sampleRate?: number;
  bitrate?: number;
  audioFormat?: 'mp3' | 'wav' | 'pcm' | 'flac';
  /** Project audio asset id for MiniMax music-cover (requires music-cover model in settings). */
  referenceAssetId?: string;
  coverFeatureId?: string;
  count?: number;
  stream?: boolean;
  styles?: Array<'pop' | 'rock' | 'jazz' | 'r&b' | 'edm' | 'ambient' | 'folk' | 'latin' | 'k-pop' | 'j-pop' | 'house' | 'gospel' | 'lo-fi'>;
  gender?: 'female' | 'male';
  referenceId?: string;
  instrumentalId?: string;
  vocalId?: string;
  melodyId?: string;
  /** Mureka soundtrack image/video, track source audio, or Sonilo v2m video (the rendered cut). */
  sourceAssetId?: string;
  audioStartMs?: number;
  audioEndMs?: number;
  songId?: string;
  trackType?: 'Vocals' | 'Instrumental' | 'Drums' | 'Bass' | 'Guitar' | 'Keyboard' | 'Percussion' | 'Strings' | 'Synth' | 'FX' | 'Brass' | 'Woodwinds';
  generateStartMs?: number;
  generateEndMs?: number;
  vocalGender?: 'female' | 'male';
}

interface MusicResponse {
  operationId?: string;
  jobId?: string;
  status?: 'queued';
  provider?: string;
  providerTaskId?: string;
  acceptedAt?: number;
  sourceRevisions?: string[];
  error?: string;
}

export interface MusicGenerationSubmission {
  operationId: string;
  jobId: string;
  status: 'queued';
  provider?: string;
  providerTaskId?: string;
  acceptedAt?: number;
  sourceRevisions?: string[];
}

function resolveAsset(ref: string, state?: TimelineState, kind?: MediaAsset['kind']): MediaAsset {
  if (!state) throw new Error('project state required to resolve music source asset');
  const asset = findAssetByReference(ref, state.assets ?? []);
  if (!asset) throw new Error(`music source asset not found: ${ref}`);
  if (kind && asset.kind !== kind) throw new Error(`music source asset is not ${kind}: ${ref}`);
  let pathname = asset.src;
  if (pathname.startsWith('http')) {
    const url = new URL(pathname, location.origin);
    if (url.origin !== location.origin) throw new Error(`external audio URLs are not accepted: ${ref}`);
    pathname = url.pathname;
  }
  if (!pathname.startsWith('/media/uploads/')) throw new Error(`music source must be a project upload: ${ref}`);
  return { ...asset, src: pathname };
}

export async function submitMusic(args: SubmitMusicArgs, state?: TimelineState): Promise<MusicGenerationSubmission | MediaAsset> {
  const prompt = args.prompt?.trim() ?? '';
  if (args.provider === 'bao-wan2gp') {
    if (!prompt) throw new Error('music prompt is required');
    const apiKey = (localStorage.getItem('cc.local-secret.BAO_WANGP_MEDIA_API_KEY') ?? '').trim();
    if (!apiKey) throw new Error('Hãy tạo key trong Bao Studio → API của tôi → WanGP rồi dán vào OpenChatCut → Cài đặt → Nhạc → Bao Wan2GP.');
    const response = await fetch('/generate/music', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'bao-wan2gp', apiKey, wanGpModelType: args.wanGpModelType, wanGpSettings: args.wanGpSettings, prompt, name: args.name }) });
    const result = await response.json().catch(() => ({})) as { path?: string; durationSeconds?: number; estimateUsd?: number; modelType?: string; error?: string };
    if (!response.ok) throw new Error(result.error ?? `WanGP music generation failed (${response.status})`);
    if (!result.path || !Number.isFinite(result.durationSeconds) || (result.durationSeconds ?? 0) <= 0) throw new Error('WanGP music generation returned an invalid audio asset');
    const fps = state?.fps ?? 30;
    return { id: newId(), name: args.name?.trim() || 'WanGP music', kind: 'audio', src: result.path,
      durationInFrames: Math.round((result.durationSeconds ?? 0) * fps),
      props: { generationProvider: 'bao-wan2gp', modelType: result.modelType, estimateUsd: result.estimateUsd } } as MediaAsset;
  }
  const referenceAsset = args.referenceAssetId ? resolveAsset(args.referenceAssetId, state, 'audio') : undefined;
  const referenceAudioPath = referenceAsset?.src;
  const sourceAsset = args.sourceAssetId ? resolveAsset(args.sourceAssetId, state) : undefined;
  const sourceRevisions = [...new Set(
    [referenceAsset?.sourceRevision, sourceAsset?.sourceRevision].filter((revision): revision is string => Boolean(revision)),
  )];
  const response = await fetch('/generate/music', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...args,
      prompt,
      referenceAudioPath,
      sourceAssetPath: sourceAsset?.src,
      sourceAssetKind: sourceAsset?.kind,
      sourceRevisions,
      referenceAssetId: undefined,
      sourceAssetId: undefined,
    }),
  });
  const result = await response.json().catch(() => ({})) as MusicResponse;
  if (!response.ok) throw new Error(result.error ?? `music generation failed (${response.status})`);
  if (!result.operationId || !result.jobId || result.status !== 'queued') throw new Error('music generation returned an invalid job submission');
  return {
    operationId: result.operationId,
    jobId: result.jobId,
    status: result.status,
    provider: result.provider,
    providerTaskId: result.providerTaskId,
    acceptedAt: result.acceptedAt,
    sourceRevisions: result.sourceRevisions ?? sourceRevisions,
  };
}
