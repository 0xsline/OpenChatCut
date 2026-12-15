/**
 * Generative video-edit (Fal video-to-video) validation.
 *
 * Split out of video-validation.ts to keep both modules under the repository's
 * 500-line source ceiling. Types are imported type-only to avoid a runtime cycle.
 */
import {
  FAL_VIDEO_EDIT_MODELS,
  getFalVideoEditModel,
} from '../../shared/fal-video-edit-models.ts';
import { getFalModel } from '../../shared/fal-models.ts';
import { buildFalVideoEditRequest } from './fal-catalog-input.ts';
import type {
  ValidVideoRequest,
  VideoEditSourceInfo,
  VideoRequest,
} from './video-validation.ts';

/**
 * Resolve the source asset/clip and source-clock range from the edit source
 * reference. Falls back to the raw request fields for direct callers that do not
 * send a materialized timeline slice.
 */
export function videoEditSourceInfo(input: Pick<VideoRequest, 'generationReferences' | 'sourceAssetId' | 'sourceClipId' | 'sourceStartSeconds' | 'sourceEndSeconds' | 'sourceDurationSeconds'>): VideoEditSourceInfo | undefined {
  const references = Array.isArray(input.generationReferences) ? input.generationReferences : [];
  const slice = references.find((value) => {
    if (!value || typeof value !== 'object') return false;
    const reference = value as Record<string, unknown>;
    return reference.kind === 'timeline-slice' && reference.role === 'reference-video';
  }) as Record<string, unknown> | undefined;
  if (slice) {
    const fps = Number(slice.fps);
    const srcInFrame = Number(slice.srcInFrame);
    const srcOutFrame = Number(slice.srcOutFrame);
    if (Number.isFinite(fps) && fps > 0 && Number.isFinite(srcInFrame) && Number.isFinite(srcOutFrame)) {
      return {
        ...(typeof slice.assetId === 'string' && slice.assetId ? { assetId: slice.assetId } : {}),
        ...(typeof slice.itemId === 'string' && slice.itemId ? { clipId: slice.itemId } : {}),
        startSeconds: srcInFrame / fps,
        endSeconds: srcOutFrame / fps,
      };
    }
  }
  const hasRange = input.sourceStartSeconds !== undefined
    || input.sourceEndSeconds !== undefined
    || input.sourceDurationSeconds !== undefined;
  if (!input.sourceAssetId && !input.sourceClipId && !hasRange) return undefined;
  const startSeconds = input.sourceStartSeconds ?? 0;
  if (!hasRange) {
    return {
      ...(input.sourceAssetId ? { assetId: input.sourceAssetId } : {}),
      ...(input.sourceClipId ? { clipId: input.sourceClipId } : {}),
    };
  }
  return {
    ...(input.sourceAssetId ? { assetId: input.sourceAssetId } : {}),
    ...(input.sourceClipId ? { clipId: input.sourceClipId } : {}),
    startSeconds,
    ...(input.sourceEndSeconds !== undefined
      ? { endSeconds: input.sourceEndSeconds }
      : input.sourceDurationSeconds !== undefined
        ? { endSeconds: startSeconds + input.sourceDurationSeconds }
        : {}),
  };
}

function validateSourceClockNumber(name: string, value: number | undefined): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
    throw new Error(`${name} must be a non-negative finite number of seconds`);
  }
}

export function validateFalVideoEdit(input: ValidVideoRequest): ValidVideoRequest {
  const falModel = input.falModel?.trim();
  const model = getFalVideoEditModel(falModel);
  if (!model) {
    const generationModel = getFalModel(falModel ?? '');
    if (generationModel) {
      throw new Error(`${generationModel.label} does not support generative video edit; choose an edit model: ${FAL_VIDEO_EDIT_MODELS.map((candidate) => candidate.id).join(', ')}`);
    }
    throw new Error(`Choose a Fal video edit model for mode=edit: ${FAL_VIDEO_EDIT_MODELS.map((candidate) => candidate.id).join(', ')}`);
  }
  if (!input.prompt || (model.maxPromptLength !== undefined && input.prompt.length > model.maxPromptLength)) {
    throw new Error(model.maxPromptLength !== undefined
      ? `${model.label} prompt is required and must be at most ${model.maxPromptLength} characters`
      : `${model.label} prompt is required`);
  }
  for (const key of [
    'refVideoMode', 'promptOptimizer', 'fastPretreatment', 'generateAudio', 'seed',
    'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority',
    'multiPrompts', 'shotType',
  ] as const) {
    if (input[key] !== undefined) throw new Error(`${key} is not supported by the Fal video edit integration`);
  }
  if (input.durationSpecified) {
    throw new Error('Fal video edit derives output duration from the source range; use sourceStartSeconds/sourceEndSeconds/sourceDurationSeconds instead of durationSeconds');
  }
  if (input.ratioSpecified) throw new Error('Fal video edit preserves the source framing; ratio is not supported');
  if (input.resolution !== undefined) throw new Error('Fal video edit uses the source framing; resolution is not a submit_video edit option');
  if (input.firstFramePath || input.lastFramePath) {
    throw new Error('Fal video edit does not accept firstFrame/lastFrame; provide sourceAssetId or sourceClipId');
  }
  if (input.refVideoPaths.length !== 1) {
    throw new Error('Fal video edit requires exactly one source video via sourceAssetId or sourceClipId');
  }
  if (input.refAudioPaths.length) throw new Error('Fal video edit does not accept refAudios');
  if (input.refImagePaths.length && !model.supportsReferenceImages) {
    throw new Error(`${model.label} does not support reference images`);
  }
  if (input.refImagePaths.length > model.maxReferenceImages) {
    throw new Error(`${model.label} supports at most ${model.maxReferenceImages} reference image${model.maxReferenceImages === 1 ? '' : 's'}`);
  }
  if (input.keepAudio !== undefined && typeof input.keepAudio !== 'boolean') {
    throw new Error('keepAudio must be a boolean');
  }
  validateSourceClockNumber('sourceStartSeconds', input.sourceStartSeconds);
  validateSourceClockNumber('sourceEndSeconds', input.sourceEndSeconds);
  validateSourceClockNumber('sourceDurationSeconds', input.sourceDurationSeconds);
  if (input.sourceEndSeconds !== undefined && input.sourceDurationSeconds !== undefined) {
    throw new Error('Use either sourceEndSeconds or sourceDurationSeconds, not both');
  }
  if (input.sourceEndSeconds !== undefined
    && input.sourceEndSeconds <= (input.sourceStartSeconds ?? 0)) {
    throw new Error('sourceEndSeconds must be greater than sourceStartSeconds');
  }
  if (input.sourceDurationSeconds !== undefined && input.sourceDurationSeconds <= 0) {
    throw new Error('sourceDurationSeconds must be greater than 0');
  }

  const editSource = videoEditSourceInfo(input);
  if (editSource?.startSeconds !== undefined && editSource.endSeconds !== undefined) {
    const duration = editSource.endSeconds - editSource.startSeconds;
    if (duration <= 0) throw new Error('Fal video edit source range is empty');
    if (duration > model.maxSourceSeconds + 0.05) {
      throw new Error(`${model.label} accepts a source segment up to ${model.maxSourceSeconds}s; got ${duration.toFixed(2)}s. Trim the source range before submitting.`);
    }
    if (duration + 1e-6 < model.minSourceSeconds) {
      throw new Error(`${model.label} requires a source segment of at least ${model.minSourceSeconds}s; got ${duration.toFixed(2)}s.`);
    }
  }

  const normalized = { ...input, falModel: model.id };
  const request = buildFalVideoEditRequest(falVideoEditCatalogInput(normalized));
  if (request.endpoint !== model.endpoint) throw new Error(`Fal video edit adapter endpoint mismatch for ${model.id}`);
  return { ...normalized, ...(editSource ? { editSource } : {}) };
}

/** Shared pure mapping: edit validation and submission must send identical settings. */
export function falVideoEditCatalogInput(input: ValidVideoRequest) {
  return {
    falModel: input.falModel!,
    prompt: input.prompt,
    videoUrl: input.refVideoPaths[0]!,
    imageUrls: input.refImagePaths,
    keepAudio: input.keepAudio,
  };
}
