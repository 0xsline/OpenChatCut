import type { MediaAsset, TimelineState } from '../editor/types';

export interface SubmitImageArgs {
  model?: 'gpt-image-2' | 'nano-banana' | 'image-01' | 'wavespeed' | 'byteplus' | 'grok-imagine' | 'fal' | 'bao-wan2gp';
  wanGpModelType?: string;
  wanGpSettings?: Record<string, unknown>;
  /** Explicit curated Fal model ID; omitted uses the saved Fal default. */
  falModel?: string;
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
  path?: string;
  width?: number;
  height?: number;
  error?: string;
}

const newId = () => crypto.randomUUID?.() ?? `generated_${Date.now()}_${Math.random().toString(36).slice(2)}`;

export async function submitImage(args: SubmitImageArgs, state: TimelineState): Promise<MediaAsset[]> {
  const prompt = args.prompt.trim();
  const name = args.name.trim();
  if (!prompt) throw new Error('prompt is required');
  if (!name) throw new Error('name is required');
  if (args.model === 'bao-wan2gp') {
    if (args.referenceAssetIds?.length || args.maskAssetId) throw new Error('Bao Wan2GP image generation currently accepts text prompts only.');
    const apiKey = (localStorage.getItem('cc.local-secret.BAO_WANGP_MEDIA_API_KEY') ?? '').trim();
    if (!apiKey) throw new Error('Hãy tạo key trong Bao Studio → API của tôi → WanGP, rồi dán vào OpenChatCut → Cài đặt → Ảnh → Bao Wan2GP.');
    const response = await fetch('/generate/bao-wan2gp/image', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, modelType: args.wanGpModelType, settings: args.wanGpSettings, prompt, name }),
    });
    const result = await response.json().catch(() => ({})) as ImageResponse & { estimateUsd?: number; modelType?: string };
    if (!response.ok) throw new Error(result.error ?? `WanGP image generation failed (${response.status})`);
    if (!result.path) throw new Error('WanGP image generation returned no asset');
    return [{ id: newId(), name, kind: 'image', src: result.path,
      durationInFrames: Math.round(state.fps * 3), width: result.width, height: result.height,
      props: { generationProvider: 'bao-wan2gp', modelType: result.modelType, estimateUsd: result.estimateUsd } } as MediaAsset];
  }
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
