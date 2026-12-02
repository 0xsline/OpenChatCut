import type { MediaAsset, TimelineState } from '../editor/types';
import { dreamApiModel } from '../../shared/dreamapi-models';

export interface SubmitImageArgs {
  model?: 'gpt-image-2' | 'nano-banana' | 'image-01' | 'wavespeed' | 'byteplus' | 'grok-imagine' | 'agnes-image' | 'fal' | 'dreamapi';
  /** Explicit curated Fal model ID; omitted uses the saved Fal default. */
  falModel?: string;
  /** DreamAPI catalog id. The label in Settings is prefixed with DreamAPI. */
  dreamapiModel?: string;
  dreamapi?: Record<string, unknown>;
  prompt: string;
  name: string;
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '3:2' | '2:3' | '4:5' | '5:4' | '21:9' | 'auto' | '4:1' | '1:4' | '8:1' | '1:8';
  imageSize?: '512px' | '0.5K' | '1K' | '2K' | '4K';
  /** GPT Image 2 or MiniMax image-01 custom dimensions. Must be provided together. */
  width?: number;
  height?: number;
  quality?: 'low' | 'medium' | 'high' | 'auto';
  referenceAssetIds?: string[];
  /** GPT Image edit mask; transparent pixels are replaced. */
  maskAssetId?: string;
  count?: number;
  /** GPT Image only. */
  background?: 'transparent' | 'opaque' | 'auto';
  /** GPT Image only. */
  moderation?: 'low' | 'auto';
  /** GPT Image edits only. */
  inputFidelity?: 'low' | 'high';
  /** GPT Image output encoding. */
  outputFormat?: 'png' | 'jpeg' | 'webp';
  /** GPT Image JPEG/WebP compression, 0–100. */
  outputCompression?: number;
  /** MiniMax image-01 only. */
  seed?: number;
  /** MiniMax image-01 only: prompt_optimizer (official default false). */
  promptOptimizer?: boolean;
}

interface ImageResponse {
  paths?: string[];
  width?: number;
  height?: number;
  error?: string;
}

const newId = () => crypto.randomUUID?.() ?? `generated_${Date.now()}_${Math.random().toString(36).slice(2)}`;

export async function submitImage(args: SubmitImageArgs, state: TimelineState): Promise<MediaAsset[]> {
  const prompt = args.prompt.trim();
  const name = args.name.trim();
  const dreamModel = args.model === 'dreamapi' ? dreamApiModel(args.dreamapiModel) : undefined;
  const promptRequired = !dreamModel || dreamModel.fields.some((field) => (field.key === 'prompt' || field.key === 'text') && field.required);
  if (promptRequired && !prompt) throw new Error('prompt is required');
  if (!name) throw new Error('name is required');
  const referencePaths = (args.referenceAssetIds ?? []).map((id) => {
    const asset = (state.assets ?? []).find((candidate) => candidate.id === id);
    if (!asset) throw new Error(`reference asset not found: ${id}`);
    if (asset.kind !== 'image') throw new Error(`reference asset is not an image: ${id}`);
    return asset.src;
  });
  const maskPath = args.maskAssetId
    ? (() => {
      const asset = (state.assets ?? []).find((candidate) => candidate.id === args.maskAssetId);
      if (!asset) throw new Error(`mask asset not found: ${args.maskAssetId}`);
      if (asset.kind !== 'image') throw new Error(`mask asset is not an image: ${args.maskAssetId}`);
      return asset.src;
    })()
    : undefined;

  const response = await fetch('/generate/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...args, prompt, name, referencePaths, maskPath }),
  });
  const result = await response.json().catch(() => ({})) as ImageResponse;
  if (!response.ok) throw new Error(result.error ?? `image generation failed (${response.status})`);
  if (!result.paths?.length) throw new Error('image generation returned no assets');
  // a still defaults to 3s (CapCut-style photo default) — 5s felt too long on
  // a fresh timeline; trim/extend per clip as needed.
  const durationInFrames = Math.round(state.fps * 3);
  return result.paths.map((src, index) => ({
    id: newId(),
    name: result.paths!.length === 1 ? name : `${name} ${index + 1}`,
    kind: 'image',
    src,
    durationInFrames,
    width: result.width,
    height: result.height,
  }));
}
