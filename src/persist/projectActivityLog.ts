
import { kvGetFresh, kvSet } from './sharedKv';
import { loadChat } from './projectStore';
import { loadAgentRuntimeSidecar } from './agentRuntimeStore';

export interface ActivityEvent {
  id: string; at: number; category: 'editor' | 'error'; action: string; count?: number; detail?: string;
}
const LIMIT = 1000;
const pending = new Map<string, ActivityEvent[]>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const writes = new Map<string, Promise<void>>();
const key = (id: string) => 'activity-log:' + id;

export function diagnosticErrorDetail(value: unknown): string {
  const message = value instanceof Error ? value.message : typeof value === 'string' ? value : 'Unknown error';
  return String(redact(message)).replace(/https?:\/\/[^\s?]+\?[^\s]*/g, '[url]').slice(0, 500);
}

export function recordProjectActivity(projectId: string, event: Omit<ActivityEvent, 'id' | 'at'>): void {
  if (!projectId) return;
  const list = pending.get(projectId) ?? [];
  list.push({ ...event, id: crypto.randomUUID(), at: Date.now() });
  pending.set(projectId, list.slice(-LIMIT));
  if (!timers.has(projectId)) timers.set(projectId, setTimeout(() => {
    timers.delete(projectId); void flushProjectActivity(projectId).catch(() => {});
  }, 1500));
}

export async function flushProjectActivity(projectId: string): Promise<void> {
  const timer = timers.get(projectId);
  if (timer) { clearTimeout(timer); timers.delete(projectId); }
  const batch = pending.get(projectId) ?? [];
  pending.delete(projectId);
  if (!batch.length) { await writes.get(projectId); return; }
  const previous = writes.get(projectId) ?? Promise.resolve();
  const write = previous.catch(() => {}).then(async () => {
    const stored = await kvGetFresh<ActivityEvent[]>(key(projectId));
    const merged = [...(Array.isArray(stored) ? stored : []), ...batch].slice(-LIMIT);
    await kvSet(key(projectId), merged);
  });
  writes.set(projectId, write);
  try { await write; } catch (error) {
    pending.set(projectId, [...batch, ...(pending.get(projectId) ?? [])].slice(-LIMIT));
    throw error;
  } finally { if (writes.get(projectId) === write) writes.delete(projectId); }
}

function redact(value: unknown): unknown {
  if (typeof value === 'string') return value
    .replace(/\b(?:sk|sk-or-v1|gsk|hf)-[A-Za-z0-9_-]{12,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]');
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) =>
    [k, /password|secret|token|api.?key|authorization|cookie/i.test(k) ? '[redacted]' : redact(v)]));
  return value;
}

/** Explicit user-initiated export. Includes the saved chat and run metadata, never provider credentials. */
export async function exportProjectDiagnostics(projectId: string): Promise<void> {
  await flushProjectActivity(projectId);
  const [activity, chat, runtime] = await Promise.all([
    kvGetFresh<ActivityEvent[]>(key(projectId)), loadChat(projectId), loadAgentRuntimeSidecar(projectId),
  ]);
  const report = redact({
    version: 1, projectId, exportedAt: new Date().toISOString(),
    activity: activity ?? [], chat: chat?.messages ?? [],
    runs: runtime.runs.map(({ runId, status, modelId, provider, createdAt, updatedAt, events, finalSummary }) =>
      ({ runId, status, modelId, provider, createdAt, updatedAt, events, finalSummary })),
  });
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'diagnostics-' + projectId + '.json';
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
