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
    const clientRequestId = 'openchatcut-' + operationId.replace(/[^a-zA-Z0-9._:-]/g, '-');
    const requestedModelType = String(input.settings?.model_type || input.model_type || input.modelType || '').trim();
    const modelType = requestedModelType || options.baoWan2gpModelType || 'ltx2_25_22B_distilled';
    const schemaResponse = await fetchWithProxy(baseUrl + '/v1/models/' + encodeURIComponent(modelType) + '/schema', {
      headers: { Authorization: headers.Authorization, Accept: 'application/json', 'User-Agent': headers['User-Agent'] },
      signal: AbortSignal.timeout(30_000),
    });
    if (!schemaResponse.ok) throw new Error('WanGP model schema unavailable: ' + await errorMessage(schemaResponse));
    const schemaPayload = await schemaResponse.json() as Record<string, any>;
    const schema = (schemaPayload.schema ?? schemaPayload) as Record<string, any>;
    const metadata = schema.metadata ?? {};
    const imageRoles = metadata.media_inputs?.image ?? {};
    const fps = Number(schema.fps ?? metadata.fps) || 24;
    const frameStep = Number(schema.frames_steps ?? metadata.frames_steps) || 1;
    const frameOffset = Number(schema.frames_offset) || 0;
    const frameMin = Number(schema.frames_minimum ?? metadata.frames_minimum) || fps;
    const frameMax = Number(schema.frames_selection_maximum ?? schema.definition?.frames_selection_maximum) ||
      ((metadata.sliding_window === true || schema.definition?.sliding_window === true) ? 737 : 337);
    const isFrames = input.generationMode === 'frames';
    const isIngredients = input.generationMode === 'ingredients';
    const isMiniMaxH3 = modelType === 'minimax_h3_fl2va';
    if (isFrames && (imageRoles.start !== true || imageRoles.end !== true)) throw new Error('Selected WanGP model does not support both start and end frames.');
    const audioRoles = metadata.media_inputs?.audio ?? {};
    const videoRoles = metadata.media_inputs?.video ?? {};
    if (isIngredients && input.refImagePaths.length && !(imageRoles.reference === true || imageRoles.single_reference === true || imageRoles.multiple_references === true || (isMiniMaxH3 && imageRoles.start === true && imageRoles.end === true))) throw new Error('Selected WanGP model does not support reference images.');
    if (isIngredients && isMiniMaxH3 && input.refImagePaths.length > 2) throw new Error('MiniMax H3 accepts up to two images: a start image and an end image.');
    if (isIngredients && input.refAudioPaths.length && audioRoles.reference !== true) throw new Error('Selected WanGP model does not support reference audio.');
    if (isIngredients && input.refVideoPaths.length && videoRoles.reference !== true) throw new Error('Selected WanGP model does not support reference video.');
    if (isFrames && !input.firstFramePath) throw new Error('First frame is required.');
    if (isFrames && (input.refImagePaths.length || input.refVideoPaths.length || input.refAudioPaths.length)) throw new Error('Frame anchors cannot be combined with reference ingredients.');
    if (isIngredients && (input.firstFramePath || input.lastFramePath)) throw new Error('Ingredient mode cannot send start/end frame anchors.');
    if (isIngredients && input.refVideoPaths.length > 3) throw new Error('This API supports up to three reference videos.');
    if (isIngredients && input.refAudioPaths.length > 3) throw new Error('This API supports up to three reference audio files.');
    const declaredReferenceLimit = Number(imageRoles.max_references ?? imageRoles.references_maximum ?? schema.max_image_refs);
    if (isIngredients && imageRoles.single_reference === true && input.refImagePaths.length !== 1) throw new Error('This model accepts exactly one reference image.');
    if (isIngredients && Number.isFinite(declaredReferenceLimit) && declaredReferenceLimit > 0 && input.refImagePaths.length > declaredReferenceLimit) throw new Error('Reference image count exceeds this model schema limit.');
    const ingredientMode = String(input.settings?.video_prompt_type ?? (imageRoles.multiple_references ? 'I' : 'S'));
    const modeChoices = schema.setting_values?.video_prompt_type?.image_ref_choices?.choices ?? [];
    const validMode = modeChoices.some((choice: any) => (typeof choice === 'string' ? choice : String(choice.value ?? choice.id ?? '')) === ingredientMode);
    if (isIngredients && !isMiniMaxH3 && !validMode) throw new Error('Selected reference mode is not supported by this model.');
    if (isIngredients && ingredientMode.includes('K') && imageRoles.background !== true) throw new Error('This model does not support a background reference.');
    if (isIngredients && modelType === 'ltx2_25_22B_msr' && input.refImagePaths.length > (ingredientMode.includes('K') ? 5 : 4)) throw new Error('LTX-2.5 MSR supports up to 4 subjects, with an optional background.');
    if (isIngredients && ingredientMode.includes('K') && input.refImagePaths.length < 2) throw new Error('Background reference mode requires a background and at least one subject.');
    const resolution = String(input.resolution || '');
    const allowedResolutions = Array.isArray(schema.resolution_choices) ? schema.resolution_choices.map((choice: any) => String(choice.value)) : [];
    if (!allowedResolutions.includes(resolution)) throw new Error('Resolution ' + resolution + ' is not supported by ' + modelType);
    const requestedFrames = Math.ceil((input.durationSeconds * fps - frameOffset) / frameStep - 1e-8) * frameStep + frameOffset;
    const maximumFrames = frameMax;
    const alignedMaximumFrames = Math.floor((maximumFrames - frameOffset) / frameStep) * frameStep + frameOffset;
    if (input.durationSeconds * fps > alignedMaximumFrames + frameStep || input.durationSeconds * fps < frameMin - frameStep) throw new Error('Duration is outside the selected model schema limits.');
    const frames = Math.max(frameMin, Math.min(alignedMaximumFrames, requestedFrames));
    const imageRefs = isIngredients && input.refImagePaths.length > 0 ? await Promise.all(input.refImagePaths.map(mediaDataUrl)) : undefined;
    const videoRefs = isIngredients && input.refVideoPaths.length > 0 ? await Promise.all(input.refVideoPaths.map(mediaDataUrl)) : [];
    const audioRefs = isIngredients && input.refAudioPaths.length > 0 ? await Promise.all(input.refAudioPaths.map(mediaDataUrl)) : [];
    const firstFrame = isFrames && input.firstFramePath ? await mediaDataUrl(input.firstFramePath) : undefined;
    const lastFrame = isFrames && input.lastFramePath ? await mediaDataUrl(input.lastFramePath) : undefined;
    const extraSettings = input.settings ?? {};
    const body: Record<string, unknown> = {
      client_request_id: clientRequestId,
      confirm_queue: true,
      model_type: modelType,
      prompt: input.prompt,
      settings: {
        ...extraSettings, resolution, video_length: frames,
        ...(imageRefs && isMiniMaxH3 ? { image_start: imageRefs[0], image_prompt_type: imageRefs.length > 1 ? 'SE' : 'S', ...(imageRefs[1] ? { image_end: imageRefs[1] } : {}) } : {}),
        ...(imageRefs && !isMiniMaxH3 ? { image_refs: imageRefs, ...(ingredientMode ? { video_prompt_type: ingredientMode } : {}) } : {}),
        ...(videoRefs.length ? { video_guide: videoRefs[0], ...(videoRefs[1] ? { video_guide2: videoRefs[1] } : {}), ...(videoRefs[2] ? { video_guide3: videoRefs[2] } : {}) } : {}),
        ...(audioRefs.length ? { audio_guide: audioRefs[0], ...(audioRefs[1] ? { audio_guide2: audioRefs[1] } : {}), ...(audioRefs[2] ? { audio_guide3: audioRefs[2] } : {}) } : {}),
        ...(firstFrame ? { image_start: firstFrame, image_prompt_type: lastFrame ? 'SE' : 'S' } : {}),
        ...(lastFrame ? { image_end: lastFrame } : {}),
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
