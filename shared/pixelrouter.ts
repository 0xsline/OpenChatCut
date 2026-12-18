// A shared key enables only the media types for which the user set a spending limit.
export const PIXEL_ROUTER_LIMIT = {
  image: 'PIXEL_ROUTER_IMAGE_MAX_USD',
  video: 'PIXEL_ROUTER_VIDEO_MAX_USD',
} as const;

export function validPixelRouterLimit(value: string): boolean {
  return /^\d*\.?\d+$/.test(value) && Number.isFinite(Number(value)) && Number(value) > 0;
}

export function pixelRouterModel(model: unknown): string {
  if (model == null || model === 'auto') return 'auto';
  if (typeof model !== 'string' || !/^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/i.test(model)) {
    throw new Error('Pixel Router model must be auto or a publisher/model ID');
  }
  return model;
}

// Reject unsupported controls before the tool drops fields and before the server
// quotes anything. In particular, never upload local assets for a text prompt.
export function checkPixelRouterInput(type: 'image' | 'video', input: object) {
  const allowed = type === 'image' ? ['imageSize', 'aspectRatio'] : ['durationSeconds', 'resolution', 'ratio'];
  const common = ['model', 'pixelRouterModel', 'name', 'prompt', 'operationId', 'addToTimeline'];
  for (const [key, value] of Object.entries(input)) {
    if (value == null || common.includes(key) || allowed.includes(key)) continue;
    if (Array.isArray(value) && !value.length) continue;
    if (type === 'image' && key === 'count' && value === 1) continue;
    // Server job snapshots and the agent's durable submission metadata.
    if (type === 'video' && ['durationSpecified', 'ratioSpecified', 'kind', '__operationId', '__rerunOf', '__rerunGeneration'].includes(key)) continue;
    throw new Error(`Pixel Router supports one text-to-${type} result only. Remove ${key}.`);
  }
}
