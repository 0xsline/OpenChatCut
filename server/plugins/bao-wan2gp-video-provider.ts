import { proxyDispatcher } from '../outbound-proxy.ts';
import type { RegisterGenerationProviderTask } from './generation-jobs.ts';
import type { ValidVideoRequest } from './video-validation.ts';
import { mediaDataUrl } from './video-media.ts';

type FetchInit = Parameters<typeof fetch>[1] & { dispatcher?: unknown };
const fetchWithProxy = (url: RequestInfo | URL, init?: FetchInit) =>
  fetch(url, { ...init, dispatcher: proxyDispatcher() } as RequestInit);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function apiBase(value: string): string {
  const url = new URL(value || 'https://taovideoai-api.bao-trangia012.workers.dev');
  if (url.protocol !== 'https:' || url.hostname !== 'taovideoai-api.bao-trangia012.workers.dev' || url.username || url.password) {
    throw new Error('Bao Wan2GP API base must use the official Bao Studio API host over HTTPS');
  }
  return url.origin;
}

interface BaoWan2gpOptions {
  baoWan2gpBaseUrl: string;
  baoWan2gpApiKey: string;
  baoWan2gpModelType: string;
}

async function errorMessage(response: Response): Promise<string> {
  const body = await response.text().catch(() => '');
  try {
    const data = JSON.parse(body) as { error?: unknown; message?: unknown };
    return String(data.error ?? data.message ?? `Bao Wan2GP API returned HTTP ${response.status}`).slice(0, 500);
  } catch {
    return body.slice(0, 500) || `Bao Wan2GP API returned HTTP ${response.status}`;
  }
}

/** Submit one text-to-video request through the customer API; queue/Pod billing remains upstream. */
export async function generateBaoWan2gpVideo(
  input: ValidVideoRequest,
  options: BaoWan2gpOptions,
  operationId: string,
  registerProviderTask: RegisterGenerationProviderTask,
  existingTaskId?: string,
): Promise<string> {
  if (!options.baoWan2gpApiKey) throw new Error('Bao Wan2GP API is not configured. Add its API key in Settings → AI Generation → Video.');
  const baseUrl = apiBase(options.baoWan2gpBaseUrl);
  const headers = { Authorization: `Bearer ${options.baoWan2gpApiKey}`, 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };
  let jobId = existingTaskId?.startsWith('bao-wan2gp:') ? existingTaskId.slice('bao-wan2gp:'.length) : '';
  if (!jobId) {
    // WanGP LTX-2 uses 24 fps and valid frame counts 8n+1 (frames_minimum=17, frames_steps=8).
    const frames = Math.max(17, Math.round((input.durationSeconds * 24 - 1) / 8) * 8 + 1);
    const resolution = String(input.resolution || '1280x704');
    if (!/^(1280x704|1920x1088)$/.test(resolution)) throw new Error('LTX-2.5 supports 1280×704 or up to 1920×1088 (1080p); 2K/4K are not in this model schema.');
    const clientRequestId = `openchatcut-${operationId.replace(/[^a-zA-Z0-9._:-]/g, '-')}`;
    const requestedModelType = String(input.settings?.model_type || input.model_type || input.modelType || '').trim();
    const modelType = requestedModelType || options.baoWan2gpModelType || 'ltx2_25_22B_distilled';
    const isMSRModel = modelType.endsWith('_msr');
    const imageRefs = isMSRModel && input.refImagePaths.length > 0
      ? await Promise.all(input.refImagePaths.map(mediaDataUrl))
      : undefined;
    const firstFrame = !isMSRModel && input.firstFramePath ? await mediaDataUrl(input.firstFramePath) : undefined;
    const lastFrame = !isMSRModel && input.lastFramePath ? await mediaDataUrl(input.lastFramePath) : undefined;
    const extraSettings = input.settings ?? {};
    const body: Record<string, unknown> = {
      client_request_id: clientRequestId,
      confirm_queue: true,
      model_type: modelType,
      prompt: input.prompt,
      settings: {
        ...extraSettings, resolution, video_length: frames,
        ...(imageRefs ? { image_refs: imageRefs, video_prompt_type: input.generationMode === 'ingredients' && extraSettings.video_prompt_type === 'KI' ? 'KI' : 'I' } : {}),
        ...(firstFrame ? { image_start: firstFrame, image_prompt_type: lastFrame ? 'SE' : 'S' } : {}), ...(lastFrame ? { image_end: lastFrame } : {}),
      },
      ...(input.dispatchNow === true ? { dispatch_now: true, confirm_gpu_start: true } : {}),
    };
    const response = await fetchWithProxy(`${baseUrl}/v1/videos`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      // Create can block while the Worker submits into a queue that is waking
      // a pod; 30s aborted creates whose job still landed server-side.
      signal: AbortSignal.timeout(180_000),
    });
    if (!response.ok) throw new Error(await errorMessage(response));
    const submitted = await response.json() as { id?: unknown; status?: unknown };
    jobId = String(submitted.id ?? '');
    if (!/^[a-f0-9]{32}$/i.test(jobId)) throw new Error('Bao Wan2GP API did not return a valid job id');
    await registerProviderTask('bao-wan2gp', `bao-wan2gp:${jobId}`);
  }

  // The queue can wait up to its 24-hour batch window. Keep polling in the
  // durable OpenChatCut generation task; after a restart it resumes with jobId.
  const deadline = Date.now() + 24 * 60 * 60_000;
  while (Date.now() < deadline) {
    let response: Response;
    try {
      response = await fetchWithProxy(`${baseUrl}/v1/jobs/${encodeURIComponent(jobId)}`, {
        headers: { Authorization: headers.Authorization, Accept: 'application/json', 'User-Agent': headers['User-Agent'] },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      // Transient network/timeout while the queue waits: keep polling until the deadline.
      await wait(5_000);
      continue;
    }
    if (!response.ok) {
      // Worker/Backlot status reads can fail transiently (401 edge, 502 while
      // the queue wakes a pod). Terminal failures arrive as status="failed"
      // payloads, so keep polling until the deadline instead of failing fast.
      await wait(5_000);
      continue;
    }
    const current = await response.json() as { status?: unknown; error?: unknown };
    const status = String(current.status ?? '').toLowerCase();
    if (status === 'completed' || status === 'succeeded') {
      return `${baseUrl}/v1/jobs/${encodeURIComponent(jobId)}/output`;
    }
    if (['failed', 'cancelled', 'canceled', 'expired'].includes(status)) {
      throw new Error(`Bao Wan2GP job ${status}: ${String(current.error ?? 'no error details')}`);
    }
    await wait(5_000);
  }
  throw new Error('Bao Wan2GP job stayed queued/running for 24 hours; its API job remains available for recovery.');
}

/** The output endpoint streams the MP4 and requires the account API key. */
export async function baoWan2gpOutputFetch(url: string, options: BaoWan2gpOptions, signal: AbortSignal): Promise<Response> {
  const base = new URL(options.baoWan2gpBaseUrl || 'https://taovideoai-api.bao-trangia012.workers.dev');
  const target = new URL(url);
  if (target.origin !== base.origin || !/^\/v1\/jobs\/[a-f0-9]{32}\/output$/i.test(target.pathname)) {
    throw new Error('Bao Wan2GP output URL failed origin/path validation');
  }
  return fetchWithProxy(target, {
    headers: { Authorization: `Bearer ${options.baoWan2gpApiKey}`, Accept: 'video/mp4, application/octet-stream', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' },
    signal,
    redirect: 'manual',
  });
}
