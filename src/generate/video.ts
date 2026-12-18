import type { MediaAsset, TimelineItem, TimelineState } from '../editor/types';
import { sourceWindowForTimelineRange } from '../editor/sourceLimit';
import { getFalModel } from '../../shared/fal-models';
import {
  FAL_VIDEO_EDIT_MODELS,
  getFalVideoEditModel,
  type FalVideoEditModelDefinition,
} from '../../shared/fal-video-edit-models';

export interface SubmitVideoArgs {
  operationId?: string;
  pixelRouterModel?: string;
  model: 'seedance2' | 'kling' | 'hailuo' | 'byteplus' | 'grok-imagine-video' | 'ofox' | 'agnes-video' | 'pixelrouter' | 'fal' | 'gemini-omni';
  /** Explicit curated Fal model ID; omitted uses the saved Fal default. */
  falModel?: string;
  prompt?: string;
  name?: string;
  durationSeconds?: number | string;
  ratio?: string;
  resolution?: '360p' | '480p' | '512p' | '540p' | '720p' | '768p' | '1080p' | '480P' | '720P' | '768P' | '1080P' | '4k';
  mode?: 'std' | 'pro' | 'edit';
  firstFrame?: string;
  lastFrame?: string;
  refImages?: string[];
  refVideos?: string[];
  refAudios?: string[];
  /** Kling only: feature (default) = motion/style ref; base = video to edit. */
  refVideoMode?: 'feature' | 'base';
  /** Hailuo only: MiniMax prompt optimizer (default true). */
  promptOptimizer?: boolean;
  /** Hailuo only: faster pretreatment when optimizer is on. */
  fastPretreatment?: boolean;
  /** Seedance-only provider controls. */
  generateAudio?: boolean;
  seed?: number;
  cameraFixed?: boolean;
  watermark?: boolean;
  returnLastFrame?: boolean;
  executionExpiresAfter?: number;
  priority?: number;
  multiPrompts?: Array<{ prompt: string; duration: number | string; index: number }>;
  shotType?: 'customize' | 'intelligence';
  /** Fal edit mode only: one project video asset or timeline video clip plus optional source-clock range. */
  sourceAssetId?: string;
  sourceClipId?: string;
  sourceStartSeconds?: number;
  sourceEndSeconds?: number;
  sourceDurationSeconds?: number;
  /** Fal edit mode only: keep the source audio (mapped per provider). */
  keepAudio?: boolean;
}

export type GenerationReferenceRole = 'first-frame' | 'last-frame' | 'reference-image' | 'reference-video' | 'reference-audio';

interface GenerationReferenceBase {
  role: GenerationReferenceRole;
  assetId: string;
  path: string;
  sourceRevision?: string;
}

export interface AssetMasterGenerationReference extends GenerationReferenceBase {
  kind: 'asset-master';
}

export interface TimelineSliceGenerationReference extends GenerationReferenceBase {
  kind: 'timeline-slice';
  /** Timeline clip identity when the source came from a clip; absent for asset-range edits. */
  itemId?: string;
  srcInFrame: number;
  srcOutFrame: number;
  playbackRate: number;
  timelineDurationInFrames: number;
  fps: number;
  /** Keep the source audio in the materialized slice (generative edits that request keepAudio). */
  preserveAudio?: boolean;
}

export type GenerationReference = AssetMasterGenerationReference | TimelineSliceGenerationReference;

export interface GenerationReferencePreflightIssue {
  code: string;
  model: SubmitVideoArgs['model'];
  role?: GenerationReferenceRole;
  message: string;
}

export class GenerationReferencePreflightError extends Error {
  readonly code = 'generation_reference_preflight';
  readonly issues: GenerationReferencePreflightIssue[];

  constructor(issues: GenerationReferencePreflightIssue[]) {
    super(issues.map((issue) => issue.message).join('; '));
    this.name = 'GenerationReferencePreflightError';
    this.issues = issues;
  }
}

interface VideoResponse {
  operationId?: string;
  jobId?: string;
  status?: 'queued';
  provider?: string;
  providerTaskId?: string;
  acceptedAt?: number;
  sourceRevisions?: string[];
  error?: string;
  code?: string;
  issues?: GenerationReferencePreflightIssue[];
}

export interface VideoGenerationSubmission {
  operationId: string;
  jobId: string;
  status: 'queued';
  provider?: string;
  providerTaskId?: string;
  acceptedAt?: number;
  sourceRevisions?: string[];
  /** Present for mode=edit: identifies the candidate take and the unchanged source. */
  edit?: VideoEditSubmissionInfo;
}

/** Client-resolved source range for a generative edit submission. */
export interface VideoEditSubmissionInfo {
  falModel: string;
  sourceAssetId: string;
  sourceClipId?: string;
  sourceStartSeconds: number;
  sourceEndSeconds: number;
  durationSeconds: number;
  requestedDurationSeconds: number;
  /** True when the requested source range exceeded the model maximum and was shortened. */
  clamped: boolean;
  keepAudio?: boolean;
}

function sameOriginUploadPath(rawPath: string, ref: string): string {
  let pathname = rawPath;
  if (rawPath.startsWith('http')) {
    const url = new URL(rawPath, location.origin);
    if (url.origin !== location.origin) throw new Error(`external asset URLs are not accepted: ${ref}`);
    pathname = url.pathname;
  }
  if (!pathname.startsWith('/media/uploads/')) throw new Error(`generation reference must be a project upload: ${ref}`);
  return pathname;
}

function resolveAssetForReference(ref: string, state: TimelineState, kind: MediaAsset['kind'], item?: TimelineItem): MediaAsset {
  const cleanRef = ref.replace(/^asset:\/\//, '');
  const path = item?.src ? sameOriginUploadPath(item.src, ref) : cleanRef;
  const all = state.assets ?? [];
  const exact = all.filter((asset) => asset.id === cleanRef || asset.name === cleanRef || asset.src === path);
  const candidates = exact.length ? exact : all.filter((asset) => asset.id.startsWith(cleanRef));
  if (candidates.length !== 1) throw new Error(candidates.length ? `asset reference is ambiguous: ${ref}` : `asset not found: ${ref}`);
  if (candidates[0].kind !== kind) throw new Error(`asset is not ${kind}: ${ref}`);
  return candidates[0];
}

function resolveReference(
  ref: string,
  state: TimelineState,
  kind: MediaAsset['kind'],
  role: GenerationReferenceRole,
): GenerationReference {
  const cleanRef = ref.replace(/^asset:\/\//, '');
  const item = state.items.find((candidate) => candidate.id === cleanRef || candidate.name === cleanRef);
  if (item && item.kind !== kind) throw new Error(`timeline reference is not ${kind}: ${ref}`);
  const asset = resolveAssetForReference(ref, state, kind, item);
  const path = sameOriginUploadPath(item?.src ?? asset.src, ref);
  const sourceRevision = item?.sourceRevision ?? asset.sourceRevision;
  if (!item || (kind !== 'video' && kind !== 'audio')) {
    return { kind: 'asset-master', role, assetId: asset.id, path, sourceRevision };
  }
  const window = sourceWindowForTimelineRange(item, 0, item.durationInFrames);
  const sourceLimit = asset.durationInFrames > 0 ? asset.durationInFrames : Number.POSITIVE_INFINITY;
  const srcInFrame = Math.min(sourceLimit, window.startFrame);
  const srcOutFrame = Math.max(srcInFrame, Math.min(sourceLimit, window.endFrame));
  return {
    kind: 'timeline-slice',
    role,
    assetId: asset.id,
    itemId: item.id,
    path,
    sourceRevision,
    srcInFrame,
    srcOutFrame,
    playbackRate: Math.max(0.01, item.playbackRate ?? 1),
    timelineDurationInFrames: item.durationInFrames,
    fps: state.fps,
  };
}

/** Provider/model/role validation before a paid provider request is submitted. */
export function preflightGenerationReferences(
  model: SubmitVideoArgs['model'],
  references: readonly GenerationReference[],
): void {
  const issues: GenerationReferencePreflightIssue[] = [];
  const count = (role: GenerationReferenceRole) => references.filter((reference) => reference.role === role).length;
  const firstFrames = count('first-frame');
  const lastFrames = count('last-frame');
  const images = count('reference-image');
  const videos = count('reference-video');
  const audios = count('reference-audio');

  for (const reference of references) {
    const expected = reference.role === 'reference-video' ? 'video'
      : reference.role === 'reference-audio' ? 'audio' : 'image';
    if (reference.kind === 'timeline-slice' && expected === 'image') {
      issues.push({ code: 'role_slice_unsupported', model, role: reference.role, message: `${model} ${reference.role} must use an image asset master, not a timeline slice` });
    }
    if (reference.kind === 'timeline-slice' && !(reference.srcOutFrame > reference.srcInFrame)) {
      issues.push({ code: 'empty_timeline_slice', model, role: reference.role, message: `${model} ${reference.role} timeline slice is empty` });
    }
  }
  if (lastFrames && !firstFrames) {
    issues.push({ code: 'last_frame_requires_first', model, role: 'last-frame', message: `${model} lastFrame requires firstFrame` });
  }
  if (model === 'hailuo' && (images || videos || audios)) {
    issues.push({ code: 'hailuo_reference_role', model, message: 'hailuo does not support reference arrays; use firstFrame and optional lastFrame' });
  }
  if (model === 'seedance2' || model === 'byteplus') {
    if (lastFrames && (images || videos || audios)) {
      issues.push({ code: 'seedance_last_frame_conflict', model, role: 'last-frame', message: `${model} lastFrame cannot be combined with reference arrays` });
    }
    if (images > 9 || videos > 3 || audios > 3) {
      issues.push({ code: 'seedance_reference_limit', model, message: `${model} supports at most 9 images, 3 videos, and 3 audio references` });
    }
    if (audios && !firstFrames && !images && !videos) {
      issues.push({ code: 'seedance_audio_requires_visual', model, role: 'reference-audio', message: `${model} audio references require a visual reference` });
    }
  }
  if (model === 'kling') {
    if (audios) issues.push({ code: 'kling_audio_unsupported', model, role: 'reference-audio', message: 'kling does not support audio references' });
    if (videos > 1) issues.push({ code: 'kling_video_limit', model, role: 'reference-video', message: 'kling accepts at most one reference video' });
    const imageCount = firstFrames + lastFrames + images;
    const maxImages = videos ? 4 : 7;
    if (imageCount > maxImages) {
      issues.push({ code: 'kling_image_limit', model, role: 'reference-image', message: `kling accepts at most ${maxImages} total image references for this request` });
    }
  }
  if (issues.length) throw new GenerationReferencePreflightError(issues);
}

function validateOptionalSeconds(name: string, value: number | undefined): void {
  if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
    throw new Error(`${name} must be a non-negative finite number of seconds`);
  }
}

interface ResolvedVideoEditSource {
  reference: TimelineSliceGenerationReference;
  info: VideoEditSubmissionInfo;
}

function resolveVideoEditSource(
  args: SubmitVideoArgs,
  state: TimelineState,
  model: FalVideoEditModelDefinition,
): ResolvedVideoEditSource {
  const sourceAssetId = args.sourceAssetId?.trim();
  const sourceClipId = args.sourceClipId?.trim();
  if (!sourceAssetId && !sourceClipId) {
    throw new Error('Fal video edit requires sourceAssetId or sourceClipId');
  }
  if (sourceAssetId && sourceClipId) {
    throw new Error('Use either sourceAssetId or sourceClipId, not both');
  }
  validateOptionalSeconds('sourceStartSeconds', args.sourceStartSeconds);
  validateOptionalSeconds('sourceEndSeconds', args.sourceEndSeconds);
  validateOptionalSeconds('sourceDurationSeconds', args.sourceDurationSeconds);
  if (args.sourceEndSeconds !== undefined && args.sourceDurationSeconds !== undefined) {
    throw new Error('Use either sourceEndSeconds or sourceDurationSeconds, not both');
  }
  if (args.sourceDurationSeconds !== undefined && args.sourceDurationSeconds <= 0) {
    throw new Error('sourceDurationSeconds must be greater than 0');
  }
  if (args.sourceEndSeconds !== undefined && args.sourceEndSeconds <= (args.sourceStartSeconds ?? 0)) {
    throw new Error('sourceEndSeconds must be greater than sourceStartSeconds');
  }
  const fps = state.fps;
  if (!(Number.isFinite(fps) && fps > 0)) throw new Error('timeline fps is unavailable; cannot resolve a video edit range');

  let item: TimelineItem | undefined;
  let asset: MediaAsset;
  if (sourceClipId) {
    const clean = sourceClipId.replace(/^asset:\/\//, '');
    item = state.items.find((candidate) => candidate.id === clean || candidate.name === clean);
    if (!item) throw new Error(`source clip not found: ${sourceClipId}`);
    if (item.kind !== 'video') throw new Error(`source clip is not video: ${sourceClipId}`);
    asset = resolveAssetForReference(sourceClipId, state, 'video', item);
  } else {
    asset = resolveAssetForReference(sourceAssetId!, state, 'video');
  }
  const path = sameOriginUploadPath(item?.src ?? asset.src, sourceAssetId ?? sourceClipId ?? '');
  const totalFrames = asset.durationInFrames;
  if (!(Number.isFinite(totalFrames) && totalFrames > 0)) {
    throw new Error(`source asset has no known duration: ${asset.id}`);
  }
  const totalSeconds = totalFrames / fps;
  const hasExplicitRange = args.sourceStartSeconds !== undefined
    || args.sourceEndSeconds !== undefined
    || args.sourceDurationSeconds !== undefined;
  let startFrame: number;
  let endFrame: number;
  if (!hasExplicitRange && item) {
    // A clip defaults to its visible source window, played at normal speed.
    const window = sourceWindowForTimelineRange(item, 0, item.durationInFrames);
    startFrame = Math.max(0, Math.floor(window.startFrame));
    endFrame = Math.min(totalFrames, Math.ceil(window.endFrame));
  } else {
    const startSeconds = args.sourceStartSeconds ?? 0;
    if (startSeconds >= totalSeconds - 1e-9) {
      throw new Error(`sourceStartSeconds ${startSeconds}s is outside the source asset (${totalSeconds.toFixed(2)}s)`);
    }
    const endSeconds = args.sourceEndSeconds !== undefined
      ? args.sourceEndSeconds
      : args.sourceDurationSeconds !== undefined
        ? startSeconds + args.sourceDurationSeconds
        : totalSeconds;
    if (endSeconds > totalSeconds + 1e-6) {
      throw new Error(`source range ends at ${endSeconds}s but the source asset is only ${totalSeconds.toFixed(2)}s`);
    }
    if (endSeconds <= startSeconds) throw new Error('video edit source range is empty');
    startFrame = Math.max(0, Math.round(startSeconds * fps));
    endFrame = Math.min(totalFrames, Math.round(Math.min(endSeconds, totalSeconds) * fps));
  }
  if (!(endFrame > startFrame)) throw new Error('video edit source range is empty');

  let durationSeconds = (endFrame - startFrame) / fps;
  const requestedDurationSeconds = durationSeconds;
  let clamped = false;
  if (durationSeconds > model.maxSourceSeconds + 1e-6) {
    // Never round above the provider maximum.
    endFrame = startFrame + Math.floor(model.maxSourceSeconds * fps + 1e-6);
    durationSeconds = (endFrame - startFrame) / fps;
    clamped = true;
  }
  if (durationSeconds + 1e-6 < model.minSourceSeconds) {
    throw new Error(`${model.label} requires a source segment of at least ${model.minSourceSeconds}s; the selected segment is ${durationSeconds.toFixed(2)}s`);
  }
  if (durationSeconds > model.maxSourceSeconds + 1e-6) {
    throw new Error(`${model.label} accepts a source segment up to ${model.maxSourceSeconds}s`);
  }

  const startSeconds = startFrame / fps;
  const endSeconds = endFrame / fps;
  const sourceRevision = item?.sourceRevision ?? asset.sourceRevision;
  return {
    reference: {
      kind: 'timeline-slice',
      role: 'reference-video',
      assetId: asset.id,
      ...(item ? { itemId: item.id } : {}),
      path,
      ...(sourceRevision ? { sourceRevision } : {}),
      srcInFrame: startFrame,
      srcOutFrame: endFrame,
      playbackRate: 1,
      timelineDurationInFrames: endFrame - startFrame,
      fps,
      preserveAudio: args.keepAudio !== false,
    },
    info: {
      falModel: model.id,
      sourceAssetId: asset.id,
      ...(item ? { sourceClipId: item.id } : {}),
      sourceStartSeconds: startSeconds,
      sourceEndSeconds: endSeconds,
      durationSeconds,
      requestedDurationSeconds,
      clamped,
      ...(args.keepAudio !== undefined ? { keepAudio: args.keepAudio } : {}),
    },
  };
}

function validateVideoEditArgs(args: SubmitVideoArgs, model: FalVideoEditModelDefinition): void {
  if (!args.prompt?.trim()) throw new Error('Fal video edit requires a prompt describing the change');
  if (model.maxPromptLength !== undefined && args.prompt.trim().length > model.maxPromptLength) {
    throw new Error(`${model.label} prompt must be at most ${model.maxPromptLength} characters`);
  }
  if (args.durationSeconds !== undefined) {
    throw new Error('Fal video edit uses sourceStartSeconds/sourceEndSeconds/sourceDurationSeconds instead of durationSeconds');
  }
  if (args.ratio !== undefined) throw new Error('Fal video edit preserves the source framing; ratio is not supported');
  if (args.resolution !== undefined) throw new Error('Fal video edit preserves the source framing; resolution is not supported');
  if (args.firstFrame || args.lastFrame) throw new Error('Fal video edit does not accept firstFrame/lastFrame; use sourceAssetId or sourceClipId');
  if (args.refVideos?.length) throw new Error('Fal video edit selects its source through sourceAssetId or sourceClipId');
  if (args.refAudios?.length) throw new Error('Fal video edit does not accept refAudios');
  if (args.refVideoMode !== undefined) throw new Error('Fal video edit does not accept refVideoMode');
  if (args.refImages?.length && !model.supportsReferenceImages) {
    throw new Error(`${model.label} does not support reference images`);
  }
  if (args.refImages && args.refImages.length > model.maxReferenceImages) {
    throw new Error(`${model.label} supports at most ${model.maxReferenceImages} reference image${model.maxReferenceImages === 1 ? '' : 's'}`);
  }
  if (args.keepAudio !== undefined && typeof args.keepAudio !== 'boolean') {
    throw new Error('keepAudio must be a boolean');
  }
}

export async function submitVideo(args: SubmitVideoArgs, state: TimelineState): Promise<VideoGenerationSubmission> {
  const isEdit = args.mode === 'edit';
  let editSource: ResolvedVideoEditSource | undefined;
  if (isEdit) {
    if (args.model !== 'fal') {
      throw new Error(`${args.model} does not support generative video edit mode; use model:'fal' with an edit falModel (${FAL_VIDEO_EDIT_MODELS.map((model) => model.id).join(', ')})`);
    }
    const editModel = getFalVideoEditModel(args.falModel);
    if (!editModel) {
      const generationModel = getFalModel(args.falModel ?? '');
      if (generationModel) {
        throw new Error(`${generationModel.label} does not support generative video edit; choose an edit model: ${FAL_VIDEO_EDIT_MODELS.map((model) => model.id).join(', ')}`);
      }
      throw new Error(`Choose a Fal video edit model for mode=edit: ${FAL_VIDEO_EDIT_MODELS.map((model) => model.id).join(', ')}`);
    }
    validateVideoEditArgs(args, editModel);
    editSource = resolveVideoEditSource(args, state, editModel);
  } else if (args.model === 'fal' && getFalVideoEditModel(args.falModel)) {
    throw new Error(`${args.falModel} is an edit-only Fal model; set mode:'edit' to use it`);
  }
  const firstFrame = args.firstFrame ? resolveReference(args.firstFrame, state, 'image', 'first-frame') : undefined;
  const lastFrame = args.lastFrame ? resolveReference(args.lastFrame, state, 'image', 'last-frame') : undefined;
  const refImages = (args.refImages ?? []).map((ref) => resolveReference(ref, state, 'image', 'reference-image'));
  const refVideos = editSource
    ? [editSource.reference]
    : (args.refVideos ?? []).map((ref) => resolveReference(ref, state, 'video', 'reference-video'));
  const refAudios = (args.refAudios ?? []).map((ref) => resolveReference(ref, state, 'audio', 'reference-audio'));
  const references = [firstFrame, lastFrame, ...refImages, ...refVideos, ...refAudios]
    .filter((reference): reference is GenerationReference => reference !== undefined);
  preflightGenerationReferences(args.model, references);
  const sourceRevisions = [...new Set(references.map((reference) => reference.sourceRevision).filter((revision): revision is string => Boolean(revision)))];
  const response = await fetch('/generate/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...args,
      generationReferences: references,
      sourceRevisions,
      firstFramePath: firstFrame?.path,
      lastFramePath: lastFrame?.path,
      refImagePaths: refImages.map((reference) => reference.path),
      refVideoPaths: refVideos.map((reference) => reference.path),
      refAudioPaths: refAudios.map((reference) => reference.path),
    }),
  });
  const result = await response.json().catch(() => ({})) as VideoResponse;
  if (!response.ok) {
    if (result.code === 'generation_reference_preflight' && result.issues?.length) {
      throw new GenerationReferencePreflightError(result.issues);
    }
    throw new Error(result.error ?? `video generation failed (${response.status})`);
  }
  if (!result.operationId || !result.jobId || result.status !== 'queued') throw new Error('video generation returned an invalid job submission');
  return {
    operationId: result.operationId,
    jobId: result.jobId,
    status: result.status,
    provider: result.provider,
    providerTaskId: result.providerTaskId,
    acceptedAt: result.acceptedAt,
    sourceRevisions: result.sourceRevisions ?? sourceRevisions,
    ...(editSource ? { edit: editSource.info } : {}),
  };
}
