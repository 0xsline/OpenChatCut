import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import type {
  AntigravityAgentModelsResponse,
  AntigravityAgentStatus,
  AntigravityTurnRequest,
  AntigravityTurnStreamEvent,
} from '../../shared/antigravity-agent.ts';
import { externalMcpToken } from '../editor-auth.ts';
import { inspectAntigravityInstallation } from '../antigravity/installation.ts';
import { listAntigravityModels, probeAntigravityStatus } from '../antigravity/models.ts';
import { runAntigravityTurn } from '../antigravity/turn-runner.ts';

const JSON_BODY_LIMIT = 4 * 1024 * 1024;
const EFFORT_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const { promise, resolve, reject } = Promise.withResolvers<Buffer>();
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    reject(new HttpError(413, 'request body too large'));
    return promise;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  const cleanup = () => {
    req.off('data', onData);
    req.off('end', onEnd);
    req.off('error', onError);
    req.off('aborted', onAborted);
  };
  const fail = (error: Error) => { cleanup(); req.resume(); reject(error); };
  const onData = (chunk: Buffer | string) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) {
      fail(new HttpError(413, 'request body too large'));
      return;
    }
    chunks.push(buffer);
  };
  const onEnd = () => { cleanup(); resolve(Buffer.concat(chunks)); };
  const onError = () => fail(new HttpError(400, 'invalid request body'));
  const onAborted = () => fail(new HttpError(400, 'request body aborted'));
  req.on('data', onData);
  req.once('end', onEnd);
  req.once('error', onError);
  req.once('aborted', onAborted);
  return promise;
}

async function readJson(req: IncomingMessage, limit = JSON_BODY_LIMIT): Promise<Record<string, unknown>> {
  const buffer = await readBody(req, limit);
  let value: unknown;
  try {
    value = JSON.parse(buffer.toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'body must be valid JSON');
  }
  const shaped = object(value);
  if (!shaped) throw new HttpError(400, 'body must be a JSON object');
  return shaped;
}

function shortString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string' || !value || value.length > maxLength) {
    throw new HttpError(400, `${field} is invalid`);
  }
  return value;
}

async function antigravityStatus(): Promise<AntigravityAgentStatus> {
  const installation = await inspectAntigravityInstallation();
  if (!installation.installed || !installation.path) {
    return { installed: false, version: null, account: null };
  }
  return probeAntigravityStatus(installation.path, installation.version);
}

async function antigravityModels(): Promise<AntigravityAgentModelsResponse> {
  const installation = await inspectAntigravityInstallation();
  if (!installation.installed || !installation.path) {
    return { models: [], error: 'Antigravity CLI (agy) is not installed.' };
  }
  return listAntigravityModels(installation.path, installation.version);
}

function optionalShortId(value: unknown, field: string, maxLength = 256): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > maxLength || hasControlChar(value)) {
    throw new HttpError(400, `${field} is invalid`);
  }
  return value;
}

function parseAntigravityTurnRequest(body: Record<string, unknown>): AntigravityTurnRequest {
  const model = optionalShortId(body.model, 'model', 256);
  const sessionId = optionalShortId(body.sessionId, 'sessionId', 256);
  return {
    requestId: shortString(body.requestId, 'requestId', 128),
    system: typeof body.system === 'string' ? body.system.slice(0, 1024 * 1024) : '',
    prompt: shortString(body.prompt, 'prompt', 2 * 1024 * 1024),
    projectId: shortString(body.projectId, 'projectId', 256),
    ...(model ? { model } : {}),
    ...(typeof body.reasoningEffort === 'string' && EFFORT_PATTERN.test(body.reasoningEffort)
      ? { reasoningEffort: body.reasoningEffort } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(body.approvalMode === 'auto' || body.approvalMode === 'manual'
      ? { approvalMode: body.approvalMode } : {}),
  };
}

function ndjsonWriter(res: ServerResponse): (event: AntigravityTurnStreamEvent) => void {
  let terminal = false;
  return (event) => {
    if (terminal) return;
    if (event.type === 'done' || event.type === 'error') terminal = true;
    if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`);
  };
}

let boundHttpServer: import('vite').ViteDevServer['httpServer'] = null;

function resolveSelfMcpUrl(): string {
  const address = boundHttpServer?.address();
  if (!address || typeof address === 'string') return 'http://127.0.0.1:5199/api/external-mcp/mcp';
  const isIPv6 = address.family === 'IPv6';
  const host = isIPv6
    ? `[${address.address === '::' ? '::1' : address.address}]`
    : (address.address === '0.0.0.0' ? '127.0.0.1' : address.address);
  return `http://${host}:${address.port}/api/external-mcp/mcp`;
}

async function streamTurn(req: IncomingMessage, res: ServerResponse, body: Record<string, unknown>): Promise<void> {
  const request = parseAntigravityTurnRequest(body);
  const installation = await inspectAntigravityInstallation();
  if (!installation.installed || !installation.path) {
    throw new HttpError(503, 'Antigravity CLI (agy) is not installed.');
  }
  const mcpUrl = resolveSelfMcpUrl();
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const emit = ndjsonWriter(res);
  const controller = new AbortController();
  let finished = false;
  const disconnect = () => { if (!finished) controller.abort(new Error('HTTP client disconnected.')); };
  req.once('aborted', disconnect);
  res.once('close', disconnect);
  if (req.aborted || res.destroyed) disconnect();
  try {
    await runAntigravityTurn(installation.path, request, mcpUrl, externalMcpToken(), emit, controller.signal);
  } catch {
    emit({ type: 'error', message: 'Antigravity could not run this turn.' });
    emit({ type: 'done' });
  } finally {
    finished = true;
    req.off('aborted', disconnect);
    res.off('close', disconnect);
    if (!res.destroyed && !res.writableEnded) res.end();
  }
}

function routePath(req: IncomingMessage): string {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  return pathname.startsWith('/api/antigravity') ? pathname.slice('/api/antigravity'.length) || '/' : pathname;
}

async function handleAntigravityRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = routePath(req);
  if (path === '/status' && req.method === 'GET') return sendJson(res, 200, await antigravityStatus());
  if (path === '/models' && req.method === 'GET') return sendJson(res, 200, await antigravityModels());
  if (path === '/turn' && req.method === 'POST') return streamTurn(req, res, await readJson(req));
  const known = ['/status', '/models', '/turn'];
  if (known.includes(path)) throw new HttpError(405, 'method not allowed');
  throw new HttpError(404, 'not found');
}

function handleFailure(res: ServerResponse, error: unknown): void {
  if (res.headersSent) {
    if (!res.writableEnded && !res.destroyed) res.end();
    return;
  }
  if (error instanceof HttpError) sendJson(res, error.status, { error: error.message });
  else sendJson(res, 500, { error: 'Antigravity request failed.' });
}

export function antigravityAgentPlugin(): Plugin {
  return {
    name: 'openchatcut-antigravity-agent',
    configureServer(server) {
      boundHttpServer = server.httpServer ?? null;
      server.middlewares.use('/api/antigravity', (req, res) => {
        void handleAntigravityRequest(req, res).catch((error) => handleFailure(res, error));
      });
    },
  };
}

/**
 * Internal server-side entry for the Agent run executor: runs one Antigravity
 * ACP turn directly without an HTTP round trip for the caller. The `agy`
 * subprocess still talks to /api/external-mcp/mcp over loopback HTTP.
 */
export async function runServerAntigravityTurn(
  request: AntigravityTurnRequest,
  emit: (event: AntigravityTurnStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const installation = await inspectAntigravityInstallation();
  if (!installation.installed || !installation.path) {
    throw new HttpError(503, 'Antigravity CLI (agy) is not installed.');
  }
  await runAntigravityTurn(installation.path, request, resolveSelfMcpUrl(), externalMcpToken(), emit, signal);
}
