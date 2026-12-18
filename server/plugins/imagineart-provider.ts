// ImagineArt (https://api.imagine.art/v1): one Bearer key, asynchronous
// generations. Submit returns 202 with a pending generation; poll
// GET /generations/{id}/status until completed or failed. Image models are
// ImagineArt's own text-to-image line; video runs partner Seedance models
// on the same key. Only fields the selected model declares are sent, since
// the API rejects unknown input fields.
import { proxyDispatcher } from '../outbound-proxy.ts';
import { imagineArtImageModel } from '../../shared/imagineart-models.ts';
import type { RegisterGenerationProviderTask } from './generation-jobs.ts';
import type { ProviderImage } from './image-provider-clients.ts';
import type { ValidVideoRequest } from './video-validation.ts';

type FetchInit = Parameters<typeof fetch>[1] & { dispatcher?: unknown };
const fetchWithProxy = (url: RequestInfo | URL, init?: FetchInit): Promise<Response> =>
  fetch(url, { ...init, dispatcher: proxyDispatcher() } as RequestInit);
const wait = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export interface ImagineArtOptions {
  imagineArtBaseUrl: string;
  imagineArtApiKey: string;
  imagineArtImageModel: string;
  imagineArtVideoModel: string;
}

interface Generation {
  id: string;
  status: string;
  images?: Array<{ url?: string }>;
  videos?: Array<{ url?: string }>;
  error?: string;
}

async function providerError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const data = JSON.parse(text) as { message?: string; error?: { message?: string } | string };
    const nested = typeof data.error === 'string' ? data.error : data.error?.message;
    return nested ?? data.message ?? `ImagineArt request failed (${response.status})`;
  } catch {
    return text.slice(0, 300) || `ImagineArt request failed (${response.status})`;
  }
}

function unwrap(payload: unknown): Generation {
  const data = (payload as { data?: Generation })?.data;
  if (!data || typeof data.id !== 'string' || !data.id.trim() || typeof data.status !== 'string') {
    throw new Error('ImagineArt returned no generation id');
  }
  return data;
}

async function submit(
  options: ImagineArtOptions,
  path: '/image/generate' | '/video/generate',
  model: string,
  input: Record<string, unknown>,
): Promise<Generation> {
  const response = await fetchWithProxy(`${options.imagineArtBaseUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.imagineArtApiKey}` },
    body: JSON.stringify({ model, input }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(await providerError(response));
  return unwrap(await response.json());
}

async function status(options: ImagineArtOptions, id: string): Promise<Generation | 'rate-limited'> {
  const response = await fetchWithProxy(
    `${options.imagineArtBaseUrl.replace(/\/$/, '')}/generations/${encodeURIComponent(id)}/status`,
    {
      headers: { Authorization: `Bearer ${options.imagineArtApiKey}` },
      signal: AbortSignal.timeout(20_000),
    },
  );
  // A 429 while polling is waited out by the caller: failing here could
  // make the caller resubmit and pay for a second generation.
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('retry-after'));
    await wait(Math.min(retryAfter > 0 ? retryAfter * 1000 : 5_000, 60_000));
    return 'rate-limited';
  }
  if (!response.ok) throw new Error(await providerError(response));
  return unwrap(await response.json());
}

/** Poll a submitted generation to completion; never resubmits. */
async function poll(options: ImagineArtOptions, id: string, intervalMs: number): Promise<Generation> {
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const generation = await status(options, id);
    if (generation === 'rate-limited') continue;
    if (generation.status === 'completed') return generation;
    if (generation.status === 'failed') {
      throw new Error(generation.error ? `ImagineArt generation failed: ${generation.error}` : 'ImagineArt generation failed');
    }
    await wait(intervalMs);
  }
  throw new Error('ImagineArt generation timed out; check the generation status before generating again');
}

function requireKey(options: ImagineArtOptions): void {
  if (!options.imagineArtApiKey) {
    throw new Error('ImagineArt is not configured. Set IMAGINE_API_KEY in .env.local or the settings panel.');
  }
}

/** Pure request builder — exported for unit checks. */
export function imagineArtImageRequest(
  modelId: string,
  prompt: string,
  aspectRatio?: string,
): { model: string; input: Record<string, unknown> } {
  // Catalog models get local aspect validation; a manually entered model id
  // passes through and the API validates it before any task is created.
  const model = imagineArtImageModel(modelId);
  if (model && aspectRatio && !model.aspectRatios.includes(aspectRatio)) {
    throw new Error(`${model.id} does not support aspect ratio ${aspectRatio}; use ${model.aspectRatios.join(', ')}`);
  }
  return {
    model: modelId,
    input: { prompt, ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}) },
  };
}

/** Pure request builder — exported for unit checks. */
export function imagineArtVideoRequest(
  modelId: string,
  input: Pick<ValidVideoRequest, 'prompt' | 'durationSeconds' | 'ratio' | 'resolution'>,
): { model: string; input: Record<string, unknown> } {
  // Catalog models are suggestions; a manually entered model id passes
  // through and the API validates it before any task is created.
  return {
    model: modelId,
    input: {
      prompt: input.prompt,
      duration: input.durationSeconds,
      aspect_ratio: input.ratio,
      // The catalog spells Seedance resolutions with a capital P
      // ("720P"); the lowercase form is rejected as an unknown value.
      ...(input.resolution ? { resolution: input.resolution.toUpperCase() } : {}),
    },
  };
}

export async function generateImagineArtImage(
  options: ImagineArtOptions,
  request: { prompt: string; count: number; aspectRatio?: string },
): Promise<ProviderImage[]> {
  requireKey(options);
  // Validate the model and ratio before any paid submission.
  const body = imagineArtImageRequest(options.imagineArtImageModel, request.prompt, request.aspectRatio);
  const images: ProviderImage[] = [];
  for (let index = 0; index < request.count; index++) {
    const generation = await submit(options, '/image/generate', body.model, body.input);
    const done = await poll(options, generation.id, 3_000);
    const url = done.images?.[0]?.url;
    if (!url) throw new Error('ImagineArt completed without an image URL');
    images.push({ url });
  }
  return images;
}

export async function generateImagineArtVideo(
  input: ValidVideoRequest,
  options: ImagineArtOptions,
  registerProviderTask: RegisterGenerationProviderTask,
  existingTaskId?: string,
): Promise<string> {
  requireKey(options);
  let taskId = existingTaskId;
  if (!taskId) {
    const body = imagineArtVideoRequest(options.imagineArtVideoModel, input);
    const generation = await submit(options, '/video/generate', body.model, body.input);
    taskId = generation.id;
    await registerProviderTask('imagineart', taskId);
  }
  const done = await poll(options, taskId, 5_000);
  const url = done.videos?.[0]?.url;
  if (!url) throw new Error('ImagineArt completed without a video URL');
  return url;
}
