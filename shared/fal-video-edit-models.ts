/**
 * Curated Fal video-to-video edit models for `submit_video` edit mode.
 *
 * Every endpoint and constraint below is copied from the model's official Fal
 * queue OpenAPI schema (linked by `docsUrl` with the `/api` suffix), not inferred
 * from UI labels. Update this table only with a reviewed schema change.
 *
 * Removed upstream models (Luma Ray 2 Modify and Decart Lucy Edit Pro were
 * retired on 2026-11-05) are intentionally absent.
 */
export interface FalVideoEditModelDefinition {
  id: string;
  label: string;
  description: string;
  docsUrl: string;
  endpoint: string;
  /** Source clip duration accepted by the provider. */
  minSourceSeconds: number;
  maxSourceSeconds: number;
  minSourcePixels?: number;
  maxSourcePixels?: number;
  /** Output resolutions exposed by the model schema, when it exposes a choice. */
  outputResolutions?: readonly string[];
  /** Output aspect ratios exposed by the model schema, when it exposes a choice. */
  aspectRatios?: readonly string[];
  supportsReferenceImages: boolean;
  maxReferenceImages: number;
  supportsKeepAudio: boolean;
  maxPromptLength?: number;
  maxSourceBytes: number;
}

export const FAL_VIDEO_EDIT_MODELS = [
  {
    id: 'kling-o3-edit-standard',
    label: 'Kling O3 Edit Standard',
    description: 'Kling O3 instruction/element video edit; source 720–3840px, 3–15s, up to 4 reference images.',
    docsUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/standard/video-to-video/edit/api',
    endpoint: 'fal-ai/kling-video/o3/standard/video-to-video/edit',
    minSourceSeconds: 3,
    maxSourceSeconds: 15.05,
    minSourcePixels: 720,
    maxSourcePixels: 3840,
    supportsReferenceImages: true,
    maxReferenceImages: 4,
    supportsKeepAudio: true,
    maxPromptLength: 2500,
    maxSourceBytes: 200 * 1024 * 1024,
  },
  {
    id: 'kling-o3-edit-pro',
    label: 'Kling O3 Edit Pro',
    description: 'Kling O3 pro video edit; source 720–3840px, 3–15s, up to 4 reference images.',
    docsUrl: 'https://fal.ai/models/fal-ai/kling-video/o3/pro/video-to-video/edit/api',
    endpoint: 'fal-ai/kling-video/o3/pro/video-to-video/edit',
    minSourceSeconds: 3,
    maxSourceSeconds: 15.05,
    minSourcePixels: 720,
    maxSourcePixels: 3840,
    supportsReferenceImages: true,
    maxReferenceImages: 4,
    supportsKeepAudio: true,
    maxPromptLength: 2500,
    maxSourceBytes: 200 * 1024 * 1024,
  },
  {
    id: 'wan-2.7-edit',
    label: 'Wan 2.7 Edit',
    description: 'Alibaba Wan 2.7 instruction/reference-image video edit; 2–10s, 720p or 1080p output, one reference image.',
    docsUrl: 'https://fal.ai/models/fal-ai/wan/v2.7/edit-video/api',
    endpoint: 'fal-ai/wan/v2.7/edit-video',
    minSourceSeconds: 2,
    maxSourceSeconds: 10,
    outputResolutions: ['720p', '1080p'],
    aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    supportsReferenceImages: true,
    maxReferenceImages: 1,
    supportsKeepAudio: true,
    maxSourceBytes: 100 * 1024 * 1024,
  },
] as const satisfies readonly FalVideoEditModelDefinition[];

export type FalVideoEditModelId = typeof FAL_VIDEO_EDIT_MODELS[number]['id'];

export function getFalVideoEditModel(id: string | undefined): FalVideoEditModelDefinition | undefined {
  return FAL_VIDEO_EDIT_MODELS.find((model) => model.id === id);
}

export function isFalVideoEditModelId(id: string): id is FalVideoEditModelId {
  return FAL_VIDEO_EDIT_MODELS.some((model) => model.id === id);
}

export function falVideoEditModelSummary(model: FalVideoEditModelDefinition): string {
  const details = [
    `${model.minSourceSeconds}–${model.maxSourceSeconds}s source`,
    `up to ${model.maxReferenceImages} reference image${model.maxReferenceImages === 1 ? '' : 's'}`,
    model.supportsKeepAudio ? 'keep-audio toggle' : 'no keep-audio toggle',
  ];
  if (model.minSourcePixels || model.maxSourcePixels) {
    details.push(`source ${model.minSourcePixels ?? '?'}–${model.maxSourcePixels ?? '?'}px`);
  }
  if (model.outputResolutions?.length) details.push(`output ${model.outputResolutions.join('/')}`);
  if (model.maxPromptLength) details.push(`prompt ≤${model.maxPromptLength}`);
  return `${model.label} — ${details.join(', ')}`;
}
