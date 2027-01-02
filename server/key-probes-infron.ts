import { fetchWithProxy } from './key-probe-fetch.ts';

// The catalog contains both "text" and "Text" for the same modality.
function supportsText(modalities: unknown): boolean {
  return Array.isArray(modalities) && modalities.some((item) => typeof item === 'string' && item.toLowerCase() === 'text');
}

// Only called for the default Infron endpoint. /models is public, so authenticate
// with a read-only account request before returning any model suggestions.
export async function probeInfronCatalog(root: string, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  const options = { signal, redirect: 'error', cache: 'no-store' } as const;
  const check = await fetchWithProxy('https://api.onerouter.pro/v1/balance', {
    ...options, headers,
  });
  // Do not expose the account name, balance or raw error body in probe results.
  if (!check.ok) {
    await check.body?.cancel();
    return new Response(null, { status: check.status });
  }
  const account = await check.json().catch(() => null) as { credit_balance?: unknown } | null;
  if (!Number.isFinite(account?.credit_balance)) return new Response(null, { status: 502 });

  const catalog = await fetchWithProxy(`${root}/models`, options).catch(() => null);
  const body = catalog?.ok ? await catalog.json().catch(() => null) as { data?: unknown } | null : null;
  const data = Array.isArray(body?.data) ? body.data.filter((row) =>
    row?.category_type === 'LLM' && row.deprecated === false && row.is_display_only === false
    && Array.isArray(row.supported_endpoint_types) && row.supported_endpoint_types.includes('openai')
    && supportsText(row.input_modalities) && supportsText(row.output_modalities)
  ) : [];
  return Response.json({ data });
}
