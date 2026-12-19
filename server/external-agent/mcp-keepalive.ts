export const DEFAULT_MCP_SSE_KEEP_ALIVE_MS = 15_000;

let overrideSseKeepAliveMs: number | null = null;

export function resolveMcpSseKeepAliveMs(
  raw = process.env.OPENCHATCUT_MCP_SSE_KEEPALIVE_MS,
): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_MCP_SSE_KEEP_ALIVE_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_MCP_SSE_KEEP_ALIVE_MS;
  if (parsed < 1) return 0;
  return Math.floor(parsed);
}

export function currentMcpSseKeepAliveMs(): number {
  return overrideSseKeepAliveMs ?? resolveMcpSseKeepAliveMs();
}

export function setMcpSseKeepAliveMsForTest(ms: number | null): void {
  if (ms === null) {
    overrideSseKeepAliveMs = null;
    return;
  }
  overrideSseKeepAliveMs = Number.isFinite(ms) && ms >= 1 ? Math.floor(ms) : 0;
}
