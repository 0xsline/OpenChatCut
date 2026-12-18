import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { PIXEL_ROUTER_LIMIT, pixelRouterModel, validPixelRouterLimit } from '../../shared/pixelrouter.ts';
import { getKey } from '../keystore.ts';
import { proxyDispatcher } from '../outbound-proxy.ts';

type MediaType = 'image' | 'video';
type Input = {
  type: MediaType;
  model: string;
  prompt: string;
  aspect_ratio?: string;
  resolution?: string;
  duration?: number;
};

const origin = 'https://pixelrouter.ai';
const receiptId = /^live_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function pixelRouterLimit(type: MediaType) {
  const value = getKey(PIXEL_ROUTER_LIMIT[type]);
  if (!validPixelRouterLimit(value)) {
    throw new Error(`Set a positive USD limit per ${type} in Pixel Router settings`);
  }
  return Number(value);
}

export function pixelRouterInput(type: MediaType, args: {
  prompt?: string; pixelRouterModel?: string; aspectRatio?: string; ratio?: string;
  imageSize?: string; resolution?: string; durationSeconds?: number;
}): Input {
  const prompt = args.prompt?.trim();
  if (!prompt || prompt.length > 2000) throw new Error('Pixel Router requires a prompt of up to 2000 characters');
  const ratio = type === 'image' ? (args.aspectRatio === 'auto' ? undefined : args.aspectRatio) : args.ratio;
  if (ratio !== undefined && !/^\d+:\d+$/.test(ratio)) throw new Error('Use a fixed Pixel Router aspect ratio such as 16:9');
  const resolution = (type === 'image' ? args.imageSize : args.resolution)?.toLowerCase();
  if (type === 'image' && resolution && !['1k', '2k', '4k'].includes(resolution)) {
    throw new Error('Pixel Router imageSize must be 1K, 2K or 4K');
  }
  if (type === 'video' && resolution && !['480p', '720p', '1080p', '4k'].includes(resolution)) {
    throw new Error('Pixel Router resolution must be 480p, 720p, 1080p or 4k');
  }
  const model = pixelRouterModel(args.pixelRouterModel);
  return { type, model, prompt, aspect_ratio: ratio, resolution, duration: args.durationSeconds };
}

type Receipt = {
  id: string; status: string; model: string; type: string; cost_usd: number;
  output?: string; retry_after_seconds?: number;
};
type Balance = { available_usd: number; key_remaining_usd?: number | null; frozen: boolean };
type Task = {
  operationId?: string;
  providerTaskId?: string;
  register?: (provider: string, id: string) => Promise<void>;
  wait?: (ms: number) => Promise<unknown>;
};

export async function generatePixelRouter(input: Input, task: Task = {}): Promise<string> {
  const key = getKey('PIXEL_ROUTER_LIVE_KEY');
  if (!/^pr_live_[0-9a-f]{64}$/.test(key)) throw new Error('Set a live Pixel Router API key in Settings');
  const wait = task.wait ?? sleep;
  // Retry the identical request, including its idempotency key, on a lost response.
  // Never replay a paid POST once the server has given us a receipt.
  async function api<T>(path: string, body?: object, token?: string): Promise<T> {
    const init = {
      method: body ? 'POST' : 'GET', redirect: 'error',
      dispatcher: proxyDispatcher(),
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { 'Idempotency-Key': token } : {}),
      },
      body: body && JSON.stringify(body),
    } as RequestInit;
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(origin + '/v1/' + path, {
        ...init, signal: AbortSignal.timeout(60_000),
      }).catch(() => null);
      if (!response || response.status === 429 || response.status >= 500) {
        const delay = Number(response?.headers.get('retry-after')) || 5;
        await response?.body?.cancel();
        if (!attempt && delay > 0 && delay <= 60) {
          await wait(delay * 1000);
          continue;
        }
        throw new Error('Pixel Router is unavailable. Check your dashboard before starting another generation.');
      }
      const result = await response.json().catch(() => null);
      // Upstream error text can contain user content or credentials.
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) throw new Error('Check your Pixel Router live key and permissions');
        if (response.status === 402) throw new Error('Check your Pixel Router balance and key limit');
        if (result?.code === 'max_cost_exceeded') throw new Error('Pixel Router price exceeds the configured limit');
        throw new Error(`Pixel Router rejected the request (HTTP ${response.status}). Check the model and settings.`);
      }
      if (result?.sandbox !== false) throw new Error('Invalid Pixel Router live response');
      return result as T;
    }
  }

  let expectedModel = input.model;
  let id = task.providerTaskId;
  let job: Receipt;
  if (id !== undefined) {
    if (!receiptId.test(id)) throw new Error('Invalid Pixel Router receipt ID');
    job = await api('generations/' + id);
  } else {
    const limit = pixelRouterLimit(input.type);
    const request = { ...input, max_cost: limit };
    async function quote() {
      const q = await api<Receipt>('quotes', request);
      if (q.type !== input.type || !q.model || pixelRouterModel(q.model) === 'auto'
        || (request.model !== 'auto' && q.model !== request.model)
        || !Number.isFinite(q.cost_usd) || q.cost_usd < 0 || q.cost_usd > limit) {
        throw new Error('Invalid or over-limit Pixel Router quote');
      }
      return q;
    }
    if (request.model === 'auto') request.model = (await quote()).model;
    const price = (await quote()).cost_usd;
    expectedModel = request.model;
    const balance = await api<Balance>('balance');
    if (balance.frozen !== false || !(balance.available_usd >= price)
      || (balance.key_remaining_usd != null && !(balance.key_remaining_usd >= price))) {
      throw new Error('Check your Pixel Router balance and key limit');
    }
    const token = task.operationId
      ? createHash('sha256').update('openchatcut:' + task.operationId).digest('hex')
      : randomUUID();
    job = await api('generations', { ...request, max_cost: price || limit }, token);
    id = job.id;
    if (!receiptId.test(id)) throw new Error('Missing Pixel Router receipt. Check the dashboard before retrying.');
    await task.register?.('pixelrouter', id);
  }

  const deadline = Date.now() + 90 * 60_000;
  for (;;) {
    if (job.id !== id || job.type !== input.type || (expectedModel !== 'auto' && job.model !== expectedModel)) {
      throw new Error('Unexpected Pixel Router receipt');
    }
    expectedModel = job.model;
    if (job.status === 'completed') {
      const url = job.output && URL.parse(job.output, origin);
      if (!url || url.protocol !== 'https:' || url.username || url.password || url.href.includes(key)) {
        throw new Error('Pixel Router output is unavailable or expired. Check the dashboard before retrying.');
      }
      // The existing safe result downloader fetches this URL without API headers.
      return url.href;
    }
    if (job.status !== 'pending' && job.status !== 'unknown') throw new Error('Pixel Router generation failed');
    const seconds = job.retry_after_seconds;
    const delay = typeof seconds === 'number' && seconds >= 1 ? seconds * 1000 : 5000;
    if (Date.now() + delay > deadline) throw new Error('Pixel Router is still processing. Check the dashboard before retrying.');
    await wait(delay);
    job = await api('generations/' + id);
  }
}
