import { buildFalCatalogVideoRequest } from './fal-catalog-input.ts';
import {
  FAL_VIDEO_EDIT_MODELS,
  getFalVideoEditModel,
} from '../../shared/fal-video-edit-models.ts';
import { validateFalVideoEdit } from './video-validation-edit.ts';

export {
  falVideoEditCatalogInput,
  videoEditSourceInfo,
} from './video-validation-edit.ts';
export interface MultiPrompt { prompt: string; duration: number | string; index: number }
export type VideoResolution = '360p' | '480p' | '512p' | '540p' | '720p' | '768p' | '1080p' | '480P' | '720P' | '768P' | '1080P' | '4k';
export type KlingVideoReferType = 'feature' | 'base';
export type VideoGenerationMode = 'std' | 'pro' | 'edit';

/** Source range of a generative edit, normalized from its timeline-slice reference. */
export interface VideoEditSourceInfo {
  assetId?: string;
  clipId?: string;
  startSeconds?: number;
  endSeconds?: number;
}

export interface VideoRequest {
  operationId?: string;
  model?: 'seedance2' | 'kling' | 'hailuo' | 'byteplus' | 'grok-imagine-video' | 'ofox' | 'agnes-video' | 'imagineart' | 'fal' | 'gemini-omni';
  /** Explicit curated Fal model ID; omitted uses the saved Fal default. */
  falModel?: string;
  prompt?: string;
  name?: string;
  durationSeconds?: number | string;
  ratio?: string;
  resolution?: VideoResolution;
  mode?: VideoGenerationMode;
  firstFramePath?: string;
  lastFramePath?: string;
  refImagePaths?: string[];
  refVideoPaths?: string[];
  refAudioPaths?: string[];
  /** Versioned reference descriptors; server derives provider paths from these. */
  generationReferences?: unknown[];
  sourceRevisions?: string[];
  refVideoMode?: KlingVideoReferType;
  promptOptimizer?: boolean;
  fastPretreatment?: boolean;
  generateAudio?: boolean;
  seed?: number;
  cameraFixed?: boolean;
  watermark?: boolean;
  returnLastFrame?: boolean;
  executionExpiresAfter?: number;
  priority?: number;
  multiPrompts?: MultiPrompt[];
  shotType?: 'customize' | 'intelligence';
  /** Generative edit (Fal video-to-video): source asset/clip plus optional source-clock range. */
  sourceAssetId?: string;
  sourceClipId?: string;
  sourceStartSeconds?: number;
  sourceEndSeconds?: number;
  sourceDurationSeconds?: number;
  keepAudio?: boolean;
}

export interface ValidVideoRequest extends Omit<VideoRequest, 'model' | 'prompt' | 'durationSeconds' | 'ratio' | 'refImagePaths' | 'refVideoPaths' | 'refAudioPaths'> {
  model: 'seedance2' | 'kling' | 'hailuo' | 'byteplus' | 'grok-imagine-video' | 'ofox' | 'agnes-video' | 'imagineart' | 'fal' | 'gemini-omni';
  /** Explicit curated Fal model ID; omitted uses the saved Fal default. */
  falModel?: string;
  prompt: string;
  durationSeconds: number;
  durationSpecified: boolean;
  ratioSpecified?: boolean;
  ratio: string;
  refImagePaths: string[];
  refVideoPaths: string[];
  refAudioPaths: string[];
  /** Resolved edit source metadata, derived from the materialized edit-source reference. */
  editSource?: VideoEditSourceInfo;
}

export function videoSeconds(value: number | string | undefined, fallback: number): number {
  const parsed = typeof value === 'string' ? Number(value.trim().replace(/s$/i, '')) : value ?? fallback;
  if (!Number.isInteger(parsed)) throw new Error('durationSeconds must be an integer');
  return parsed;
}

export function hailuoApiResolution(resolution?: VideoResolution): '512P' | '768P' | '1080P' {
  if (resolution === '512p') return '512P';
  return resolution === '1080p' ? '1080P' : '768P';
}

export function seedanceApiResolution(resolution?: VideoResolution): '480p' | '720p' | '1080p' | '4k' {
  if (resolution === '480p' || resolution === '1080p' || resolution === '4k') return resolution;
  return '720p';
}

const SEEDANCE_KEYS = ['generateAudio', 'seed', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority'] as const;

function rejectSeedanceOptions(input: VideoRequest): void {
  if (SEEDANCE_KEYS.some((key) => input[key] !== undefined)) {
    throw new Error('generateAudio/seed/cameraFixed/watermark/returnLastFrame/executionExpiresAfter/priority are supported by seedance2/byteplus only');
  }
}

function validateSeedanceOptions(input: VideoRequest): void {
  for (const key of ['generateAudio', 'cameraFixed', 'watermark', 'returnLastFrame'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') throw new Error(`${key} must be a boolean`);
  }
  if (input.seed !== undefined && !Number.isSafeInteger(input.seed)) throw new Error('seed must be a safe integer');
  if (input.executionExpiresAfter !== undefined
    && (!Number.isInteger(input.executionExpiresAfter) || input.executionExpiresAfter < 3600 || input.executionExpiresAfter > 259200)) {
    throw new Error('executionExpiresAfter must be an integer from 3600 to 259200');
  }
  if (input.priority !== undefined && (!Number.isInteger(input.priority) || input.priority < 0 || input.priority > 9)) {
    throw new Error('priority must be an integer from 0 to 9');
  }
}

function common(input: VideoRequest, model: ValidVideoRequest['model']): ValidVideoRequest {
  return {
    ...input, model, prompt: String(input.prompt ?? '').trim(), ratio: String(input.ratio ?? '16:9'),
    durationSeconds: videoSeconds(input.durationSeconds, model === 'hailuo' ? 6 : 5),
    durationSpecified: input.durationSeconds !== undefined,
    ratioSpecified: input.ratio !== undefined,
    refImagePaths: input.refImagePaths ?? [], refVideoPaths: input.refVideoPaths ?? [], refAudioPaths: input.refAudioPaths ?? [],
  };
}

function validateHailuo(input: ValidVideoRequest): ValidVideoRequest {
  if (!input.prompt || input.prompt.length > 2000) throw new Error('hailuo prompt is required and must be at most 2000 characters');
  if (input.durationSeconds !== 6 && input.durationSeconds !== 10) throw new Error('hailuo durationSeconds must be 6 or 10');
  if (input.lastFramePath && !input.firstFramePath) throw new Error('lastFrame requires firstFrame');
  if (input.refImagePaths.length || input.refVideoPaths.length || input.refAudioPaths.length) {
    throw new Error('hailuo does not support refImages/refVideos/refAudios; use firstFrame (and optional lastFrame) only');
  }
  if (input.mode || input.shotType || input.multiPrompts?.length) throw new Error('mode and multi-shot parameters are supported by kling only');
  if (input.resolution && !['512p', '720p', '1080p'].includes(input.resolution)) throw new Error('hailuo resolution must be 512p, 720p, or 1080p');
  if (input.resolution === '512p' && !input.firstFramePath) throw new Error('hailuo 512p is supported for image-to-video only');
  if (input.resolution === '512p' && input.lastFramePath) throw new Error('hailuo first-and-last-frame mode does not support 512p');
  if ((input.resolution ?? '720p') === '1080p' && input.durationSeconds === 10) throw new Error('hailuo 1080p only supports durationSeconds 6; use 720p for 10s or set durationSeconds to 6');
  if (input.refVideoMode) throw new Error('refVideoMode is supported by kling only');
  rejectSeedanceOptions(input);
  if (input.promptOptimizer !== undefined && typeof input.promptOptimizer !== 'boolean') throw new Error('promptOptimizer must be a boolean');
  if (input.fastPretreatment !== undefined && typeof input.fastPretreatment !== 'boolean') throw new Error('fastPretreatment must be a boolean');
  if (input.fastPretreatment === true && input.promptOptimizer === false) throw new Error('fastPretreatment requires promptOptimizer to be true (or omitted)');
  return input;
}

function validateSeedance(input: ValidVideoRequest): ValidVideoRequest {
  const model = input.model; // seedance2 or byteplus — same Ark Seedance API/constraints
  if (!input.prompt) throw new Error('prompt is required');
  if (input.durationSeconds < 2 || input.durationSeconds > 15) throw new Error(`${model} durationSeconds must be between 2 and 15`);
  if (!['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'].includes(input.ratio)) throw new Error(`${model} does not support ratio ${input.ratio}`);
  if (input.resolution && !['480p', '720p', '1080p', '4k'].includes(input.resolution)) throw new Error(`${model} resolution must be 480p, 720p, 1080p, or 4k`);
  if (input.lastFramePath && !input.firstFramePath) throw new Error('lastFrame requires firstFrame');
  if (input.lastFramePath && (input.refImagePaths.length || input.refVideoPaths.length || input.refAudioPaths.length)) throw new Error(`${model} lastFrame mode cannot be combined with references`);
  if (input.refImagePaths.length > 9 || input.refVideoPaths.length > 3 || input.refAudioPaths.length > 3) throw new Error(`${model} reference limit exceeded`);
  if (input.refAudioPaths.length && !input.firstFramePath && !input.refImagePaths.length && !input.refVideoPaths.length) throw new Error(`${model} audio references require a visual reference`);
  if (input.shotType || input.multiPrompts?.length) throw new Error('multi-shot parameters are supported by kling only');
  if (input.refVideoMode) throw new Error('refVideoMode is supported by kling only');
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  validateSeedanceOptions(input);
  return input;
}

function validateKlingShots(input: ValidVideoRequest): void {
  if (input.shotType !== 'customize') {
    if (input.multiPrompts?.length) throw new Error('kling multiPrompts require shotType=customize');
    if (!input.prompt) throw new Error('prompt is required');
    return;
  }
  if (input.prompt) throw new Error('omit prompt for kling customize; use multiPrompts');
  const shots = input.multiPrompts ?? [];
  if (shots.length < 2 || shots.length > 6) throw new Error('kling customize requires 2 to 6 multiPrompts');
  let total = 0;
  shots.forEach((shot, index) => {
    const duration = videoSeconds(shot.duration, 0);
    if (shot.index !== index + 1) throw new Error('kling multiPrompt indexes must be consecutive from 1');
    if (!shot.prompt?.trim() || shot.prompt.length > 512) throw new Error('each kling multiPrompt requires a prompt of at most 512 characters');
    if (duration < 1) throw new Error('each kling multiPrompt duration must be at least 1 second');
    total += duration;
  });
  if (total !== input.durationSeconds) throw new Error('kling multiPrompt durations must sum to durationSeconds');
}

function validateKling(input: ValidVideoRequest): ValidVideoRequest {
  if (input.durationSeconds < 3 || input.durationSeconds > 15) throw new Error('kling durationSeconds must be between 3 and 15');
  if (!['16:9', '9:16', '1:1'].includes(input.ratio)) throw new Error(`kling does not support ratio ${input.ratio}`);
  if (input.lastFramePath && !input.firstFramePath) throw new Error('lastFrame requires firstFrame');
  if (input.refAudioPaths.length) throw new Error('kling does not support refAudios');
  if (input.refVideoPaths.length > 1) throw new Error('kling accepts at most 1 reference video');
  if (input.refVideoMode && input.refVideoMode !== 'feature' && input.refVideoMode !== 'base') {
    throw new Error('kling refVideoMode must be feature or base');
  }
  if (input.refVideoMode && !input.refVideoPaths.length) throw new Error('refVideoMode requires refVideos');
  const imageCount = Number(Boolean(input.firstFramePath)) + Number(Boolean(input.lastFramePath)) + input.refImagePaths.length;
  const maxImages = input.refVideoPaths.length ? 4 : 7;
  if (imageCount > maxImages) throw new Error(input.refVideoPaths.length ? 'kling with refVideos accepts at most 4 images total (first/last/refImages)' : 'kling accepts at most 7 images');
  if (input.resolution && !['720p', '1080p'].includes(input.resolution)) throw new Error('kling resolution must be 720p or 1080p when set');
  if (input.mode && input.resolution && (input.mode === 'pro') !== (input.resolution === '1080p')) throw new Error('kling mode and resolution conflict');
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  rejectSeedanceOptions(input);
  validateKlingShots(input);
  if (input.prompt.length > 2500) throw new Error('kling prompt must be at most 2500 characters');
  return input;
}

/** xAI Grok Imagine Video (text-to-video): 1–15s, its own ratio set, 480/720/1080p.
 * Audio is always generated; no reference or editing options in this integration. */
function validateGrok(input: ValidVideoRequest): ValidVideoRequest {
  if (!input.prompt || input.prompt.length > 4000) throw new Error('grok-imagine-video prompt is required and must be at most 4000 characters');
  if (input.durationSeconds < 1 || input.durationSeconds > 15) throw new Error('grok-imagine-video durationSeconds must be between 1 and 15');
  if (!['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3'].includes(input.ratio)) {
    throw new Error(`grok-imagine-video does not support ratio ${input.ratio}`);
  }
  if (input.resolution && !['480p', '720p', '1080p'].includes(input.resolution)) throw new Error('grok-imagine-video resolution must be 480p, 720p, or 1080p');
  if (input.firstFramePath || input.lastFramePath || input.refImagePaths.length || input.refVideoPaths.length || input.refAudioPaths.length) {
    throw new Error('grok-imagine-video is text-to-video only; references and frames are not supported');
  }
  if (input.mode || input.shotType || input.multiPrompts?.length || input.refVideoMode) {
    throw new Error('multi-shot and editing options are not supported by grok-imagine-video');
  }
  rejectSeedanceOptions(input);
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) {
    throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  }
  return input;
}

/** Google Gemini Omni Flash: T2V / I2V / first+last / up to 6 image refs. Ratios 16:9|9:16;
 * resolutions 360p|720p|1080p|4k. Duration 3–15 s (3–10 s with first+last frames); unset → API default 10 s. */
function validateGeminiOmni(input: ValidVideoRequest): ValidVideoRequest {
  if (!input.prompt || input.prompt.length > 4000) {
    throw new Error('gemini-omni prompt is required and must be at most 4000 characters');
  }
  if (input.durationSeconds < 3 || input.durationSeconds > 15) {
    throw new Error('gemini-omni durationSeconds must be between 3 and 15');
  }
  if (input.firstFramePath && input.lastFramePath && input.durationSeconds > 10) {
    throw new Error('gemini-omni first+last frame interpolation supports durationSeconds 3 to 10');
  }
  if (!['16:9', '9:16'].includes(input.ratio)) {
    throw new Error(`gemini-omni does not support ratio ${input.ratio}; use 16:9 or 9:16`);
  }
  if (input.resolution && !['360p', '720p', '1080p', '4k'].includes(input.resolution)) {
    throw new Error('gemini-omni resolution must be 360p, 720p, 1080p, or 4k');
  }
  if (input.lastFramePath && !input.firstFramePath) throw new Error('lastFrame requires firstFrame');
  if ((input.firstFramePath || input.lastFramePath) && input.refImagePaths.length) {
    throw new Error('gemini-omni frame anchors (firstFrame/lastFrame) cannot be combined with refImages');
  }
  if (input.refImagePaths.length > 6) throw new Error('gemini-omni accepts at most 6 refImages');
  if (input.refVideoPaths.length || input.refAudioPaths.length) {
    throw new Error('gemini-omni refVideos/refAudios are not wired in this integration yet; use firstFrame/lastFrame or refImages');
  }
  if (input.mode || input.shotType || input.multiPrompts?.length || input.refVideoMode) {
    throw new Error('multi-shot and editing options are not supported by gemini-omni');
  }
  rejectSeedanceOptions(input);
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) {
    throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  }
  return input;
}

const OFOX_UNSUPPORTED_ARK_KEYS = ['cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority'] as const;

/** OFox multi-model video gateway: the API validates duration, resolution and
 * vendor per model with a clear 400 before any task is created, so only
 * cross-provider limits and unsupported options are enforced here. Text,
 * first/last-frame and image-reference modes are wired; frame anchors and
 * references are mutually exclusive at the API level (400 references_conflict),
 * enforced locally before any paid submission. */
function validateOfox(input: ValidVideoRequest): ValidVideoRequest {
  if (!input.prompt || input.prompt.length > 4000) throw new Error('ofox prompt is required and must be at most 4000 characters');
  if (input.durationSeconds < 2 || input.durationSeconds > 30) throw new Error('ofox durationSeconds must be between 2 and 30 (per-model limits are enforced by the API)');
  if (!['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9', '9:21'].includes(input.ratio)) {
    throw new Error(`ofox does not support ratio ${input.ratio}`);
  }
  if (input.resolution && !['480p', '720p', '1080p'].includes(input.resolution)) throw new Error('ofox resolution must be 480p, 720p, or 1080p (per-model support is enforced by the API)');
  if (input.lastFramePath && !input.firstFramePath) throw new Error('lastFrame requires firstFrame');
  if ((input.firstFramePath || input.lastFramePath) && input.refImagePaths.length) {
    throw new Error('ofox frame anchors (firstFrame/lastFrame) cannot be combined with refImages');
  }
  if (input.refImagePaths.length > 9) throw new Error('ofox accepts at most 9 refImages');
  if (input.refVideoPaths.length || input.refAudioPaths.length) {
    throw new Error('ofox refVideos/refAudios are not wired in this integration yet; use refImages or firstFrame/lastFrame');
  }
  if (input.mode || input.shotType || input.multiPrompts?.length || input.refVideoMode) {
    throw new Error('multi-shot and editing options are not supported by ofox');
  }
  for (const key of OFOX_UNSUPPORTED_ARK_KEYS) {
    if (input[key] !== undefined) throw new Error(`${key} is supported by seedance2/byteplus only`);
  }
  if (input.generateAudio !== undefined && typeof input.generateAudio !== 'boolean') throw new Error('generateAudio must be a boolean');
  if (input.seed !== undefined && !Number.isSafeInteger(input.seed)) throw new Error('seed must be a safe integer');
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) {
    throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  }
  return input;
}

function validateAgnes(input: ValidVideoRequest): ValidVideoRequest {
  if (!input.prompt) throw new Error('agnes-video prompt is required');
  if (input.durationSeconds < 4 || input.durationSeconds > 12) {
    throw new Error('agnes-video durationSeconds must be between 4 and 12');
  }
  if (input.ratio && !['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'].includes(input.ratio)) {
    throw new Error(`agnes-video does not support aspect ratio ${input.ratio}`);
  }
  if (input.resolution && input.resolution !== '720p' && input.resolution !== '720P') {
    throw new Error('agnes-video only supports 720p');
  }
  if (input.refImagePaths.length > 5) throw new Error('agnes-video supports at most 5 reference images');
  if (input.refAudioPaths.length > 3) throw new Error('agnes-video supports at most 3 reference audios');
  if (input.refVideoPaths.length) throw new Error('agnes-video does not support reference videos');
  if ((input.firstFramePath || input.lastFramePath) && (input.refImagePaths.length || input.refAudioPaths.length)) {
    throw new Error('agnes-video frame anchors cannot be combined with reference images or audios');
  }
  if (input.mode || input.shotType || input.multiPrompts?.length) throw new Error('agnes-video does not support multi-shot');
  if (input.refVideoMode) throw new Error('refVideoMode is supported by kling only');
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) {
    throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  }
  if (input.seed !== undefined && !Number.isSafeInteger(input.seed)) throw new Error('seed must be a safe integer');
  for (const key of ['generateAudio', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority'] as const) {
    if (input[key] !== undefined) throw new Error(`${key} is not supported by agnes-video`);
  }
  return input;
}

/** ImagineArt partner Seedance models: text-to-video only in this
 * integration. Per-model duration/resolution limits are enforced by the API
 * with a clear 400 before any task is created. */
function validateImagineArt(input: ValidVideoRequest): ValidVideoRequest {
  if (!input.prompt || input.prompt.length > 2000) throw new Error('imagineart prompt is required and must be at most 2000 characters');
  if (input.durationSeconds < 4 || input.durationSeconds > 15) throw new Error('imagineart durationSeconds must be between 4 and 15 (per-model limits are enforced by the API)');
  if (!['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'].includes(input.ratio)) {
    throw new Error(`imagineart does not support ratio ${input.ratio}`);
  }
  if (input.resolution && !['480p', '720p', '1080p'].includes(input.resolution)) {
    throw new Error('imagineart resolution must be 480p, 720p, or 1080p (per-model support is enforced by the API)');
  }
  if (input.firstFramePath || input.lastFramePath || input.refImagePaths.length
    || input.refVideoPaths.length || input.refAudioPaths.length) {
    throw new Error('imagineart is text-to-video only in this integration; frames and references are not supported');
  }
  if (input.mode || input.shotType || input.multiPrompts?.length || input.refVideoMode) {
    throw new Error('multi-shot and editing options are not supported by imagineart');
  }
  for (const key of ['seed', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority'] as const) {
    if (input[key] !== undefined) throw new Error(`${key} is not supported by imagineart`);
  }
  if (input.generateAudio !== undefined) {
    // The Seedance models on ImagineArt declare no generate_audio input;
    // sending it would be rejected as an unknown field.
    throw new Error('generateAudio is not supported by imagineart');
  }
  if (input.promptOptimizer !== undefined || input.fastPretreatment !== undefined) {
    throw new Error('promptOptimizer/fastPretreatment are supported by hailuo only');
  }
  return input;
}

export function validateVideoRequest(input: VideoRequest): ValidVideoRequest {
  if (input.mode === 'edit' && input.model !== 'fal') {
    throw new Error(`${input.model ?? 'this model'} does not support generative video edit mode; use model:'fal' with an edit falModel (${FAL_VIDEO_EDIT_MODELS.map((model) => model.id).join(', ')})`);
  }
  if (input.model === 'fal') {
    if (input.mode === 'edit') {
      return validateFalVideoEdit(common(input, 'fal'));
    }
    if (!input.falModel?.trim()) throw new Error('Choose a Fal video model in Settings or specify falModel');
    if (getFalVideoEditModel(input.falModel)) {
      throw new Error(`${input.falModel} is an edit-only Fal model; set mode:'edit' to use it`);
    }
    for (const key of ['mode', 'refVideoMode', 'promptOptimizer', 'fastPretreatment', 'seed', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority', 'multiPrompts', 'shotType'] as const) {
      if (input[key] !== undefined) throw new Error(`${key} is not supported by the Fal video integration`);
    }
    const normalized = common(input, 'fal');
    buildFalCatalogVideoRequest(falVideoCatalogInput(normalized));
    return normalized;
  }
  if (input.model !== 'seedance2' && input.model !== 'kling' && input.model !== 'hailuo' && input.model !== 'byteplus' && input.model !== 'grok-imagine-video' && input.model !== 'ofox' && input.model !== 'agnes-video' && input.model !== 'imagineart' && input.model !== 'gemini-omni') {
    throw new Error('model must be seedance2, kling, hailuo, byteplus, grok-imagine-video, ofox, agnes-video, imagineart, gemini-omni, or fal');
  }
  if (input.model === 'hailuo' && input.ratio !== undefined) throw new Error('hailuo does not accept ratio; framing follows the first frame when present');
  const normalized = common(input, input.model);
  if (normalized.model === 'hailuo') return validateHailuo(normalized);
  if (normalized.model === 'kling') return validateKling(normalized);
  if (normalized.model === 'grok-imagine-video') return validateGrok(normalized);
  if (normalized.model === 'ofox') return validateOfox(normalized);
  if (normalized.model === 'agnes-video') return validateAgnes(normalized);
  if (normalized.model === 'imagineart') return validateImagineArt(normalized);
  if (normalized.model === 'gemini-omni') return validateGeminiOmni(normalized);
  return validateSeedance(normalized);
}

/** Shared pure mapping: validation and submission must send identical settings. */
export function falVideoCatalogInput(input: ValidVideoRequest) {
  return {
    falModel: input.falModel!, prompt: input.prompt,
    duration: input.durationSpecified ? input.durationSeconds : undefined,
    aspectRatio: input.ratioSpecified ? input.ratio : undefined, resolution: input.resolution,
    imageUrls: input.refImagePaths, videoUrls: input.refVideoPaths, audioUrls: input.refAudioPaths,
    firstFrame: input.firstFramePath, lastFrame: input.lastFramePath, generateAudio: input.generateAudio,
  };
}

/** Restore omitted model defaults when revalidating a persisted Fal job. */
export function validateSavedVideoRequest(saved: VideoRequest & { durationSpecified?: boolean; ratioSpecified?: boolean }): ValidVideoRequest {
  return validateVideoRequest(saved.model === 'fal' ? {
    ...saved,
    durationSeconds: saved.durationSpecified === false ? undefined : saved.durationSeconds,
    ratio: saved.ratioSpecified === false ? undefined : saved.ratio,
  } : saved);
}
