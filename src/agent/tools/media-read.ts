import { prepareBrowserRenderSnapshots, type BrowserRenderSnapshotInput } from './renderSnapshotMedia';

// The renderer holds the payload for this one pending Codex call. Only the
// timing receipt travels through the editor and tool recovery log.
export async function prepareCodexMedia(key: string, targetName: string, source: Record<string, unknown>, draft?: BrowserRenderSnapshotInput) {
  const prepared = draft && await prepareBrowserRenderSnapshots(draft);
  try {
    const response = await fetch('/api/codex/media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(220_000),
      body: JSON.stringify({ key, ...source, state: prepared?.state, project: prepared?.project, timelineId: draft?.timelineId }),
    });
    return { ...await response.json() as Record<string, unknown>, targetName };
  } catch {
    return { error: 'Media request failed. Retry a shorter interval.' };
  } finally {
    await prepared?.cleanup();
  }
}
