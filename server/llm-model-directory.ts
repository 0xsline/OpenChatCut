import { isChatModelId } from '../shared/chat-model-id.ts';

// Provider cursors are opaque. Never forward the saved key to a URL from a response.
type Page = {
  data?: unknown[];
  models?: unknown[];
  has_more?: boolean;
  last_id?: string;
  nextPageToken?: string;
};

export async function readModelPages(
  endpoint: string, protocol: string, request: (url: string) => Promise<Response>,
): Promise<Response> {
  let url = endpoint;
  const seen = new Set<string>();
  const rows: unknown[] = [];
  for (;;) {
    const response = await request(url);
    if (!response.ok || (protocol !== 'google' && protocol !== 'anthropic')) return response;
    const page: Page = await response.json();
    const entries = page.models ?? page.data;
    if (!Array.isArray(entries)) throw new Error('Missing model directory');
    rows.push(...entries);
    const google = protocol === 'google';
    const token = google ? page.nextPageToken : page.has_more ? page.last_id : undefined;
    if (!token && (google || !page.has_more)) return Response.json({ data: rows });
    if (typeof token !== 'string' || !token || seen.has(token) || seen.size >= 31) {
      throw new Error('Invalid model directory cursor');
    }
    seen.add(token);
    const next = new URL(endpoint);
    next.searchParams.set(google ? 'pageToken' : 'after_id', token);
    url = next.href;
  }
}

interface ChatRow {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  supportedGenerationMethods?: unknown;
  architecture?: { output_modalities?: unknown };
}

export function parseChatModels(text: string, google: boolean): string[] {
  try {
    const page: Page = JSON.parse(text);
    const rows = Array.isArray(page.data) ? page.data : page.models;
    if (!Array.isArray(rows)) return [];
    const ids = new Set<string>();
    for (const row of rows as Array<ChatRow | null>) {
      if (!row) continue;
      const methods = row.supportedGenerationMethods;
      const outputs = row.architecture?.output_modalities;
      if (Array.isArray(methods) && !methods.includes('generateContent')) continue;
      if (Array.isArray(outputs) && !outputs.includes('text')) continue;
      if (typeof row.type === 'string' && ['embedding', 'audio', 'image', 'video'].includes(row.type)) continue;
      const raw = typeof row.id === 'string' ? row.id : row.name;
      if (typeof raw !== 'string') continue;
      const id = google ? raw.trim().replace(/^models\//, '') : raw.trim();
      if (isChatModelId(id)) ids.add(id);
    }
    return [...ids].sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}
