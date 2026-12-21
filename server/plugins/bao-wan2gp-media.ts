import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Plugin } from 'vite';
import { uploadDir } from '../media-dir.ts';
import { saveAudioResponse } from './music-media.ts';
import type { MusicAudioFormat } from './music-types.ts';
import { proxyDispatcher } from '../outbound-proxy.ts';
import { getKey } from '../keystore.ts';

type FetchInit = Parameters<typeof fetch>[1] & { dispatcher?: unknown };
const fetchWithProxy = (url: RequestInfo | URL, init?: FetchInit) =>
  fetch(url, { ...init, dispatcher: proxyDispatcher() } as RequestInit);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const API_BASE = 'https://taovideoai-api.bao-trangia012.workers.dev';

function validateKey(value: unknown): string {
  const key = String(value ?? '').trim();
  if (!/^bao_wgp_[a-f0-9]{64}$/i.test(key)) throw new Error('Dán API key Bao Studio được tạo trong API của tôi.');
  return key;
}

function cleanError(message: string, key: string): string {
  return message.replaceAll(key, '[đã ẩn API key]').slice(0, 500);
}

async function apiError(response: Response, key: string): Promise<string> {
  const raw = await response.text().catch(() => '');
  let message = `Bao Studio API trả HTTP ${response.status}`;
  try {
    const body = JSON.parse(raw) as { error?: unknown; message?: unknown };
    message = String(body.error ?? body.message ?? message);
  } catch { if (raw.trim()) message = raw.trim(); }
  return cleanError(message, key);
}

interface WanGpModel { model_type?: string; outputs?: string[]; api_enabled?: boolean; }
interface WanGpSchema { schema?: { defaults?: Record<string, unknown> }; defaults?: Record<string, unknown>; }

/** Select and generate one customer-owned Bao Studio image/audio without persisting the customer's key. */
export async function generateWanGpMedia(input: {
  apiKey: unknown; modelType?: unknown; outputType: 'image' | 'audio'; prompt: string; settings?: unknown;
}): Promise<{ response: Response; estimateUsd: number; modelType: string }> {
  const apiKey = validateKey(input.apiKey);
  const prompt = String(input.prompt ?? '').trim();
  if (!prompt) throw new Error('Cần prompt/nội dung cần tạo.');
  if (prompt.length > 20_000) throw new Error('Prompt tối đa 20.000 ký tự.');
  const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
  const catalogResponse = await fetchWithProxy(`${API_BASE}/v1/models`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!catalogResponse.ok) throw new Error(await apiError(catalogResponse, apiKey));
  const catalog = await catalogResponse.json() as { models?: WanGpModel[] };
  const requested = String(input.modelType ?? '').trim();
  const model = requested
    ? catalog.models?.find((item) => item.model_type === requested)
    : catalog.models?.find((item) => item.api_enabled !== false && item.outputs?.includes(input.outputType));
  if (!model?.model_type || !model.outputs?.includes(input.outputType)) {
    throw new Error(requested
      ? `Model “${requested}” không hỗ trợ đầu ra ${input.outputType}.`
      : `Danh mục Bao Studio không có model đang bật cho ${input.outputType}.`);
  }

  const schemaResponse = await fetchWithProxy(`${API_BASE}/v1/models/${encodeURIComponent(model.model_type)}/schema`, {
    headers, signal: AbortSignal.timeout(30_000),
  });
  if (!schemaResponse.ok) throw new Error(await apiError(schemaResponse, apiKey));
  const schemaBody = await schemaResponse.json() as WanGpSchema;
  const schema = schemaBody.schema ?? schemaBody;
  const defaults = schema.defaults && typeof schema.defaults === 'object' ? schema.defaults : {};
  const overrides = input.settings && typeof input.settings === 'object' && !Array.isArray(input.settings)
    ? input.settings as Record<string, unknown> : {};
  const settings = { ...defaults, ...overrides };
  if (input.outputType === 'audio' && !settings.text && !settings.prompt) settings.text = prompt;

  const estimateResponse = await fetchWithProxy(`${API_BASE}/v1/estimate`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model_type: model.model_type, output_type: input.outputType, prompt, settings }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!estimateResponse.ok) throw new Error(await apiError(estimateResponse, apiKey));
  const estimate = await estimateResponse.json() as { price_usd?: unknown };
  const estimateUsd = Number(estimate.price_usd);
  if (!Number.isFinite(estimateUsd) || estimateUsd < 0) throw new Error('Bao Studio API không trả được báo giá hợp lệ; chưa gửi job.');

  const clientRequestId = `openchatcut-${randomUUID()}`;
  const submitResponse = await fetchWithProxy(`${API_BASE}/v1/generations`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_request_id: clientRequestId, confirm_queue: true,
      model_type: model.model_type, output_type: input.outputType, prompt, settings }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!submitResponse.ok) throw new Error(await apiError(submitResponse, apiKey));
  const submitted = await submitResponse.json() as { id?: unknown; status?: unknown };
  const jobId = String(submitted.id ?? '');
  if (!/^[a-f0-9]{32}$/i.test(jobId)) throw new Error('Bao Studio API không trả về mã job hợp lệ.');

  const deadline = Date.now() + 30 * 60_000;
  while (Date.now() < deadline) {
    const statusResponse = await fetchWithProxy(`${API_BASE}/v1/jobs/${encodeURIComponent(jobId)}`, {
      headers, signal: AbortSignal.timeout(30_000),
    });
    if (!statusResponse.ok) throw new Error(await apiError(statusResponse, apiKey));
    const statusBody = await statusResponse.json() as { status?: unknown; error?: unknown; message?: unknown };
    const status = String(statusBody.status ?? '').toLowerCase();
    if (status === 'completed' || status === 'succeeded') break;
    if (['failed', 'cancelled', 'canceled', 'expired'].includes(status)) {
      throw new Error(cleanError(`Bao Studio job ${status}: ${String(statusBody.error ?? statusBody.message ?? 'không có chi tiết')}`, apiKey));
    }
    await wait(4_000);
  }
  if (Date.now() >= deadline) throw new Error(`Bao Studio API đang xử lý lâu hơn 30 phút. Theo dõi job ${jobId} trong Bao Studio → API của tôi.`);

  const outputResponse = await fetchWithProxy(`${API_BASE}/v1/jobs/${encodeURIComponent(jobId)}/output`, {
    headers: { ...headers, Accept: input.outputType === 'image' ? 'image/*, application/octet-stream' : 'audio/*, application/octet-stream' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!outputResponse.ok) throw new Error(await apiError(outputResponse, apiKey));
  return { response: outputResponse, estimateUsd, modelType: model.model_type };
}

async function saveImage(response: Response): Promise<{ path: string; width?: number; height?: number }> {
  if (!response.body) throw new Error('Bao Studio API trả về tệp ảnh trống.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length) throw new Error('Bao Studio API trả về tệp ảnh rỗng.');
  let ext = extname(new URL(response.url || 'https://local/output.png').pathname).slice(1).toLowerCase();
  const mime = String(response.headers.get('content-type') ?? '').split(';')[0].toLowerCase();
  if (bytes[0] === 0x89 && bytes.toString('ascii', 1, 4) === 'PNG') ext = 'png';
  else if (bytes[0] === 0xff && bytes[1] === 0xd8) ext = 'jpg';
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') ext = 'webp';
  else if (mime === 'image/png') ext = 'png';
  else if (mime === 'image/jpeg') ext = 'jpg';
  else if (mime === 'image/webp') ext = 'webp';
  else if (mime === 'image/gif') ext = 'gif';
  if (!['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) throw new Error(`Bao Studio API trả kiểu tệp ảnh không hỗ trợ (${mime || 'unknown'}).`);
  const dir = uploadDir(); await mkdir(dir, { recursive: true });
  const filename = `${randomUUID()}.${ext === 'jpeg' ? 'jpg' : ext}`;
  await writeFile(join(dir, filename), bytes, { flag: 'wx' });
  return { path: `/media/uploads/${filename}` };
}

export async function generateWanGpImage(input: Parameters<typeof generateWanGpMedia>[0]) {
  const generated = await generateWanGpMedia({ ...input, outputType: 'image' });
  const saved = await saveImage(generated.response);
  return { ...saved, estimateUsd: generated.estimateUsd, modelType: generated.modelType };
}

export async function generateWanGpMusic(input: Parameters<typeof generateWanGpMedia>[0]) {
  const generated = await generateWanGpMedia({ ...input, outputType: 'audio' });
  const contentType = String(generated.response.headers.get('content-type') ?? '').toLowerCase();
  const format: MusicAudioFormat = contentType.includes('wav') ? 'wav' : contentType.includes('flac') ? 'flac' : 'mp3';
  const saved = await saveAudioResponse(generated.response, format);
  return { ...saved, estimateUsd: generated.estimateUsd, modelType: generated.modelType };
}

export function baoWan2gpMediaPlugin(): Plugin {
  return {
    name: 'openchatcut-bao-wan2gp-media',
    configureServer(server) {
      server.middlewares.use('/generate/bao-wan2gp/image', async (req, res) => {
        // Use the signed-in account's one Bao Studio API key through the quote and job API.
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        try {
          const chunks: Buffer[] = []; let size = 0;
          for await (const chunk of req) { const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += bytes.length; if (size > 1_000_000) throw new Error('request body too large'); chunks.push(bytes); }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
          const result = await generateWanGpImage({ apiKey: getKey('BAOWAN2GP_API_KEY'), modelType: body.modelType, outputType: 'image', prompt: String(body.prompt ?? ''), settings: body.settings });
          res.statusCode = 200; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result));
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Bao Studio image generation failed';
          server.config.logger.error(`[generate:bao-wan2gp:image] ${message}`);
          if (!res.headersSent) { res.statusCode = 400; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: message })); }
        }
      });
    },
  };
}
