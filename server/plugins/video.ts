import { generateFalVideo } from './fal-client.ts';
import { publishedVideoRate, type VideoPricing } from '../../src/library/wanVideoPricing.ts';
import { getKey } from '../keystore.ts';
import { proxyDispatcher } from '../outbound-proxy.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import {
  createGenerationJob,
  IncompleteGenerationResultError,
  generationResultCheckpoint,
  registerGenerationJobResumer,
  requireGenerationResultUrls,
  type GenerationJobSnapshot,
  type GenerationResult,
  type RegisterGenerationDownload,
  type RegisterGenerationProviderTask,
} from './generation-jobs.ts';
import {
  materializeVideoReferences,
  mediaDataUrl,
  providerMediaUrl,
  ServerReferencePreflightError,
} from './video-media.ts';
import { generateGrokVideo } from './grok-video-provider.ts';
import { hailuoRequestBody } from './minimax-video.ts';
import { generateOfoxVideo } from './ofox-video-provider.ts';
import { generateBaoWan2gpVideo, baoWan2gpOutputFetch } from './bao-wan2gp-video-provider.ts';
import { saveVideoResults } from './video-result-save.ts';
import {
  seedanceApiResolution, validateVideoRequest, validateSavedVideoRequest, videoSeconds,
  type KlingVideoReferType, type ValidVideoRequest, type VideoRequest,
} from './video-validation.ts';
export { hailuoApiResolution, seedanceApiResolution, validateVideoRequest } from './video-validation.ts';
// Attach the configured outbound proxy through undici.
type FetchInit = Parameters<typeof fetch>[1] & { dispatcher?: unknown };
const fetchWithProxy = (url: RequestInfo | URL, init?: FetchInit): Promise<Response> =>
  fetch(url, { ...init, dispatcher: proxyDispatcher() } as RequestInit);

const VIDEO_FAILURES = new Set(['failed', 'expired', 'cancelled']);

interface VideoOptions {
  seedanceBaseUrl: string;
  seedanceApiKey: string;
  seedanceModel: string;
  klingBaseUrl: string;
  klingApiKey: string;
  klingModel: string;
  minimaxBaseUrl: string;
  minimaxApiKey: string;
  minimaxModel: string;
  byteplusBaseUrl: string;
  byteplusApiKey: string;
  byteplusModel: string;
  xaiBaseUrl: string;
  xaiApiKey: string;
  xaiVideoModel: string;
  ofoxBaseUrl: string;
  ofoxApiKey: string;
  ofoxVideoModel: string;
  baoWan2gpBaseUrl: string;
  baoWan2gpApiKey: string;
  baoWan2gpModelType: string;
}

async function readJson(req: IncomingMessage): Promise<VideoRequest> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > 1_000_000) throw new Error('request body too large');
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as VideoRequest;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

async function providerError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const data = JSON.parse(text) as { message?: string; error?: { message?: string }; code?: number };
    return data.error?.message ?? data.message ?? `video provider failed (${data.code ?? response.status})`;
  } catch {
    return text.slice(0, 300) || `video provider failed (${response.status})`;
  }
}

async function requestJson(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetchWithProxy(url, init);
  if (!response.ok) throw new Error(await providerError(response));
  const data = await response.json() as Record<string, unknown>;
  if (typeof data.code === 'number' && data.code !== 0) throw new Error(String(data.message ?? `video provider failed (${data.code})`));
  return data;
}

const wait = (milliseconds: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds));

interface SeedanceResult { videoUrl: string; lastFrameUrl?: string }

export function expectedVideoResultCount(input: Pick<ValidVideoRequest, 'model' | 'returnLastFrame'>): number {
  return (input.model === 'seedance2' || input.model === 'byteplus') && input.returnLastFrame ? 2 : 1;
}

export interface VideoKeySnapshot {
  'bao-wan2gp'?: string;
  seedance2?: string;
  byteplus?: string;
  ofox?: string;
  kling?: string;
  hailuo?: string;
  'grok-imagine-video'?: string;
}

const VIDEO_DURATION_RANGES: Partial<Record<string, [number, number]>> = {
  'bao-wan2gp': [1, 40],
  seedance2: [2, 15],
  byteplus: [2, 15],
  ofox: [2, 30],
  kling: [3, 15],
  'grok-imagine-video': [1, 15],
};

const BAO_UNSUPPORTED_FIELDS = [
  'mode', 'shotType', 'multiPrompts', 'refVideoMode', 'promptOptimizer', 'fastPretreatment',
  'generateAudio', 'seed', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter',
  'priority', 'firstFrame', 'lastFrame', 'firstFramePath', 'lastFramePath',
  'refVideos', 'refAudios', 'refVideoPaths', 'refAudioPaths', 'generationReferences', 'sourceRevisions',
];

/**
 * Deterministic safety net before validateVideoRequest: route an omitted or
 * unconfigured model to a configured provider (preferred vendor first, then
 * Bao Wan2GP), strip fields the target provider rejects, and clamp
 * durationSeconds into the provider's range instead of failing the whole
 * submission. Returns human-readable notes for logging; mutates `raw`.
 */
export function normalizeVideoGenerationRequest(
  raw: Record<string, unknown>,
  keys: VideoKeySnapshot,
  preferred?: string,
): string[] {
  const notes: string[] = [];
  const configured = (model: string): boolean => Boolean(keys[model as keyof VideoKeySnapshot]);
  const requested = typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined;
  let model = requested;
  // Explicit fal choices keep their own key check downstream.
  if (model !== 'fal' && (!model || !configured(model))) {
    const order = ['bao-wan2gp', 'ofox', 'seedance2', 'byteplus', 'kling', 'hailuo', 'grok-imagine-video'];
    const target = (preferred && configured(preferred) ? preferred : undefined)
      ?? order.find((candidate) => configured(candidate));
    if (target && target !== model) {
      notes.push(`rerouted video model ${model ?? '(omitted)'} -> ${target} (requested provider not configured)`);
      raw.model = target;
      model = target;
      if (target === 'bao-wan2gp') {
        for (const field of BAO_UNSUPPORTED_FIELDS) {
          if (field in raw) { delete raw[field]; notes.push(`dropped ${field} (unsupported by bao-wan2gp)`); }
        }
        const modelType = typeof raw.model_type === 'string' ? raw.model_type : '';
        const isMsr = modelType.includes('msr');
        if (!isMsr) {
          for (const field of ['refImages', 'refImagePaths']) {
            const value = raw[field];
            if (Array.isArray(value) ? value.length > 0 : field in raw) {
              delete raw[field];
              notes.push(`dropped ${field} (bao-wan2gp is text-to-video unless model_type is an MSR model)`);
            }
          }
        }
        if (raw.ratio !== undefined && raw.ratio !== '16:9') {
          notes.push(`ratio ${String(raw.ratio)} -> 16:9 (bao-wan2gp supports 16:9 only)`);
          raw.ratio = '16:9';
        }
        if (raw.resolution !== undefined && raw.resolution !== '720p' && raw.resolution !== '1080p' && raw.resolution !== '1280x704' && raw.resolution !== '1920x1088') {
          notes.push(`resolution ${String(raw.resolution)} -> 720p (bao-wan2gp supports 720p/1080p)`);
          raw.resolution = '720p';
        }
      }
    }
  }
  if (model && model !== 'bao-wan2gp' && !raw.multiPrompts) {
    const parseDuration = (): number | undefined => {
      const value = raw.durationSeconds;
      if (value === undefined || value === null || value === '') return undefined;
      const parsed = typeof value === 'number' ? value : Number(String(value).trim().replace(/s$/i, ''));
      return Number.isFinite(parsed) ? parsed : undefined;
    };
    const parsed = parseDuration();
    if (parsed !== undefined) {
      if (model === 'hailuo') {
        const clamped = raw.resolution === '1080p' ? 6 : (parsed > 6 ? 10 : 6);
        if (clamped !== parsed) {
          notes.push(`durationSeconds ${parsed} -> ${clamped} (hailuo supports 6 or 10s)`);
          raw.durationSeconds = clamped;
        }
      } else {
        const range = VIDEO_DURATION_RANGES[model];
        if (range) {
          const clamped = Math.min(range[1], Math.max(range[0], Math.round(parsed)));
          if (clamped !== parsed) {
            notes.push(`durationSeconds ${parsed} -> ${clamped} (${model} limit ${range[0]}-${range[1]}s)`);
            raw.durationSeconds = clamped;
          }
        }
      }
    }
  }
  return notes;
}

export function seedanceRequestBody(
  input: ValidVideoRequest,
  model: string,
  content: Array<Record<string, unknown>>,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model, content, generate_audio: input.generateAudio ?? true,
    ratio: input.firstFramePath || input.lastFramePath ? 'adaptive' : input.ratio,
    duration: input.durationSeconds, resolution: seedanceApiResolution(input.resolution),
    camera_fixed: input.cameraFixed ?? false, watermark: input.watermark ?? false,
  };
  if (input.seed !== undefined) body.seed = input.seed;
  if (input.returnLastFrame !== undefined) body.return_last_frame = input.returnLastFrame;
  if (input.executionExpiresAfter !== undefined) body.execution_expires_after = input.executionExpiresAfter;
  if (input.priority !== undefined) body.priority = input.priority;
  return body;
}

interface SeedanceConfig {
  providerId: 'seedance2' | 'byteplus';
  baseUrl: string;
  apiKey: string;
  model: string;
  missingKeyHint: string;
}

/** seedance2 (Volcengine) and byteplus (BytePlus ModelArk) are the same Ark video-generation API
 * under different accounts/regions — one implementation, config-driven. */
async function generateSeedance(
  input: ValidVideoRequest,
  config: SeedanceConfig,
  registerProviderTask: RegisterGenerationProviderTask,
  existingTaskId?: string,
): Promise<SeedanceResult> {
  if (!config.apiKey) throw new Error(config.missingKeyHint);
  const baseUrl = config.baseUrl.replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' };
  let taskId = existingTaskId;
  let current: Record<string, unknown>;
  if (taskId) {
    current = await requestJson(`${baseUrl}/contents/generations/tasks/${encodeURIComponent(taskId)}`, { headers });
  } else {
    const content: Array<Record<string, unknown>> = [{ type: 'text', text: input.prompt }];
    if (input.firstFramePath) content.push({ type: 'image_url', image_url: { url: await mediaDataUrl(input.firstFramePath) }, role: 'first_frame' });
    if (input.lastFramePath) content.push({ type: 'image_url', image_url: { url: await mediaDataUrl(input.lastFramePath) }, role: 'last_frame' });
    for (const path of input.refImagePaths) content.push({ type: 'image_url', image_url: { url: await mediaDataUrl(path) }, role: 'reference_image' });
    for (const path of input.refVideoPaths) content.push({ type: 'video_url', video_url: { url: await providerMediaUrl(path) }, role: 'reference_video' });
    for (const path of input.refAudioPaths) content.push({ type: 'audio_url', audio_url: { url: await mediaDataUrl(path) }, role: 'reference_audio' });
    current = await requestJson(`${baseUrl}/contents/generations/tasks`, {
      method: 'POST',
      headers,
      body: JSON.stringify(seedanceRequestBody(input, config.model, content)),
    });
    taskId = String(current.id ?? '');
    if (!taskId) throw new Error(`${config.providerId} did not return a task id`);
    await registerProviderTask(config.providerId, taskId);
  }
  if (!taskId) throw new Error(`${config.providerId} provider task id is unavailable`);
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const status = String(current.status ?? '');
    if (status === 'succeeded') {
      const result = current.content as { video_url?: string; last_frame_url?: string } | undefined;
      if (!result?.video_url) throw new Error(`${config.providerId} succeeded without a video URL`);
      return { videoUrl: result.video_url, lastFrameUrl: result.last_frame_url };
    }
    if (VIDEO_FAILURES.has(status)) throw new Error(String((current.error as { message?: string } | undefined)?.message ?? `${config.providerId} generation ${status}`));
    await wait(2_000);
    current = await requestJson(`${baseUrl}/contents/generations/tasks/${encodeURIComponent(taskId)}`, { headers });
  }
  throw new Error(`${config.providerId} generation timed out`);
}

/** xAI Grok Imagine Video (text-to-video): async request_id + polling. The
 * subscription session token takes priority over the configured API key. */
function seedanceConfig(model: 'seedance2' | 'byteplus', options: VideoOptions): SeedanceConfig {
  return model === 'seedance2'
    ? {
        providerId: 'seedance2', baseUrl: options.seedanceBaseUrl, apiKey: options.seedanceApiKey, model: options.seedanceModel,
        missingKeyHint: 'Seedance generation is not configured. Set SEEDANCE_API_KEY in .env.local.',
      }
    : {
        providerId: 'byteplus', baseUrl: options.byteplusBaseUrl, apiKey: options.byteplusApiKey, model: options.byteplusModel,
        missingKeyHint: 'BytePlus generation is not configured. Set BYTEPLUS_API_KEY in .env.local.',
      };
}

/** Map agent @ImageN / @VideoN (and image/video) to Kling Omni <<<image_n>>> / <<<video_n>>> tokens.*/
export function klingPrompt(prompt: string): string {
  return prompt
    .replace(/@(Image|图片)(\d+)/gi, '<<<image_$2>>>')
    .replace(/@(Video|视频)(\d+)/gi, '<<<video_$2>>>');
}

async function generateKling(
  input: ValidVideoRequest,
  options: VideoOptions,
  registerProviderTask: RegisterGenerationProviderTask,
  existingTaskId?: string,
): Promise<string> {
  if (!options.klingApiKey) throw new Error('Kling generation is not configured. Set KLING_API_KEY in .env.local.');
  const baseUrl = options.klingBaseUrl.replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${options.klingApiKey}`, 'Content-Type': 'application/json' };
  let taskId = existingTaskId;
  let current: Record<string, unknown>;
  if (taskId) {
    current = await requestJson(`${baseUrl}/v1/videos/omni-video/${encodeURIComponent(taskId)}`, { headers });
  } else {
    const imageList: Array<{ image_url: string; type?: 'first_frame' | 'end_frame' }> = [];
    if (input.firstFramePath) imageList.push({ image_url: await mediaDataUrl(input.firstFramePath), type: 'first_frame' });
    if (input.lastFramePath) imageList.push({ image_url: await mediaDataUrl(input.lastFramePath), type: 'end_frame' });
    for (const path of input.refImagePaths) imageList.push({ image_url: await mediaDataUrl(path) });
    const referType: KlingVideoReferType = input.refVideoMode === 'base' ? 'base' : 'feature';
    const videoList: Array<{ video_url: string; refer_type: KlingVideoReferType; keep_original_sound?: string }> = [];
    for (const path of input.refVideoPaths) {
      videoList.push({
        video_url: await mediaDataUrl(path),
        refer_type: referType,
        ...(referType === 'base' ? { keep_original_sound: 'yes' } : {}),
      });
    }
    const body: Record<string, unknown> = {
      model_name: options.klingModel,
      prompt: input.shotType === 'customize' ? '' : klingPrompt(input.prompt),
      mode: input.mode ?? (input.resolution === '1080p' ? 'pro' : 'std'),
      aspect_ratio: input.ratio,
      duration: String(input.durationSeconds),
    };
    if (imageList.length) body.image_list = imageList;
    if (videoList.length) body.video_list = videoList;
    if (input.shotType) {
      body.multi_shot = true;
      body.shot_type = input.shotType;
    }
    if (input.shotType === 'customize') {
      body.multi_prompt = input.multiPrompts!.map((shot) => ({
        index: shot.index,
        prompt: klingPrompt(shot.prompt),
        duration: String(videoSeconds(shot.duration, 0)),
      }));
    }
    current = await requestJson(`${baseUrl}/v1/videos/omni-video`, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = current.data as Record<string, unknown> | undefined;
    taskId = String(data?.task_id ?? '');
    if (!taskId) throw new Error('kling did not return a task id');
    await registerProviderTask('kling', taskId);
  }
  if (!taskId) throw new Error('kling provider task id is unavailable');
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const currentData = current.data as Record<string, unknown> | undefined;
    const status = String(currentData?.task_status ?? currentData?.status ?? '');
    if (status === 'succeed' || status === 'succeeded') {
      const taskResult = currentData?.task_result as { videos?: Array<{ url?: string }> } | undefined;
      const url = taskResult?.videos?.[0]?.url;
      if (!url) throw new Error('kling succeeded without a video URL');
      return url;
    }
    if (VIDEO_FAILURES.has(status)) throw new Error(String(currentData?.task_status_msg ?? `kling generation ${status}`));
    await wait(2_000);
    current = await requestJson(`${baseUrl}/v1/videos/omni-video/${encodeURIComponent(taskId)}`, { headers });
  }
  throw new Error('kling generation timed out');
}

interface MinimaxBaseResp { status_code?: number; status_msg?: string }

/** MiniMax request: HTTP errors AND in-band base_resp errors both throw; the raw body
 * text is kept alongside the parsed JSON so int64 fields can be re-read as strings. */
async function minimaxJson(url: string, init: RequestInit): Promise<{ raw: string; data: Record<string, unknown> }> {
  const response = await fetchWithProxy(url, init);
  if (!response.ok) throw new Error(await providerError(response));
  const raw = await response.text();
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error(`hailuo returned invalid JSON: ${raw.slice(0, 200)}`);
  }
  const base = data.base_resp as MinimaxBaseResp | undefined;
  if (base && base.status_code !== 0) throw new Error(base.status_msg || `hailuo provider failed (${base.status_code})`);
  return { raw, data };
}

/** file_id is an int64 — read it from the raw response TEXT as a string; JSON.parse
 * would round it through a JS double and corrupt the id. */
function hailuoFileId(raw: string): string {
  const match = /"file_id"\s*:\s*"?(\d+)"?/.exec(raw);
  if (!match) throw new Error('hailuo succeeded without a file_id');
  return match[1];
}

async function generateHailuo(
  input: ValidVideoRequest,
  options: VideoOptions,
  registerProviderTask: RegisterGenerationProviderTask,
  existingTaskId?: string,
): Promise<string> {
  if (!options.minimaxApiKey) throw new Error('MiniMax is not configured. Set MINIMAX_API_KEY in .env.local or 设置面板.');
  const baseUrl = options.minimaxBaseUrl.replace(/\/$/, '');
  const headers = { Authorization: `Bearer ${options.minimaxApiKey}`, 'Content-Type': 'application/json' };
  let taskId = existingTaskId;
  if (!taskId) {
    const firstFrame = input.firstFramePath ? await mediaDataUrl(input.firstFramePath) : undefined;
    const lastFrame = input.lastFramePath ? await mediaDataUrl(input.lastFramePath) : undefined;
    const body = hailuoRequestBody(input, options.minimaxModel, firstFrame, lastFrame);
    const submit = await minimaxJson(`${baseUrl}/v1/video_generation`, { method: 'POST', headers, body: JSON.stringify(body) });
    taskId = String(submit.data.task_id ?? '');
    if (!taskId) throw new Error('hailuo did not return a task id');
    await registerProviderTask('hailuo', taskId);
  }
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await wait(10_000);
    const poll = await minimaxJson(`${baseUrl}/v1/query/video_generation?task_id=${encodeURIComponent(taskId)}`, { headers });
    const status = String(poll.data.status ?? '');
    if (status === 'Success') {
      const retrieve = await minimaxJson(`${baseUrl}/v1/files/retrieve?file_id=${encodeURIComponent(hailuoFileId(poll.raw))}`, { headers });
      const file = retrieve.data.file as { download_url?: string } | undefined;
      if (!file?.download_url) throw new Error('hailuo succeeded without a download URL');
      return file.download_url;
    }
    if (status === 'Fail') throw new Error('hailuo generation failed');
  }
  throw new Error('hailuo generation timed out');
}

async function runVideoOperation(
  operationId: string,
  name: string,
  input: ValidVideoRequest,
  options: VideoOptions,
  registerDownload: RegisterGenerationDownload,
  registerProviderTask: RegisterGenerationProviderTask,
  providerTaskId?: string,
  storedResultUrls: readonly string[] = [],
): Promise<GenerationResult | GenerationResult[]> {
  const expectedResultCount = expectedVideoResultCount(input);
  const checkpoint = generationResultCheckpoint(storedResultUrls, expectedResultCount, providerTaskId);
  let urls = checkpoint.urls;
  if (!checkpoint.complete) {
    if (providerTaskId?.startsWith('fal:') || (!providerTaskId && input.model === 'fal')) {
      urls = requireGenerationResultUrls([await generateFalVideo(input, registerProviderTask, providerTaskId)], expectedResultCount);
    } else if (input.model === 'bao-wan2gp') {
      urls = requireGenerationResultUrls([await generateBaoWan2gpVideo(input, options, operationId, registerProviderTask, providerTaskId)], expectedResultCount);
    } else if (input.model === 'seedance2' || input.model === 'byteplus') {
      const generated = await generateSeedance(input, seedanceConfig(input.model, options), registerProviderTask, providerTaskId);
      if (input.returnLastFrame && !generated.lastFrameUrl) {
        throw new IncompleteGenerationResultError(expectedResultCount, 1);
      }
      urls = requireGenerationResultUrls(
        [generated.videoUrl, ...(generated.lastFrameUrl ? [generated.lastFrameUrl] : [])],
        expectedResultCount,
      );
    } else {
      const url = input.model === 'grok-imagine-video'
        ? await generateGrokVideo(input, options, registerProviderTask, providerTaskId)
        : input.model === 'ofox'
          ? await generateOfoxVideo(input, options, registerProviderTask, providerTaskId)
          : input.model === 'kling'
            ? await generateKling(input, options, registerProviderTask, providerTaskId)
            : await generateHailuo(input, options, registerProviderTask, providerTaskId);
      urls = requireGenerationResultUrls([url], expectedResultCount);
    }
  }
  urls = requireGenerationResultUrls(urls, expectedResultCount);
  const resultFetch = input.model === 'bao-wan2gp'
    ? (url: string | URL, init: { signal: AbortSignal }) => baoWan2gpOutputFetch(String(url), options, init.signal)
    : input.model === 'grok-imagine-video' || input.model === 'ofox' ? fetchWithProxy : undefined;
  const download = () => saveVideoResults(
    operationId,
    name,
    urls[0],
    (input.model === 'seedance2' || input.model === 'byteplus') && input.returnLastFrame ? urls[1] : undefined,
    resultFetch,
    input.model === 'bao-wan2gp' && input.durationSpecified ? input.durationSeconds : undefined,
  );
  for (const [index, url] of urls.entries()) await registerDownload(url, download, index);
  return download();
}
export function videoGenerationPlugin(options: VideoOptions): Plugin {
  for (const provider of ['seedance2', 'kling', 'hailuo', 'byteplus', 'grok-imagine-video', 'ofox', 'fal', 'bao-wan2gp'] as const) {
    registerGenerationJobResumer('submit_video', provider, async (
      snapshot: GenerationJobSnapshot,
      _update,
      registerDownload,
      registerProviderTask,
    ) => {
      const input = validateSavedVideoRequest(snapshot.params as VideoRequest);
      const name = snapshot.label
        || String(input.name ?? '').trim()
        || `Video · ${(input.prompt || input.multiPrompts?.[0]?.prompt || input.model).slice(0, 36)}`;
      return runVideoOperation(
        snapshot.operationId,
        name,
        input,
        options,
        registerDownload,
        registerProviderTask,
        snapshot.providerTaskId,
        snapshot.resultUrls,
      );
    });
  }
  return {
    name: 'openchatcut-video-generation',
    configureServer(server) {
      let schemaCache: { key: string; expiresAt: number; body: unknown } | null = null;
      server.middlewares.use('/generate/video-models', async (req, res) => {
        if (req.method !== 'GET') { sendJson(res, 405, { error: 'method not allowed - use GET' }); return; }
        try {
          const apiKey = options.baoWan2gpApiKey || getKey('BAOWAN2GP_API_KEY').trim();
          if (!apiKey) throw new Error('Bao Wan2GP API is not configured');
          const tenant = (req as typeof req & { baoTenant?: { is_admin?: boolean } }).baoTenant;
          const isAdmin = tenant?.is_admin === true;
          const customerFrameModels = new Set(['ltx2_25_22B_distilled_nvfp4', 'minimax_h3_fl2va']);
          const customerIngredientModels = new Set(['ltx2_25_22B_msr', 'minimax_h3_fl2va']);
          const forTenant = (body: any) => isAdmin ? body : ({
            ...body,
            frameModels: (body.frameModels ?? []).filter((model: any) => customerFrameModels.has(model.modelType)),
            ingredientModels: (body.ingredientModels ?? []).filter((model: any) => customerIngredientModels.has(model.modelType)),
          });
          if (schemaCache && schemaCache.key === apiKey && schemaCache.expiresAt > Date.now()) { sendJson(res, 200, forTenant(schemaCache.body)); return; }
          const base = new URL(options.baoWan2gpBaseUrl || 'https://taovideoai-api.bao-trangia012.workers.dev');
          if (base.protocol !== 'https:' || base.hostname !== 'taovideoai-api.bao-trangia012.workers.dev') throw new Error('Invalid WanGP API host');
          const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json', 'User-Agent': 'OpenChatCut/0.2.17' };
          let models: Array<Record<string, unknown>>;
          if (isAdmin) {
            const catalogResponse = await fetchWithProxy(`${base.origin}/v1/models`, { headers, signal: AbortSignal.timeout(30_000) });
            if (!catalogResponse.ok) throw new Error(await providerError(catalogResponse));
            const catalog = await catalogResponse.json() as { models?: Array<Record<string, unknown>> };
            models = (catalog.models ?? []).filter((item) =>
              item.api_enabled !== false && (Array.isArray(item.outputs) ? item.outputs.includes('video') : item.modality === 'video' || item.output_type === 'video') &&
              typeof (item.model_type ?? item.id) === 'string');
          } else {
            models = [
              { model_type: 'ltx2_25_22B_distilled_nvfp4', name: 'LTX-2.5 Distilled NVFP4 22B' },
              { model_type: 'ltx2_25_22B_msr', name: 'LTX-2.5 MSR Ref Distilled 22B' },
              { model_type: 'minimax_h3_fl2va', name: 'MiniMax H3 FL2VA 33B' },
            ];
          }
          const schemaFor = async (item: Record<string, unknown>): Promise<{ item: Record<string, unknown>; modelType: string; schema: Record<string, any> } | null> => {
            const modelType = String(item.model_type ?? item.id);
            for (let attempt = 0; attempt < 4; attempt += 1) {
              try {
                const response = await fetchWithProxy(base.origin + '/v1/models/' + encodeURIComponent(modelType) + '/schema', { headers, signal: AbortSignal.timeout(20_000) });
                if (response.status === 429 && attempt < 3) { await new Promise((resolve) => setTimeout(resolve, 600 * (2 ** attempt))); continue; }
                if (!response.ok) return null;
                const data = await response.json() as Record<string, unknown>;
                const schema = (data.schema && typeof data.schema === 'object' ? data.schema : data) as Record<string, any>;
                return { item, modelType, schema };
              } catch { if (attempt === 3) return null; }
            }
            return null;
          };
          const msrCatalog = models.find((item) => String(item.model_type ?? item.id) === 'ltx2_25_22B_msr')
            ?? { model_type: 'ltx2_25_22B_msr', name: 'LTX-2.5 MSR Ref Distilled 22B' };
          const h3Catalog = models.find((item) => String(item.model_type ?? item.id) === 'minimax_h3_fl2va')
            ?? { model_type: 'minimax_h3_fl2va', name: 'MiniMax H3 FL2VA 33B' };
          const schemas: Array<{ item: Record<string, unknown>; modelType: string; schema: Record<string, any> } | null> = [
            await schemaFor(msrCatalog),
            await schemaFor(h3Catalog),
          ];
          const frameCatalog = models.filter((item) => !['ltx2_25_22B_msr', 'minimax_h3_fl2va'].includes(String(item.model_type ?? item.id)));
          for (const [modelType, name] of [['ltx2_25_22B', 'LTX-2.5 Dev 22B'], ['ltx2_25_22B_distilled', 'LTX-2.5 Distilled 22B']]) {
            if (!frameCatalog.some((item) => String(item.model_type ?? item.id) === modelType)) frameCatalog.push({ model_type: modelType, name });
          }
          for (let offset = 0; offset < frameCatalog.length; offset += 4) {
            const batch = await Promise.all(frameCatalog.slice(offset, offset + 4).map(schemaFor));
            schemas.push(...batch);
          }
          const frameModels = schemas.filter((entry): entry is NonNullable<typeof entry> => !!entry &&
            entry.schema.metadata?.media_inputs?.image?.start === true &&
            entry.schema.metadata?.media_inputs?.image?.end === true)
            .map(({ item, modelType, schema }) => {
              const metadata = schema.metadata ?? {};
              const fps = Number(schema.fps ?? metadata.fps) || 24;
              const frameStep = Number(schema.frames_steps ?? metadata.frames_steps) || 1;
              const frameOffset = Number(schema.frames_offset) || 0;
              const frameMin = Number(schema.frames_minimum ?? metadata.frames_minimum) || fps;
              const declaredFrameMax = Number(schema.frames_selection_maximum ?? schema.definition?.frames_selection_maximum) || 0;
              const sliding = metadata.sliding_window === true || schema.definition?.sliding_window === true;
              const supportedMaxFrames = declaredFrameMax || (sliding ? 737 : 337);
              const alignedMaxFrames = Math.floor((supportedMaxFrames - frameOffset) / frameStep) * frameStep + frameOffset;
              const maxSeconds = alignedMaxFrames / fps;
              const choices = Array.isArray(schema.resolution_choices) ? schema.resolution_choices : [];
              return {
                modelType, name: String(item.name ?? item.display_name ?? modelType), fps, frameStep, frameOffset, frameMin, frameMax: alignedMaxFrames,
                minSeconds: frameMin / fps, maxSeconds, slidingWindow: sliding,
                durationLimitSource: declaredFrameMax ? 'model' : 'wangp',
                defaultSeconds: Number(schema.defaults?.video_length) > 0 ? Number(schema.defaults.video_length) / fps : undefined,
                resolutions: choices.map((choice: any) => ({ label: String(choice.label ?? choice.value), value: String(choice.value), tier: String(choice.tier ?? '') })),
                supportsStart: true, supportsEnd: true,
              };
            });
          const ingredientModels = schemas.filter((entry): entry is NonNullable<typeof entry> => {
            if (!entry) return false;
            const media = entry.schema.metadata?.media_inputs ?? {};
            const image = media.image ?? {}, audio = media.audio ?? {}, video = media.video ?? {};
            const modelType = String(entry.item.model_type ?? entry.item.id ?? '');
            return image.reference === true || image.single_reference === true || image.multiple_references === true ||
              (modelType === 'minimax_h3_fl2va' && image.start === true && image.end === true) ||
              audio.reference === true || video.reference === true;
          }).map(({ item, modelType, schema }) => {
              const metadata = schema.metadata ?? {};
              const mediaInputs = metadata.media_inputs ?? {};
              const imageRoles = mediaInputs.image ?? {};
              const audioRoles = mediaInputs.audio ?? {};
              const videoRoles = mediaInputs.video ?? {};
              const settings = schema.setting_values?.video_prompt_type?.image_ref_choices?.choices ?? [];
              const audioSettings = schema.setting_values?.audio_prompt_type?.sources?.choices ?? [];
              const videoSettings = schema.setting_values?.video_prompt_type?.guide_custom_choices?.choices ?? [];
              const choices = Array.isArray(schema.resolution_choices) ? schema.resolution_choices : [];
              const fps = Number(schema.fps ?? metadata.fps) || 24;
              const frameStep = Number(schema.frames_steps ?? metadata.frames_steps) || 1;
              const frameOffset = Number(schema.frames_offset) || 0;
              const frameMin = Number(schema.frames_minimum ?? metadata.frames_minimum) || fps;
              const declaredMaximum = Number(schema.frames_selection_maximum ?? schema.definition?.frames_selection_maximum) || 0;
              const sliding = metadata.sliding_window === true || schema.definition?.sliding_window === true;
              const maximum = declaredMaximum || (sliding ? 737 : 337);
              const frameMax = Math.floor((maximum - frameOffset) / frameStep) * frameStep + frameOffset;
              const maxReferences = Number(imageRoles.max_references ?? imageRoles.references_maximum ?? schema.max_image_refs);
              return {
                modelType, name: String(item.name ?? item.display_name ?? modelType),
                singleReference: imageRoles.single_reference === true,
                multipleReferences: imageRoles.multiple_references === true,
                supportsBackground: imageRoles.background === true,
                supportsReference: imageRoles.reference === true,
                supportsStartEnd: imageRoles.start === true && imageRoles.end === true,
                supportsAudioReference: audioRoles.reference === true,
                supportsVideoReference: videoRoles.reference === true,
                maxReferences: Number.isFinite(maxReferences) && maxReferences > 0 ? Math.floor(maxReferences) : null,
                maxSubjects: modelType.endsWith('_msr') ? Number((settings.map((choice: any) => typeof choice === 'string' ? choice : String(choice.label ?? '')).join(' ').match(/up to (\d+) subjects?/i) ?? [])[1]) || (modelType === 'ltx2_25_22B_msr' ? 4 : null) : null,
                maxAudioReferences: audioSettings.reduce((maximum: number, choice: any) => Math.max(maximum, (String(choice.value ?? '').match(/[ABD]/g) ?? []).length), 0) || null,
                maxVideoReferences: videoSettings.reduce((maximum: number, choice: any) => Math.max(maximum, /three/i.test(String(choice.label)) ? 3 : /two/i.test(String(choice.label)) ? 2 : /one/i.test(String(choice.label)) ? 1 : (String(choice.value ?? '').match(/V/g) ?? []).length + (String(choice.value ?? '').includes('+') ? 1 : 0) + (String(choice.value ?? '').includes('*') ? 1 : 0)), 0) || null,
                modes: settings.map((choice: any) => typeof choice === 'string'
                  ? { label: choice, value: choice }
                  : { label: String(choice.label ?? choice.name ?? choice.value ?? ''), value: String(choice.value ?? choice.id ?? '') }),
                audioModes: audioSettings.map((choice: any) => ({ label: String(choice.label ?? choice.value ?? ''), value: String(choice.value ?? '') })),
                videoModes: videoSettings.map((choice: any) => ({ label: String(choice.label ?? choice.value ?? ''), value: String(choice.value ?? '') })),
                fps, frameStep, frameOffset, frameMin, frameMax,
                minSeconds: frameMin / fps, maxSeconds: frameMax / fps,
                slidingWindow: sliding,
                durationLimitSource: declaredMaximum ? 'model' : 'wangp',
                defaultSeconds: Number(schema.defaults?.video_length) > 0 ? Number(schema.defaults.video_length) / fps : undefined,
                resolutions: choices.map((choice: any) => ({ label: String(choice.label ?? choice.value), value: String(choice.value), tier: String(choice.tier ?? '') })),
              };
            });
          let pricing: VideoPricing | undefined;
          try {
            const response = await fetchWithProxy(base.origin + '/v1/pricing', { headers, signal: AbortSignal.timeout(5000) });
            if (response.ok) pricing = await response.json() as VideoPricing;
          } catch { /* The editor retains its published pricing snapshot. */ }
          const responseBody = { source: 'WanGP model schema', frameModels, ingredientModels, pricing };
          if (isAdmin) schemaCache = { key: apiKey, expiresAt: Date.now() + 5 * 60_000, body: responseBody };
          sendJson(res, 200, forTenant(responseBody));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[generate:video-models] ${message}`);
          sendJson(res, 502, { error: message });
        }
      });
      server.middlewares.use('/generate/video-estimate', async (req, res) => {
        if (req.method !== 'POST') { sendJson(res, 405, { error: 'method not allowed — use POST' }); return; }
        try {
          const raw = await readJson(req) as VideoRequest & { baoWan2gpApiKey?: string };
          const prompt = String(raw.prompt ?? '').trim();
          if (!prompt || prompt.length > 12000) throw new Error('Prompt is required and must be at most 12,000 characters');
          const suppliedKey = typeof raw.baoWan2gpApiKey === 'string' && /^bao_wgp_[a-f0-9]{64}$/i.test(raw.baoWan2gpApiKey.trim())
            ? raw.baoWan2gpApiKey.trim() : '';
          const apiKey = suppliedKey || options.baoWan2gpApiKey;
          if (!apiKey) throw new Error('Bao Wan2GP API is not configured');
          const base = new URL(options.baoWan2gpBaseUrl || 'https://taovideoai-api.bao-trangia012.workers.dev');
          if (base.protocol !== 'https:' || base.hostname !== 'taovideoai-api.bao-trangia012.workers.dev') {
            throw new Error('Bao Wan2GP API base must use the official Bao Studio API host over HTTPS');
          }
          const reqModelType = typeof raw.model_type === 'string' ? raw.model_type : 'ltx2_25_22B_distilled';
          const reqResolution = typeof raw.resolution === 'string' ? raw.resolution : '';
          const reqDurationSec = typeof raw.durationSeconds === 'number' ? raw.durationSeconds : (typeof raw.duration_seconds === 'number' ? raw.duration_seconds : 8);
          const cachedConfig = schemaCache?.key === apiKey && schemaCache.expiresAt > Date.now() ? schemaCache.body as any : null;
          const cachedModel = reqModelType === "ltx2_25_22B_msr" ? cachedConfig?.ingredientModels?.find((model: any) => model.modelType === reqModelType) : cachedConfig?.frameModels?.find((model: any) => model.modelType === reqModelType) ?? cachedConfig?.ingredientModels?.find((model: any) => model.modelType === reqModelType);
          let modelSchema: Record<string, any>;
          if (cachedModel) {
            modelSchema = {
              frames_offset: cachedModel.frameOffset,
              resolution_choices: cachedModel.resolutions,
              metadata: {
                fps: cachedModel.fps, frames_steps: cachedModel.frameStep,
                frames_minimum: cachedModel.frameMin, frames_maximum: cachedModel.frameMax,
                sliding_window: cachedModel.slidingWindow,
              },
            };
          } else {
            const schemaResponse = await fetchWithProxy(base.origin + '/v1/models/' + encodeURIComponent(reqModelType) + '/schema', {
              headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json', 'User-Agent': 'OpenChatCut/0.2.17' },
              signal: AbortSignal.timeout(20_000),
            });
            if (!schemaResponse.ok) throw new Error(await providerError(schemaResponse));
            const schemaPayload = await schemaResponse.json() as Record<string, any>;
            modelSchema = (schemaPayload.schema ?? schemaPayload) as Record<string, any>;
          }
          const metadata = modelSchema.metadata ?? {};
          const fps = Number(modelSchema.fps ?? metadata.fps) || 24;
          const frameStep = Number(modelSchema.frames_steps ?? metadata.frames_steps) || 1;
          const frameOffset = Number(modelSchema.frames_offset) || 0;
          const frameMin = Number(modelSchema.frames_minimum ?? metadata.frames_minimum) || fps;
          const frameMax = Number(modelSchema.frames_selection_maximum ?? modelSchema.definition?.frames_selection_maximum) ||
            ((metadata.sliding_window === true || modelSchema.definition?.sliding_window === true) ? 737 : 337);
          const supportedMaxFrames = frameMax;
          const alignedMaxFrames = Math.floor((supportedMaxFrames - frameOffset) / frameStep) * frameStep + frameOffset;
          if (!Number.isFinite(reqDurationSec) || reqDurationSec < frameMin / fps - 1e-8 || reqDurationSec > alignedMaxFrames / fps + 1e-8) throw new Error('Duration is outside the selected model schema limits');
          const videoLength = Math.max(frameMin, Math.min(alignedMaxFrames, Math.ceil((reqDurationSec * fps - frameOffset) / frameStep - 1e-8) * frameStep + frameOffset));
          const workerResolution = reqResolution;
          const choices = Array.isArray(modelSchema.resolution_choices) ? modelSchema.resolution_choices : [];
          if (!choices.some((choice: any) => String(choice.value) === workerResolution)) throw new Error('Resolution is not supported by ' + reqModelType);
          const quoteResponse = await fetchWithProxy(`${base.origin}/v1/estimate`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'User-Agent': 'OpenChatCut/0.2.17',
            },
            body: JSON.stringify({
              model_type: reqModelType,
              prompt,
              settings: {
                resolution: workerResolution, video_length: videoLength,
                ...(Array.isArray(raw.refImagePaths) && raw.refImagePaths.length ? {
                  image_refs: await Promise.all(raw.refImagePaths.map((path) => mediaDataUrl(String(path)))),
                } : {}),
                ...(Array.isArray(raw.refVideoPaths) && raw.refVideoPaths.length ? {
                  video_guide: await mediaDataUrl(String(raw.refVideoPaths[0])),
                  ...(raw.refVideoPaths[1] ? { video_guide2: await mediaDataUrl(String(raw.refVideoPaths[1])) } : {}),
                  ...(raw.refVideoPaths[2] ? { video_guide3: await mediaDataUrl(String(raw.refVideoPaths[2])) } : {}),
                } : {}),
                ...(Array.isArray(raw.refAudioPaths) && raw.refAudioPaths.length ? {
                  audio_guide: await mediaDataUrl(String(raw.refAudioPaths[0])),
                  ...(raw.refAudioPaths[1] ? { audio_guide2: await mediaDataUrl(String(raw.refAudioPaths[1])) } : {}),
                  ...(raw.refAudioPaths[2] ? { audio_guide3: await mediaDataUrl(String(raw.refAudioPaths[2])) } : {}),
                } : {}),
              },
            }),
            signal: AbortSignal.timeout(30_000),
          });
          let quote: Record<string, unknown>;
          if (quoteResponse.ok) {
            quote = await quoteResponse.json() as Record<string, unknown>;
          } else {
            const estimateError = await providerError(quoteResponse);
            const pricingResponse = await fetchWithProxy(base.origin + '/v1/pricing', {
              headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json', 'User-Agent': 'OpenChatCut/0.2.17' },
              signal: AbortSignal.timeout(15_000),
            });
            if (!pricingResponse.ok) throw new Error(estimateError);
            const pricing = await pricingResponse.json() as VideoPricing;
            const rate = publishedVideoRate(pricing, reqModelType, String(cachedModel?.name ?? reqModelType), workerResolution);
            if (rate == null) throw new Error(estimateError);
            const billableSeconds = Number((videoLength / fps).toFixed(2));
            quote = { price_usd: Number((billableSeconds * rate).toFixed(5)), pricing_version: pricing.version };
          }
          if (typeof quote.price_usd !== 'number' || !Number.isFinite(quote.price_usd)) {
            throw new Error('WanGP estimate response did not contain a valid price_usd');
          }
          sendJson(res, 200, {
            ok: true,
            model_type: reqModelType,
            resolution: workerResolution,
            video_length: videoLength,
            duration_seconds: reqDurationSec,
            price_usd: quote.price_usd,
            pricing_version: quote.pricing_version,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[generate:video-estimate] ${message}`);
          sendJson(res, 400, { error: message });
        }
      });
      server.middlewares.use('/generate/video', async (req, res) => {
        if (req.method !== 'POST') { sendJson(res, 405, { error: 'method not allowed — use POST' }); return; }
        try {
          const raw = await readJson(req);
          // Bao Wan2GP video spends the customer's own WanGP key when the
          // browser sends one (same local-secret key as image/music). Validate
          // it and strip it before anything persists the job params. Without
          // one, getKey() resolves the tenant keystore per request.
          const rawRecord = raw as unknown as Record<string, unknown>;
          const customerKeyRaw = typeof rawRecord.baoWan2gpApiKey === 'string' ? rawRecord.baoWan2gpApiKey.trim() : '';
          const customerWanKey = /^bao_wgp_[a-f0-9]{64}$/i.test(customerKeyRaw) ? customerKeyRaw : '';
          delete rawRecord.baoWan2gpApiKey;
          const effectiveOptions = customerWanKey ? { ...options, baoWan2gpApiKey: customerWanKey } : options;
          if (raw.model === 'fal' && !raw.falModel) raw.falModel = getKey('FAL_VIDEO_MODEL').trim() || undefined;
          const normalizeNotes = normalizeVideoGenerationRequest(rawRecord, {
            'bao-wan2gp': effectiveOptions.baoWan2gpApiKey,
            seedance2: effectiveOptions.seedanceApiKey,
            byteplus: effectiveOptions.byteplusApiKey,
            ofox: effectiveOptions.ofoxApiKey,
            kling: effectiveOptions.klingApiKey,
            hailuo: effectiveOptions.minimaxApiKey,
            'grok-imagine-video': effectiveOptions.xaiApiKey,
          }, getKey('PREFERRED_VIDEO_VENDOR').trim() || undefined);
          if (normalizeNotes.length) {
            server.config.logger.warn(`[generate:video] ${normalizeNotes.join('; ')}`);
          }
          const input = validateVideoRequest(await materializeVideoReferences(raw));
          // Persist the resolved choice so settings changes cannot redirect a retry.
          if (input.model === 'fal') raw.falModel = input.falModel;
          const name = String(input.name ?? '').trim() || `Video · ${(input.prompt || input.multiPrompts?.[0]?.prompt || input.model).slice(0, 36)}`;
          const submitArgs = Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'operationId'));
          const submission = await createGenerationJob(
            { kind: 'video', ...input },
            (operationId, _update, registerDownload, registerProviderTask) => runVideoOperation(
              operationId,
              name,
              input,
              effectiveOptions,
              registerDownload,
              registerProviderTask,
            ),
            {
              operationId: raw.operationId,
              provider: input.model,
              toolName: 'submit_video',
              label: name,
              submitArgs,
              sourceRevisions: input.sourceRevisions,
              expectedResultCount: expectedVideoResultCount(input),
            },
          );
          sendJson(res, 202, submission);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[generate:video] ${message}`);
          if (error instanceof ServerReferencePreflightError) {
            sendJson(res, 400, { error: message, code: error.code, issues: error.issues });
          } else {
            sendJson(res, 400, { error: message });
          }
        }
      });
    },
  };
}
