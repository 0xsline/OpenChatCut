import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const CACHE_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

export interface OpenRouterCatalogEntry {
  id: string;
  name: string;
  provider: string;
  promptPrice: string;
  completionPrice: string;
  contextLength: number | null;
  supportsTools: boolean;
  supportsImages: boolean;
}

let cached: { expiresAt: number; models: OpenRouterCatalogEntry[] } | null = null;
let pending: Promise<OpenRouterCatalogEntry[]> | null = null;

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
  res.end(JSON.stringify(body));
}

function nonNegativeNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

async function fetchModels(): Promise<OpenRouterCatalogEntry[]> {
  if (cached && cached.expiresAt > Date.now()) return cached.models;
  if (pending) return pending;
  pending = (async () => {
    const response = await fetch(OPENROUTER_MODELS_URL, {
      headers: { Accept: 'application/json', 'User-Agent': 'OpenChatCut model catalog' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`OpenRouter model catalog returned HTTP ${response.status}`);
    const body = await response.json() as { data?: unknown };
    if (!Array.isArray(body.data)) throw new Error('OpenRouter model catalog response is invalid');
    const models = body.data.flatMap((raw): OpenRouterCatalogEntry[] => {
      if (!raw || typeof raw !== 'object') return [];
      const model = raw as Record<string, any>;
      if (typeof model.id !== 'string' || !model.id.trim()) return [];
      const modalities = model.architecture?.input_modalities;
      const params = Array.isArray(model.supported_parameters) ? model.supported_parameters : [];
      const provider = model.id.split('/')[0] || 'OpenRouter';
      return [{
        id: model.id.slice(0, 300),
        name: typeof model.name === 'string' && model.name.trim() ? model.name.slice(0, 300) : model.id.slice(0, 300),
        provider: provider.slice(0, 100),
        promptPrice: String(model.pricing?.prompt ?? ''),
        completionPrice: String(model.pricing?.completion ?? ''),
        contextLength: nonNegativeNumber(model.context_length),
        supportsTools: params.includes('tools'),
        supportsImages: Array.isArray(modalities) && modalities.includes('image'),
      }];
    });
    models.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    cached = { expiresAt: Date.now() + CACHE_MS, models };
    return models;
  })();
  try { return await pending; }
  finally { pending = null; }
}

export function openRouterModelsPlugin(): Plugin {
  return {
    name: 'openchatcut-openrouter-model-catalog',
    configureServer(server) {
      server.middlewares.use('/api/openrouter/models', async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== 'GET') { json(res, 405, { error: 'method_not_allowed' }); return; }
        try {
          const models = await fetchModels();
          json(res, 200, { models, count: models.length, fetchedAt: new Date().toISOString() });
        } catch (error) {
          if (cached?.models.length) {
            json(res, 200, { models: cached.models, count: cached.models.length, stale: true });
            return;
          }
          const message = error instanceof Error ? error.message : 'OpenRouter model catalog unavailable';
          json(res, 502, { error: message.slice(0, 180) });
        }
      });
    },
  };
}