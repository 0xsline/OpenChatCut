import { fetchWithProxy, isHttpUrl, truncate } from './firecrawl-shared.ts';

type Body = Record<string, unknown>;

export async function contextDevSearch(
  body: Body,
  signal: AbortSignal,
  key?: string,
  domains?: string,
): Promise<Body> {
  const apiKey = key?.trim();
  if (!apiKey) return { configured: false, provider: 'contextdev', error: 'CONTEXT_DEV_API_KEY is not set.' };
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (!query || query.length > 500) throw new Error('Context.dev requires a query of 1–500 characters.');
  if (body.country || body.lang || body.tbs) throw new Error('Context.dev does not support country, lang or tbs.');
  const limit = typeof body.limit === 'number' && Number.isFinite(body.limit)
    ? Math.max(1, Math.min(20, Math.round(body.limit))) : 5;
  const hosts = domains?.trim() ? domains.toLowerCase().split(',').map((host) => host.trim()) : [];
  if (hosts.length > 100 || hosts.some((host) => !/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/.test(host))) {
    throw new Error('CONTEXT_DEV_DOMAINS accepts up to 100 comma-separated hostnames.');
  }
  const index = hosts.length ? { id: 'web', includeDomains: hosts } : { id: 'web' };
  let data: unknown;
  try {
    signal.throwIfAborted();
    const response = await fetchWithProxy('https://api.context.dev/v1/search', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'OpenChatCut (+https://github.com/0xsline/OpenChatCut)',
      },
      body: JSON.stringify({ query, limit, index }),
      redirect: 'error',
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { configured: true, ok: false, error: `Context.dev search returned HTTP ${response.status}` };
    }
    data = await response.json();
  } catch {
    // The route logs and returns thrown messages. Never include transport or response details.
    throw new Error(signal.aborted ? 'Context.dev search cancelled.' : 'Context.dev search failed.');
  }
  if (!data || typeof data !== 'object' || !('results' in data) || !Array.isArray(data.results)) {
    throw new Error('Invalid Context.dev search response.');
  }
  const results = [];
  for (const item of data.results) {
    if (typeof item?.url !== 'string' || !isHttpUrl(item.url)) continue;
    const url = new URL(item.url);
    if (url.username || url.password) continue;
    if (hosts.length && !hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) continue;
    const result = {
      url: url.href,
      title: typeof item.title === 'string' ? truncate(item.title, 500) : url.hostname,
      description: typeof item.description === 'string' ? truncate(item.description, 1200) : '',
      publishedAt: typeof item.published_at === 'string' && item.published_at.length <= 64 ? item.published_at : undefined,
    };
    if (Object.values(result).some((value) => value?.includes(apiKey))) continue;
    results.push(result);
    if (results.length >= limit) break;
  }
  return { configured: true, ok: true, provider: 'contextdev', query, count: results.length, results };
}
