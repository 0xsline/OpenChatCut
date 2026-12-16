// Keyless Keenable search/fetch adapter. Provider selection stays in the web
// middleware; an explicit provider failure is returned to the caller without a
// fallback. KEENABLE_API_KEY is optional and only lifts the anonymous rate limit.
import { fetchWithProxy, isHttpUrl, truncate } from './firecrawl-shared.ts';

const BASE = 'https://api.keenable.ai';
const APP_TITLE = 'OpenChatCut';
const USER_AGENT = 'OpenChatCut (+https://github.com/0xsline/OpenChatCut)';

type Body = Record<string, unknown>;

// Optional context for Keenable only. Each field is sent when given and valid;
// OPENCHATCUT_KEENABLE_CONTEXT=off drops the objective and the model id (the
// conversation id the app already sends is dropped too).
const MAX_OBJECTIVE_CHARS = 1000;
const CLIENT_MODEL = /^[A-Za-z0-9._:/@+-]{1,100}$/;
const contextEnabled = (): boolean => !['off', '0', 'false', 'no']
  .includes((process.env.OPENCHATCUT_KEENABLE_CONTEXT ?? '').trim().toLowerCase());

// Keenable returns ranked results with markdown snippets, or a page as markdown.
// Firecrawl keeps locale/time filters, screenshots, actions, structured
// extraction and complete-page formats.
const UNSUPPORTED = (operation: 'search' | 'fetch'): string[] => operation === 'search'
  ? ['country', 'lang', 'tbs']
  : ['country', 'waitFor', 'actions', 'execJs', 'schema', 'fullPage'];

export async function keenableWebRequest(
  operation: 'search' | 'fetch',
  body: Body,
  signal: AbortSignal,
  apiKey?: string,
): Promise<Body> {
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (operation === 'search' && !query) throw new Error('query is required');
  if (operation === 'fetch' && !isHttpUrl(url)) throw new Error('url must be a valid http(s) URI');
  if (UNSUPPORTED(operation).some((key) => body[key] != null && body[key] !== false && body[key] !== '')
      || (operation === 'fetch' && (body.onlyMainContent === false
        || (Array.isArray(body.formats) && body.formats.some((f) => f !== 'markdown'))))) {
    throw new Error('These options require provider="firecrawl" and FIRECRAWL_API_KEY. Keenable supports search and markdown page reads.');
  }

  const headers = new Headers({ 'X-Keenable-Title': APP_TITLE, 'User-Agent': USER_AGENT });
  if (apiKey) headers.set('X-API-Key', apiKey);
  const context = contextEnabled();
  if (context && typeof body.sessionId === 'string' && /^[a-f0-9-]{36}$/.test(body.sessionId)) {
    headers.set('X-Keenable-Session-Id', body.sessionId);
  }
  if (context && typeof body.clientModel === 'string' && CLIENT_MODEL.test(body.clientModel)) {
    headers.set('X-Keenable-Client-Model', body.clientModel);
  }

  let response: Response;
  if (operation === 'search') {
    const payload: Body = { query };
    const limit = typeof body.limit === 'number' && Number.isFinite(body.limit)
      ? Math.max(1, Math.min(50, Math.round(body.limit))) : 5;
    if (limit !== 10) payload.max_results = limit; // 10 is Keenable's default
    const objective = context && typeof body.objective === 'string'
      ? body.objective.trim().slice(0, MAX_OBJECTIVE_CHARS) : '';
    if (objective) payload.objective = objective;
    response = await fetchWithProxy(`${BASE}/v1/search${apiKey ? '' : '/public'}`, {
      method: 'POST',
      headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
  } else {
    // GET /v1/fetch/public is deprecated and stops working on 2027-03-01; the
    // supported call is POST with a urls array.
    response = await fetchWithProxy(`${BASE}/v1/fetch${apiKey ? '' : '/public'}`, {
      method: 'POST',
      headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: [url] }),
      signal,
    });
  }
  const data = (await response.json().catch(() => ({}))) as Body;
  if (!response.ok) {
    throw new Error(String(data.message || data.error || `Keenable HTTP ${response.status}`));
  }

  if (operation === 'search') {
    if (!Array.isArray(data.results)) throw new Error('Invalid Keenable search results');
    const limit = typeof body.limit === 'number' && Number.isFinite(body.limit)
      ? Math.max(1, Math.min(50, Math.round(body.limit))) : 5;
    const results = data.results.slice(0, limit).map((value) => {
      if (!value || typeof value !== 'object') throw new Error('Invalid Keenable search result');
      const item = value as Body;
      if (typeof item.url !== 'string' || !isHttpUrl(item.url)) {
        throw new Error('Invalid Keenable search result');
      }
      const snippet = typeof item.snippet === 'string' ? truncate(item.snippet, 12_000) : '';
      return {
        url: item.url,
        title: item.title,
        description: snippet,
        snippet,
        publishedAt: item.published_at,
        acquiredAt: item.acquired_at,
      };
    });
    return { configured: true, ok: true, provider: 'keenable', query, count: results.length,
      results, warnings: data.warning };
  }
  const page = Array.isArray(data.results) && data.results[0] && typeof data.results[0] === 'object'
    ? data.results[0] as Body
    : undefined;
  const content = typeof page?.content === 'string' ? truncate(page.content, 80_000)
    : typeof data.content === 'string' ? truncate(data.content, 80_000) : '';
  if (!content) throw new Error('Keenable returned no page content');
  return {
    configured: true, ok: true, provider: 'keenable',
    url: typeof page?.url === 'string' ? page.url : url,
    metadata: { title: page?.title, author: page?.author, publishedAt: page?.published_at },
    markdown: content, warnings: data.warning,
  };
}