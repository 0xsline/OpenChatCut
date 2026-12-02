import { generateFalCatalogImage } from './fal-client.ts';
import { buildDreamApiCall } from '../../shared/dreamapi-models.ts';
import { dreamApiImageInput, generateDreamApi } from './dreamapi-provider.ts';
import { getKey } from '../keystore.ts';
import { buildFalCatalogImageRequest, type FalCatalogInput } from './fal-catalog-input.ts';
import { proxyDispatcher } from '../outbound-proxy.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Plugin } from 'vite';
import { generateImage } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';

import { uploadDir } from '../media-dir.ts';
import { fetchGeneratedResult } from './result-download.ts';
import {
  callAgnesImageProvider,
  callByteplusImageProvider,
  callGeminiProvider,
  callGrokImageProvider,
  callMinimaxProvider,
  callWaveSpeedProvider,
  imageMimeType,
  imageProviderError,
  localImageAssetPath,
  type ProviderImage,
} from './image-provider-clients.ts';
// Proxy-aware fetch: attaches the configured outbound proxy (keystore
// PROXY_URL or HTTPS_PROXY/HTTP_PROXY env) via undici dispatcher.
type FetchInit = Parameters<typeof fetch>[1] & { dispatcher?: unknown };
const fetchWithProxy = (url: RequestInfo | URL, init?: FetchInit): Promise<Response> =>
  fetch(url, { ...init, dispatcher: proxyDispatcher() } as RequestInit);

const ASPECTS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9']);
const SIZES = new Set(['512px', '1K', '2K', '4K']);
const QUALITIES = new Set(['low', 'medium', 'high', 'auto']);
const OUTPUT_FORMATS = new Set(['png', 'jpeg', 'webp']);
const BACKGROUNDS = new Set(['transparent', 'opaque', 'auto']);
const MODERATIONS = new Set(['low', 'auto']);
const INPUT_FIDELITIES = new Set(['low', 'high']);

interface ImagePluginOptions {
  baseUrl: string;
  apiKey: string;
  geminiBaseUrl: string;
  geminiApiKey: string;
  geminiModel: string;
  minimaxBaseUrl: string;
  minimaxApiKey: string;
  minimaxModel: string;
  waveSpeedBaseUrl: string;
  waveSpeedApiKey: string;
  waveSpeedModel: string;
  byteplusBaseUrl: string;
  byteplusApiKey: string;
  byteplusModel: string;
  xaiBaseUrl: string;
  xaiApiKey: string;
  xaiImageModel: string;
  agnesBaseUrl: string;
  agnesApiKey: string;
  agnesImageModel: string;
}

interface ImageRequest {
  model?: string;
  falModel?: string;
  dreamapiModel?: string;
  dreamapi?: Record<string, unknown>;
  prompt?: string;
  aspectRatio?: string;
  imageSize?: string;
  width?: number;
  height?: number;
  quality?: string;
  count?: number;
  referencePaths?: string[];
  maskPath?: string;
  background?: string;
  moderation?: string;
  inputFidelity?: string;
  outputFormat?: string;
  outputCompression?: number;
  seed?: number;
  /** MiniMax image-01 only: prompt_optimizer (official default false). */
  promptOptimizer?: boolean;
}

export interface ValidImageRequest {
  model: 'gpt-image-2' | 'nano-banana' | 'image-01' | 'wavespeed' | 'byteplus' | 'grok-imagine' | 'agnes-image' | 'fal' | 'dreamapi';
  falModel?: string;
  falInput?: FalCatalogInput;
  dreamapiModel?: string;
  dreamapi?: Record<string, unknown>;
  dreamapiCall?: ReturnType<typeof buildDreamApiCall>;
  prompt: string;
  aspectRatio?: string;
  imageSize: string;
  width?: number;
  height?: number;
  quality: string;
  count: number;
  referencePaths: string[];
  maskPath?: string;
  background?: 'transparent' | 'opaque' | 'auto';
  moderation?: 'low' | 'auto';
  inputFidelity?: 'low' | 'high';
  outputFormat: 'png' | 'jpeg' | 'webp';
  outputCompression?: number;
  seed?: number;
  promptOptimizer?: boolean;
}

function customDimensions(input: ImageRequest, model: ValidImageRequest['model']) {
  const width = input.width;
  const height = input.height;
  if ((width == null) !== (height == null)) throw new Error('width and height must be provided together');
  if (width == null || height == null) return {};
  if (input.aspectRatio != null) throw new Error('custom width/height cannot be combined with aspectRatio');
  if (model === 'nano-banana') throw new Error('custom width/height are not supported by nano-banana');
  if (model === 'grok-imagine') throw new Error('custom width/height are not supported by grok-imagine');
  if (model === 'agnes-image') throw new Error('custom width/height are not supported by agnes-image; use imageSize and aspectRatio');
  if (!Number.isInteger(width) || !Number.isInteger(height)) throw new Error('width and height must be integers');
  const [minimum, maximum, divisor] = model === 'image-01' ? [512, 2048, 8] : [512, 3840, 16];
  if (width < minimum || width > maximum || height < minimum || height > maximum) {
    throw new Error(`${model} width and height must be between ${minimum} and ${maximum}`);
  }
  if (width % divisor || height % divisor) throw new Error(`${model} width and height must be divisible by ${divisor}`);
  const aspect = width / height;
  if (model === 'gpt-image-2' && (aspect < 1 / 3 || aspect > 3)) throw new Error('gpt-image-2 custom aspect ratio must be between 1:3 and 3:1');
  return { width, height };
}

function validateGptOptions(input: ImageRequest, hasReferences: boolean) {
  if (input.background != null && !BACKGROUNDS.has(input.background)) throw new Error('background must be transparent, opaque, or auto');
  if (input.moderation != null && !MODERATIONS.has(input.moderation)) throw new Error('moderation must be low or auto');
  if (input.inputFidelity != null && !INPUT_FIDELITIES.has(input.inputFidelity)) throw new Error('inputFidelity must be low or high');
  if (input.inputFidelity != null && !hasReferences) throw new Error('inputFidelity requires reference images');
  if (input.maskPath != null && !hasReferences) throw new Error('maskPath requires reference images');
  if (input.outputFormat != null && !OUTPUT_FORMATS.has(input.outputFormat)) throw new Error('outputFormat must be png, jpeg, or webp');
  if (input.outputCompression != null && (!Number.isInteger(input.outputCompression) || input.outputCompression < 0 || input.outputCompression > 100)) {
    throw new Error('outputCompression must be an integer between 0 and 100');
  }
  if (input.outputCompression != null && (input.outputFormat ?? 'png') === 'png') {
    throw new Error('outputCompression requires outputFormat jpeg or webp');
  }
}

function rejectForeignImageOptions(input: ImageRequest, model: ValidImageRequest['model']) {
  if (model !== 'gpt-image-2') {
    const gptOnly = [input.maskPath, input.background, input.moderation, input.inputFidelity, input.outputFormat, input.outputCompression, input.quality];
    if (gptOnly.some((value) => value != null)) throw new Error(`GPT Image options are not supported by ${model}`);
  }
  if (model !== 'image-01' && input.promptOptimizer != null) {
    throw new Error('promptOptimizer is supported by image-01 (MiniMax) only');
  }
  if (model !== 'image-01' && input.seed != null) throw new Error('seed is supported by image-01 (MiniMax) only');
}

/** Pure request validation — exported for unit checks. */
export function validateImageRequest(input: ImageRequest): ValidImageRequest {
  const model = String(input.model ?? 'gpt-image-2');
  if (model === 'fal') {
    if (!input.falModel?.trim()) throw new Error('Choose a Fal image model in Settings or specify falModel');
    for (const key of ['width', 'height', 'quality', 'maskPath', 'background', 'moderation', 'inputFidelity', 'outputFormat', 'outputCompression', 'seed', 'promptOptimizer'] as const) {
      if (input[key] !== undefined) throw new Error(`${key} is not supported by the Fal image integration`);
    }
    const falInput: FalCatalogInput = {
      falModel: input.falModel, prompt: String(input.prompt ?? '').trim(), count: input.count ?? 1,
      aspectRatio: input.aspectRatio, resolution: input.imageSize === '512px' ? '0.5K' : input.imageSize,
      imageUrls: input.referencePaths ?? [],
    };
    buildFalCatalogImageRequest(falInput);
    return { model, falModel: input.falModel, falInput, prompt: falInput.prompt, count: input.count ?? 1,
      referencePaths: input.referencePaths ?? [], aspectRatio: input.aspectRatio ?? '16:9',
      imageSize: input.imageSize ?? '1K', quality: 'high', outputFormat: 'png' };
  }
  if (model === 'dreamapi') return { model, ...dreamApiImageInput(input) };

  if (model !== 'gpt-image-2' && model !== 'nano-banana' && model !== 'image-01' && model !== 'wavespeed' && model !== 'byteplus' && model !== 'grok-imagine' && model !== 'agnes-image') {
    throw new Error(`unsupported model ${model}`);
  }
  const prompt = String(input.prompt ?? '').trim();
  if (!prompt) throw new Error('prompt is required');
  const dimensions = customDimensions(input, model);
  const aspectRatio = dimensions.width ? undefined : String(input.aspectRatio ?? '16:9');
  const imageSize = String(input.imageSize ?? '1K');
  const quality = String(input.quality ?? 'high');
  const count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 10) throw new Error('count must be an integer between 1 and 10');
  if (aspectRatio && !ASPECTS.has(aspectRatio)) throw new Error(`unsupported aspect ratio ${aspectRatio}`);
  if (model === 'agnes-image') {
    if (!['1K', '2K', '3K', '4K'].includes(imageSize)) throw new Error('agnes-image imageSize must be 1K, 2K, 3K, or 4K');
  } else if (!SIZES.has(imageSize)) throw new Error(`unsupported image size ${imageSize}`);
  if (!QUALITIES.has(quality)) throw new Error(`unsupported quality ${quality}`);
  const referencePaths = input.referencePaths ?? [];
  const referenceLimit = model === 'nano-banana' ? 14 : model === 'gpt-image-2' ? 16 : model === 'image-01' ? 1 : model === 'agnes-image' ? 8 : 0;
  // wavespeed and byteplus (Seedream) are text-to-image only in this integration; no reference-image support yet.
  if (referencePaths.length > referenceLimit) {
    throw new Error(`too many reference images for ${model}`);
  }
  rejectForeignImageOptions(input, model);
  if (model === 'image-01') {
    if (prompt.length > 1500) throw new Error('image-01 prompt must be at most 1500 characters');
    if (count > 9) throw new Error('image-01 supports at most 9 images per call');
    if (aspectRatio === '4:5' || aspectRatio === '5:4') throw new Error(`image-01 does not support aspect ratio ${aspectRatio}`);
    if (input.promptOptimizer !== undefined && typeof input.promptOptimizer !== 'boolean') {
      throw new Error('promptOptimizer must be a boolean');
    }
    if (input.seed != null && !Number.isSafeInteger(input.seed)) throw new Error('seed must be a safe integer');
  } else if (model === 'gpt-image-2') {
    if (prompt.length > 32_000) throw new Error('gpt-image-2 prompt must be at most 32000 characters');
    if (imageSize === '512px') throw new Error('gpt-image-2 imageSize must be 1K, 2K, or 4K');
    validateGptOptions(input, referencePaths.length > 0);
  } else if (model === 'grok-imagine') {
    if (count > 4) throw new Error('grok-imagine supports at most 4 images per call');
    if (imageSize === '512px' || imageSize === '4K') throw new Error('grok-imagine imageSize must be 1K or 2K');
    if (aspectRatio && !['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'].includes(aspectRatio)) {
      throw new Error(`grok-imagine does not support aspect ratio ${aspectRatio}`);
    }
    if (prompt.length > 8000) throw new Error('grok-imagine prompt must be at most 8000 characters');
  } else if (model === 'agnes-image') {
    if (count > 4) throw new Error('agnes-image supports at most 4 images per call');
    if (aspectRatio && !['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9'].includes(aspectRatio)) {
      throw new Error(`agnes-image does not support aspect ratio ${aspectRatio}`);
    }
  }
  return {
    model,
    prompt,
    aspectRatio,
    imageSize,
    ...dimensions,
    quality,
    count,
    referencePaths,
    maskPath: input.maskPath,
    background: input.background as ValidImageRequest['background'],
    moderation: input.moderation as ValidImageRequest['moderation'],
    inputFidelity: input.inputFidelity as ValidImageRequest['inputFidelity'],
    outputFormat: (input.outputFormat ?? 'png') as ValidImageRequest['outputFormat'],
    outputCompression: input.outputCompression,
    seed: input.seed,
    promptOptimizer: input.promptOptimizer,
  };
}

async function readJson(req: IncomingMessage): Promise<ImageRequest> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1_000_000) throw new Error('request body too large');
    chunks.push(buf);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as ImageRequest;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

const AGNES_IMAGE_PIXELS: Record<string, Record<string, [number, number]>> = {
  '1K': { '1:1': [1024, 1024], '3:4': [864, 1152], '4:3': [1152, 864], '16:9': [1312, 736], '9:16': [736, 1312], '2:3': [832, 1248], '3:2': [1248, 832], '21:9': [1568, 672] },
  '2K': { '1:1': [2048, 2048], '3:4': [1728, 2304], '4:3': [2304, 1728], '16:9': [2624, 1472], '9:16': [1472, 2624], '2:3': [1664, 2496], '3:2': [2496, 1664], '21:9': [3136, 1344] },
  '3K': { '1:1': [3072, 3072], '3:4': [2592, 3456], '4:3': [3456, 2592], '16:9': [3936, 2208], '9:16': [2208, 3936], '2:3': [2496, 3744], '3:2': [3744, 2496], '21:9': [4704, 2016] },
  '4K': { '1:1': [4096, 4096], '3:4': [3456, 4608], '4:3': [4608, 3456], '16:9': [5248, 2944], '9:16': [2944, 5248], '2:3': [3328, 4992], '3:2': [4992, 3328], '21:9': [6272, 2688] },
};

/** Official Agnes Image tier output size. Used as the saved asset dimensions. */
export function agnesImagePixels(imageSize: string, aspectRatio = '1:1'): [number, number] {
  return AGNES_IMAGE_PIXELS[imageSize]?.[aspectRatio] ?? AGNES_IMAGE_PIXELS['1K']['1:1'];
}

function dimensions(aspectRatio: string, imageSize: string): [number, number] {
  const [rw, rh] = aspectRatio.split(':').map(Number);
  const longEdge = imageSize === '4K' ? 3840 : imageSize === '2K' ? 2048 : imageSize === '512px' ? 512 : 1536;
  const landscape = rw >= rh;
  const width = landscape ? longEdge : Math.round(longEdge * rw / rh / 16) * 16;
  const height = landscape ? Math.round(longEdge * rh / rw / 16) * 16 : longEdge;
  return [width, height];
}

interface GptImageInput {
  model: string;
  prompt: string;
  quality: string;
  count: number;
  size: string;
  referencePaths: string[];
  maskPath?: string;
  background?: string;
  moderation?: string;
  inputFidelity?: string;
  outputFormat: string;
  outputCompression?: number;
}

function appendGptOptions(target: FormData | Record<string, unknown>, body: GptImageInput) {
  const set = (key: string, value: unknown) => {
    if (value == null) return;
    if (target instanceof FormData) target.set(key, String(value));
    else target[key] = value;
  };
  set('background', body.background);
  set('moderation', body.moderation);
  set('input_fidelity', body.inputFidelity);
  set('output_format', body.outputFormat);
  set('output_compression', body.outputCompression);
}

async function appendImageFile(form: FormData, field: string, path: string, filename: string) {
  const file = localImageAssetPath(path);
  const bytes = await readFile(file);
  const ext = extname(file).slice(1).toLowerCase() || 'png';
  form.append(field, new Blob([bytes], { type: imageMimeType(file) }), `${filename}.${ext}`);
}

/** OpenAI Images via the AI SDK for the plain text-to-image path — the SDK
 * owns body construction and error shapes; gpt options map onto the openai
 * provider metadata (quality/background/moderation/input_fidelity/
 * output_format/output_compression). The edits path (reference images +
 * mask) keeps the hand-rolled multipart call below. */
async function callOpenaiViaSdk(baseUrl: string, apiKey: string, body: GptImageInput): Promise<ProviderImage[]> {
  // The AI SDK appends the API path directly to baseURL (no implicit version
  // segment). The legacy hand-rolled call always added /v1, and the official
  // default baseURL carries it too — mirror that for custom endpoints.
  const base = /\/v\d+\/?$/i.test(baseUrl) ? baseUrl : `${baseUrl.replace(/\/+$/, '')}/v1`;
  const openai = createOpenAI({ apiKey, baseURL: base });
  const { images } = await generateImage({
    model: openai.image(body.model),
    prompt: body.prompt,
    n: body.count,
    size: body.size as `${number}x${number}`,
    maxRetries: 0,
    providerOptions: {
      openai: {
        quality: body.quality,
        ...(body.background ? { background: body.background } : {}),
        ...(body.moderation ? { moderation: body.moderation } : {}),
        ...(body.inputFidelity ? { inputFidelity: body.inputFidelity } : {}),
        ...(body.outputFormat ? { outputFormat: body.outputFormat } : {}),
        ...(body.outputCompression != null ? { outputCompression: body.outputCompression } : {}),
      },
    },
  });
  return images.map((image) => ({ b64_json: image.base64 }));
}

async function callProvider(baseUrl: string, apiKey: string, body: GptImageInput): Promise<ProviderImage[]> {
  if (!body.referencePaths.length) return callOpenaiViaSdk(baseUrl, apiKey, body);
  const endpoint = '/v1/images/edits';
  let requestBody: string | FormData;
  let headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };

  if (body.referencePaths.length) {
    const form = new FormData();
    form.set('model', body.model);
    form.set('prompt', body.prompt);
    form.set('quality', body.quality);
    form.set('size', body.size);
    form.set('n', String(body.count));
    appendGptOptions(form, body);
    for (const path of body.referencePaths) {
      await appendImageFile(form, 'image[]', path, 'reference');
    }
    if (body.maskPath) await appendImageFile(form, 'mask', body.maskPath, 'mask');
    requestBody = form;
  } else {
    headers = { ...headers, 'Content-Type': 'application/json' };
    const json: Record<string, unknown> = { model: body.model, prompt: body.prompt, quality: body.quality, size: body.size, n: body.count };
    appendGptOptions(json, body);
    requestBody = JSON.stringify(json);
  }

  const response = await fetchWithProxy(`${baseUrl.replace(/\/$/, '')}${endpoint}`, { method: 'POST', headers, body: requestBody });
  if (!response.ok) throw new Error(await imageProviderError(response));
  const result = await response.json() as { data?: ProviderImage[] };
  if (!result.data?.length) throw new Error('image provider returned no images');
  return result.data;
}

const SAVED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);

async function saveImage(image: ProviderImage, fallbackExt: string): Promise<string> {
  let bytes: Buffer;
  let ext = fallbackExt === 'jpeg' ? 'jpg' : fallbackExt;
  if (image.b64_json) {
    bytes = Buffer.from(image.b64_json, 'base64');
    if (bytes[0] === 0xff && bytes[1] === 0xd8) ext = 'jpg';
    else if (bytes[0] === 0x89 && bytes[1] === 0x50) ext = 'png';
    else if (bytes.slice(0, 4).toString('latin1') === 'RIFF') ext = 'webp';
  } else if (image.url) {
    const response = await fetchGeneratedResult(image.url, 'image');
    bytes = Buffer.from(await response.arrayBuffer());
    const urlExt = extname(new URL(image.url).pathname).slice(1).toLowerCase();
    if (SAVED_IMAGE_EXTS.has(urlExt)) ext = urlExt;
  } else throw new Error('image provider returned neither bytes nor URL');

  if (!bytes.length) throw new Error('image provider returned an empty image');
  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  const filename = `${randomUUID()}.${ext}`;
  await writeFile(join(dir, filename), bytes);
  return `/media/uploads/${filename}`;
}

export function imageGenerationPlugin(options: ImagePluginOptions): Plugin {
  return {
    name: 'openchatcut-image-generation',
    configureServer(server) {
      server.middlewares.use('/generate/image', async (req, res) => {
        if (req.method !== 'POST') { sendJson(res, 405, { error: 'method not allowed — use POST' }); return; }
        try {
          const raw = await readJson(req);
          if (raw.model === 'fal' && !raw.falModel) raw.falModel = getKey('FAL_IMAGE_MODEL').trim() || undefined;
          if (raw.model === 'dreamapi' && !raw.dreamapiModel) raw.dreamapiModel = getKey('DREAMAPI_IMAGE_MODEL').trim() || undefined;
          const input = validateImageRequest(raw);
          const {
            model, prompt, aspectRatio, imageSize, quality, count, referencePaths, maskPath,
            background, moderation, inputFidelity, outputFormat, outputCompression,
            seed, promptOptimizer,
          } = input;
          const [width, height] = input.width != null && input.height != null
            ? [input.width, input.height]
            : model === 'fal' || model === 'dreamapi' ? [0, 0]
              : model === 'agnes-image' ? agnesImagePixels(imageSize, aspectRatio ?? '1:1')
                : dimensions(aspectRatio!, imageSize);
          let images: ProviderImage[];
          if (model === 'fal') {
            images = await generateFalCatalogImage(input.falInput!);
          } else if (model === 'dreamapi') {
            const generated = await generateDreamApi(input.dreamapiModel, input.dreamapi ?? {}, {});
            if (!generated.urls.length) throw new Error('DreamAPI image generation returned no URL');
            images = generated.urls.map((url) => ({ url }));
          } else if (model === 'nano-banana') {
            if (!options.geminiApiKey) throw new Error('Nano Banana is not configured. Set GEMINI_API_KEY in .env.local.');
            if (!aspectRatio) throw new Error('Nano Banana requires aspectRatio');
            images = await callGeminiProvider(options.geminiBaseUrl, options.geminiApiKey, options.geminiModel, {
              prompt, count, aspectRatio, imageSize, referencePaths,
            });
          } else if (model === 'image-01') {
            if (!options.minimaxApiKey) throw new Error('MiniMax is not configured. Set MINIMAX_API_KEY in .env.local or 设置面板.');
            // aspect_ratio is passed straight through; imageSize/quality do not apply to MiniMax.
            // Actual MiniMax model id comes from settings (image-01 / image-01-live).
            images = await callMinimaxProvider(options.minimaxBaseUrl, options.minimaxApiKey, options.minimaxModel, {
              prompt, count, aspectRatio, width: input.width, height: input.height,
              seed, referencePaths, promptOptimizer,
            });
          } else if (model === 'wavespeed') {
            if (!options.waveSpeedApiKey) throw new Error('WaveSpeed is not configured. Set WAVESPEED_API_KEY in .env.local.');
            images = await callWaveSpeedProvider(options.waveSpeedBaseUrl, options.waveSpeedApiKey, options.waveSpeedModel, {
              prompt, count, width, height,
            });
          } else if (model === 'byteplus') {
            if (!options.byteplusApiKey) throw new Error('BytePlus is not configured. Set BYTEPLUS_API_KEY in .env.local.');
            images = await callByteplusImageProvider(options.byteplusBaseUrl, options.byteplusApiKey, options.byteplusModel, {
              prompt, count, width, height,
            });
          } else if (model === 'grok-imagine') {
            images = await callGrokImageProvider(options.xaiBaseUrl, options.xaiApiKey, options.xaiImageModel, {
              prompt, count, aspectRatio, imageSize,
            });
          } else if (model === 'agnes-image') {
            if (!options.agnesApiKey) throw new Error('Agnes is not configured. Set AGNES_IMAGE_API_KEY in .env.local or 设置面板.');
            images = await callAgnesImageProvider(options.agnesBaseUrl, options.agnesApiKey, options.agnesImageModel, {
              prompt, count, size: imageSize, ratio: aspectRatio, referencePaths,
            });
          } else {
            if (!options.apiKey) throw new Error('Image generation is not configured. Set IMAGE_API_KEY or OPENAI_API_KEY in .env.local.');
            images = await callProvider(options.baseUrl, options.apiKey, {
              model, prompt, quality, count, size: `${width}x${height}`, referencePaths, maskPath,
              background, moderation, inputFidelity, outputFormat, outputCompression,
            });
          }
          const paths = await Promise.all(images.map((image) => saveImage(image, model === 'gpt-image-2' ? outputFormat : 'png')));
          const reportDimensions = model !== 'image-01' || input.width != null;
          const imageDimensions = model === 'fal' || model === 'dreamapi'
            ? (images[0].width && images[0].height ? { width: images[0].width, height: images[0].height } : {})
            : reportDimensions ? { width, height } : {};
          sendJson(res, 200, { paths, ...imageDimensions });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const detail = error instanceof Error && error.cause
            ? ` cause=${error.cause instanceof Error ? `${error.cause.name}: ${error.cause.message}` : JSON.stringify(error.cause)}`
            : '';
          server.config.logger.error(`[generate:image] ${message}${detail}`);
          if (!res.headersSent) sendJson(res, 400, { error: message });
        }
      });
    },
  };
}
