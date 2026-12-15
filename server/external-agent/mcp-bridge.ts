import { createInterface } from 'node:readline';

/**
 * stdio ↔ Streamable-HTTP MCP bridge.
 *
 * MCP clients that only speak stdio (spawned command) can point their config at
 * `occ mcp`; every JSON-RPC line is forwarded to the local OpenChatCut HTTP MCP
 * endpoint with the stored bearer token, and the endpoint's JSON or SSE
 * responses are emitted back as newline-delimited JSON-RPC.
 */

export interface McpEndpointProbeOptions {
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export interface McpEndpointProbe {
  readonly status: 'reachable' | 'unauthorized' | 'unreachable';
  readonly httpStatus?: number;
  readonly detail?: string;
}

export async function probeMcpEndpoint(
  url: string,
  token: string,
  options: McpEndpointProbeOptions = {},
): Promise<McpEndpointProbe> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json, text/event-stream',
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 1_500),
    });
  } catch (error) {
    return {
      status: 'unreachable',
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  const detail = await response.text().catch(() => '');
  if (response.status === 401) return { status: 'unauthorized', httpStatus: 401, detail };
  // The MCP endpoint answers a session-less GET with 400 ("MCP session id is
  // required"); any successful/expected route response proves this server has
  // the external MCP plugin mounted.
  if (response.status === 400 || response.status === 200) {
    return { status: 'reachable', httpStatus: response.status };
  }
  return {
    status: 'unreachable',
    httpStatus: response.status,
    detail: detail.slice(0, 240),
  };
}

export interface McpBridgeOptions {
  readonly url: string;
  readonly token: string;
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
  readonly log?: (line: string) => void;
  readonly headers?: Readonly<Record<string, string>>;
  readonly fetchImpl?: typeof fetch;
}

export interface McpStdioBridge {
  /** Resolves once stdin has closed and the bridge has cleaned up. */
  readonly done: Promise<void>;
  /** Stop forwarding and release the remote MCP session (idempotent). */
  close(): Promise<void>;
  readonly sessionId: () => string | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requestIds(message: unknown): Array<string | number> {
  const messages = Array.isArray(message) ? message : [message];
  const ids: Array<string | number> = [];
  for (const entry of messages) {
    if (!isRecord(entry) || !('id' in entry)) continue;
    const id = entry.id;
    if (typeof id === 'string' || typeof id === 'number') ids.push(id);
  }
  return ids;
}

async function readSse(
  stream: ReadableStream<Uint8Array>,
  onData: (data: string) => void,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];
  const dispatch = (): void => {
    if (dataLines.length === 0) return;
    const data = dataLines.join('\n');
    dataLines = [];
    if (data && data !== '[DONE]') onData(data);
  };
  const processLine = (line: string): void => {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') dataLines.push(value);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        processLine(buffer.slice(0, newline).replace(/\r$/, ''));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    }
    buffer += decoder.decode();
    if (buffer) processLine(buffer.replace(/\r$/, ''));
    dispatch();
  } finally {
    reader.releaseLock();
  }
}

function responseErrorMessage(status: number, body: string, url: string): string {
  let detail = body.trim();
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && isRecord(parsed.error) && typeof parsed.error.message === 'string') {
      detail = parsed.error.message;
    } else if (isRecord(parsed) && typeof parsed.error === 'string') {
      detail = parsed.error;
    } else if (isRecord(parsed) && typeof parsed.message === 'string') {
      detail = parsed.message;
    }
  } catch {
    // plain-text body; use as-is
  }
  detail = detail.slice(0, 500);
  if (status === 401) {
    return `OpenChatCut rejected the MCP token (HTTP 401) at ${url}. Set OPENCHATCUT_MCP_TOKEN to the token the app uses (or run occ mcp against the same profile/home as the app).${detail ? ` Server said: ${detail}` : ''}`;
  }
  return `OpenChatCut MCP request failed (HTTP ${status}) at ${url}${detail ? `: ${detail}` : ''}`;
}

export function startMcpStdioBridge(options: McpBridgeOptions): McpStdioBridge {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const customHeaders = options.headers ?? {};
  let sessionId: string | undefined;
  let protocolVersion: string | undefined;
  let closing = false;
  let cleanupStarted = false;
  let cleanupPromise: Promise<void> | null = null;
  let notificationAbort: AbortController | null = null;
  let notificationStarted = false;
  const requestAborts = new Set<AbortController>();
  const inflight = new Set<Promise<void>>();
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => { resolveDone = resolve; });
  const lines = createInterface({ input, crlfDelay: Infinity });

  const emit = (message: unknown): void => {
    if (closing) return;
    try {
      output.write(`${JSON.stringify(message)}\n`);
    } catch {
      // The client went away while a response was being delivered.
    }
  };

  const emitData = (data: string): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      log(`[occ mcp] ignoring non-JSON MCP event: ${data.slice(0, 200)}`);
      return;
    }
    if (Array.isArray(parsed)) {
      for (const entry of parsed) emit(entry);
    } else {
      emit(parsed);
    }
  };

  const headers = (includeSession: boolean): Record<string, string> => ({
    Authorization: `Bearer ${options.token}`,
    Accept: 'application/json, text/event-stream',
    'x-openchatcut-mcp-client': 'occ-cli',
    'x-openchatcut-mcp-surface': 'external',
    ...customHeaders,
    ...(includeSession && sessionId ? { 'mcp-session-id': sessionId } : {}),
    ...(protocolVersion ? { 'mcp-protocol-version': protocolVersion } : {}),
  });

  const deleteSession = async (id: string): Promise<void> => {
    try {
      await fetchImpl(options.url, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${options.token}`,
          'mcp-session-id': id,
          ...(protocolVersion ? { 'mcp-protocol-version': protocolVersion } : {}),
          ...customHeaders,
        },
        signal: AbortSignal.timeout(2_000),
      });
    } catch {
      // Best effort: the app may already have dropped the session.
    }
  };

  const startNotificationStream = (): void => {
    if (notificationStarted || closing) return;
    notificationStarted = true;
    void (async () => {
      let backoff = 250;
      while (!closing && sessionId) {
        if (!sessionId) return;
        const controller = new AbortController();
        notificationAbort = controller;
        let streamed = false;
        try {
          const response = await fetchImpl(options.url, {
            method: 'GET',
            headers: {
              ...headers(true),
              Accept: 'text/event-stream',
            },
            signal: controller.signal,
          });
          if (response.ok && (response.headers.get('content-type') ?? '').includes('text/event-stream')
            && response.body) {
            await readSse(response.body, (data) => {
              if (!closing) emitData(data);
            });
            streamed = true;
          } else {
            await response.body?.cancel().catch(() => undefined);
            if (response.status === 401 || response.status === 404 || response.status === 405) {
              notificationStarted = false;
              return;
            }
          }
        } catch {
          if (closing) return;
        } finally {
          if (notificationAbort === controller) notificationAbort = null;
        }
        if (closing) return;
        const delay = streamed ? 250 : backoff;
        backoff = streamed ? 250 : Math.min(backoff * 2, 5_000);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
      notificationStarted = false;
    })();
  };

  const forward = async (message: unknown): Promise<void> => {
    const initialize = (Array.isArray(message) ? message : [message]).some(
      (entry) => isRecord(entry) && entry.method === 'initialize',
    );
    if (initialize) {
      if (sessionId) {
        const previous = sessionId;
        sessionId = undefined;
        notificationAbort?.abort();
        void deleteSession(previous);
      }
      const params = (Array.isArray(message) ? message : [message])
        .find((entry) => isRecord(entry) && entry.method === 'initialize');
      if (isRecord(params) && isRecord(params.params) && typeof params.params.protocolVersion === 'string') {
        protocolVersion = params.params.protocolVersion;
      }
    }
    const controller = new AbortController();
    requestAborts.add(controller);
    try {
      const response = await fetchImpl(options.url, {
        method: 'POST',
        headers: {
          ...headers(!initialize),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(message),
        signal: controller.signal,
      });
      const issuedSession = response.headers.get('mcp-session-id');
      if (issuedSession) {
        sessionId = issuedSession;
        startNotificationStream();
      }
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        const text = responseErrorMessage(response.status, body, options.url);
        if (response.status === 404 && /session/i.test(body)) {
          sessionId = undefined;
          notificationAbort?.abort();
        }
        const ids = requestIds(message);
        if (ids.length) {
          for (const id of ids) {
            emit({ jsonrpc: '2.0', id, error: { code: -32001, message: text } });
          }
        } else {
          log(`[occ mcp] ${text}`);
        }
        return;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (response.status === 202 || response.status === 204 || !response.body) {
        await response.body?.cancel().catch(() => undefined);
        return;
      }
      if (contentType.includes('text/event-stream')) {
        await readSse(response.body, emitData);
        return;
      }
      const text = await response.text();
      if (!text.trim()) return;
      try {
        const parsed: unknown = JSON.parse(text);
        if (Array.isArray(parsed)) for (const entry of parsed) emit(entry);
        else emit(parsed);
      } catch {
        log(`[occ mcp] ignoring non-JSON MCP response: ${text.slice(0, 200)}`);
      }
    } catch (error) {
      if (closing) return;
      const text = `OpenChatCut MCP request failed: ${error instanceof Error ? error.message : String(error)}`;
      const ids = requestIds(message);
      if (ids.length) {
        for (const id of ids) {
          emit({ jsonrpc: '2.0', id, error: { code: -32001, message: text } });
        }
      } else {
        log(`[occ mcp] ${text}`);
      }
    } finally {
      requestAborts.delete(controller);
    }
  };

  const scheduleForward = (message: unknown): void => {
    const promise = forward(message).finally(() => { inflight.delete(promise); });
    inflight.add(promise);
  };

  lines.on('line', (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      emit({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    scheduleForward(parsed);
  });

  const finish = (): void => {
    lines.close();
    resolveDone();
  };

  const close = async (): Promise<void> => {
    if (cleanupPromise) return cleanupPromise;
    cleanupStarted = true;
    closing = true;
    notificationAbort?.abort();
    for (const controller of requestAborts) controller.abort();
    cleanupPromise = (async () => {
      await Promise.allSettled([...inflight]);
      lines.close();
      const id = sessionId;
      sessionId = undefined;
      if (id) await deleteSession(id);
      finish();
    })();
    return cleanupPromise;
  };

  lines.on('close', () => {
    if (!cleanupStarted) void close();
  });

  return {
    done,
    close,
    sessionId: () => sessionId,
  };
}
