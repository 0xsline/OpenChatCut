/**
 * Shared HTTP / queue transport for the fal-hosted SAM 3.1 client.
 *
 * Kept separate from sam31.ts so both files stay under the repository's
 * 500-line source ceiling. Talks to the official fal REST hosts directly:
 *   queue submit: POST https://queue.fal.run/<endpoint>
 *   status:       GET  https://queue.fal.run/<endpoint>/requests/<id>/status
 *   result:       GET  https://queue.fal.run/<endpoint>/requests/<id>
 *   upload:       POST https://rest.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3
 */
import { proxyDispatcher } from '../outbound-proxy.ts';
import { OBJECT_TRACKING_LIMITS } from '../../shared/object-tracking.ts';

export const FAL_QUEUE_ORIGIN = 'https://queue.fal.run';
export const FAL_REST_ORIGIN = 'https://rest.fal.ai';

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Outbound fetch attaches the user-configured proxy dispatcher, like other server providers. */
export const proxyFetch: FetchLike = (input, init) => fetch(input, {
  ...init,
  dispatcher: proxyDispatcher(),
} as RequestInit & { dispatcher?: unknown });

export async function readErrorSnippet(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 500 ? `${clean.slice(0, 500)}…` : clean;
}

export interface FalUploadMedia {
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
}

/** Upload local bytes to fal storage (single PUT; clips are bounded below the multipart threshold). */
export async function uploadFalMedia(
  media: FalUploadMedia,
  key: string,
  fetchImpl: FetchLike = proxyFetch,
): Promise<string> {
  if (!media.bytes.byteLength) throw new Error('refusing to upload empty media to fal');
  if (media.bytes.byteLength > OBJECT_TRACKING_LIMITS.maxUploadBytes) {
    throw new Error(`prepared media exceeds the ${Math.round(OBJECT_TRACKING_LIMITS.maxUploadBytes / (1024 * 1024))} MB upload limit`);
  }
  const initiate = await fetchImpl(
    `${FAL_REST_ORIGIN}/storage/upload/initiate?storage_type=fal-cdn-v3`,
    {
      method: 'POST',
      headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content_type: media.contentType, file_name: media.fileName }),
      signal: AbortSignal.timeout(60_000),
    },
  );
  if (!initiate.ok) {
    throw new Error(`fal upload init failed (${initiate.status}): ${await readErrorSnippet(initiate)}`);
  }
  const initPayload = await initiate.json().catch(() => null) as { upload_url?: unknown; file_url?: unknown } | null;
  const uploadUrl = initPayload && typeof initPayload.upload_url === 'string' ? initPayload.upload_url : '';
  const fileUrl = initPayload && typeof initPayload.file_url === 'string' ? initPayload.file_url : '';
  if (!uploadUrl || !fileUrl) throw new Error('fal upload init returned no upload URL');
  let parsedUploadUrl: URL;
  try {
    parsedUploadUrl = new URL(uploadUrl);
  } catch {
    throw new Error('fal upload init returned an invalid upload URL');
  }
  if (parsedUploadUrl.protocol !== 'https:') throw new Error('fal upload URL must use HTTPS');
  const put = await fetchImpl(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': media.contentType },
    body: new Uint8Array(media.bytes),
    signal: AbortSignal.timeout(180_000),
  });
  if (!put.ok) throw new Error(`fal upload failed (${put.status}): ${await readErrorSnippet(put)}`);
  return fileUrl;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

export interface FalQueueOptions {
  fetch?: FetchLike;
  /** Poll interval for queue status; default 2000ms. */
  pollIntervalMs?: number;
  /** Overall queue wait budget; default 10 minutes. */
  queueTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Submit a queue request to fal and poll until the result payload is available. */
export async function runSam31Queue(
  endpoint: string,
  input: Record<string, unknown>,
  key: string,
  options: FalQueueOptions = {},
): Promise<unknown> {
  const fetchImpl = options.fetch ?? proxyFetch;
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;
  const timeoutMs = options.queueTimeoutMs ?? 10 * 60_000;
  const sleep = options.sleep ?? wait;
  const auth = { Authorization: `Key ${key}`, 'Content-Type': 'application/json' };
  const baseUrl = `${FAL_QUEUE_ORIGIN}/${endpoint}`;
  const submit = await fetchImpl(baseUrl, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(120_000),
  });
  if (!submit.ok) {
    throw new Error(`fal ${endpoint} submit failed (${submit.status}): ${await readErrorSnippet(submit)}`);
  }
  const submitted = await submit.json().catch(() => null) as { request_id?: unknown } | null;
  const requestId = submitted && typeof submitted.request_id === 'string' ? submitted.request_id : '';
  if (!requestId) throw new Error(`fal ${endpoint} did not return a request_id`);
  const statusUrl = `${baseUrl}/requests/${encodeURIComponent(requestId)}/status?logs=0`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const statusResponse = await fetchImpl(statusUrl, {
      method: 'GET',
      headers: { Authorization: `Key ${key}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!statusResponse.ok) {
      throw new Error(`fal ${endpoint} status failed (${statusResponse.status}): ${await readErrorSnippet(statusResponse)}`);
    }
    const statusPayload = await statusResponse.json().catch(() => null) as { status?: unknown; error?: unknown } | null;
    const status = statusPayload && typeof statusPayload.status === 'string' ? statusPayload.status : '';
    if (status === 'COMPLETED') break;
    if (status !== 'IN_QUEUE' && status !== 'IN_PROGRESS') {
      const detail = statusPayload && statusPayload.error !== undefined ? JSON.stringify(statusPayload.error) : status;
      throw new Error(`fal ${endpoint} reported status ${detail || 'UNKNOWN'} (request ${requestId})`);
    }
    if (Date.now() >= deadline) {
      throw new Error(`fal ${endpoint} timed out after ${Math.round(timeoutMs / 1000)}s (request ${requestId})`);
    }
    await sleep(pollIntervalMs);
  }
  const resultResponse = await fetchImpl(`${baseUrl}/requests/${encodeURIComponent(requestId)}`, {
    method: 'GET',
    headers: { Authorization: `Key ${key}` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!resultResponse.ok) {
    throw new Error(`fal ${endpoint} result failed (${resultResponse.status}): ${await readErrorSnippet(resultResponse)}`);
  }
  return resultResponse.json();
}
