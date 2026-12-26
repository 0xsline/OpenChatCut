// Firecrawl plugin entry point: binds each /api/firecrawl/* route to its
// handler and turns a thrown error into the configured/ok/error envelope the
// client expects. Transport helpers live in firecrawl-shared.ts and the
// handlers in firecrawl-scrape.ts / firecrawl-crawl.ts; the exports callers
// already import from this module are re-exported below.

import type { Plugin } from 'vite';
import { parallelWebRequest } from './parallel-search.ts';
import { keenableWebRequest } from './keenable-search.ts';
import { contextDevSearch } from './contextdev-search.ts';
import type { FirecrawlPluginOptions } from './firecrawl-shared.ts';
import { notConfigured, readJsonBody, sendJson } from './firecrawl-shared.ts';
import {
  handleScrape, handleSearch, handleMap,
} from './firecrawl-scrape.ts';
import {
  handleCrawl, handleBatchScrape,
} from './firecrawl-crawl.ts';

export type { FirecrawlPluginOptions } from './firecrawl-shared.ts';
export { buildActions, saveScreenshot, wrapExecJs } from './firecrawl-shared.ts';

export function firecrawlPlugin(options: FirecrawlPluginOptions): Plugin {
  return {
    name: 'openchatcut-firecrawl',
    configureServer(server) {
      const log = (m: string) => server.config.logger.info(m);
      const key = options.apiKey;
      // Only a saved setting can opt into a non-default provider.
      const providers = ['parallel', 'keenable', 'firecrawl', 'contextdev'];
      const providerFor = (body: Record<string, unknown>, operation: 'search' | 'fetch'): string => {
        const setting = options.searchProvider;
        if (setting === 'disabled') throw new Error('Web search and page reading are disabled.');
        if (setting && !providers.includes(setting)) {
          throw new Error('WEB_SEARCH_PROVIDER must be parallel, keenable, contextdev, firecrawl or disabled.');
        }
        const requested = body.provider;
        if (setting === 'contextdev' && operation === 'search' && requested !== undefined && requested !== setting) {
          throw new Error('Do not override the configured Context.dev search provider.');
        }
        if (requested === 'contextdev' && setting !== 'contextdev') {
          throw new Error('Context.dev is not enabled. Set WEB_SEARCH_PROVIDER=contextdev in Settings.');
        }
        if (requested !== undefined && (typeof requested !== 'string' || !providers.includes(requested))) {
          throw new Error('provider must be parallel, keenable, contextdev or firecrawl.');
        }
        if (requested === 'parallel' && setting !== 'parallel') {
          throw new Error('Parallel is not enabled. The user can set WEB_SEARCH_PROVIDER=parallel to use it.');
        }
        if (requested === 'keenable' && setting !== 'keenable') {
          throw new Error('Keenable is not enabled. The user can set WEB_SEARCH_PROVIDER=keenable to use it.');
        }
        return String(requested || setting || 'firecrawl');
      };
      const basic = async (
        res: import('node:http').ServerResponse,
        provider: string,
        operation: 'search' | 'fetch',
        body: Record<string, unknown>,
      ) => {
        if (provider === 'contextdev' && operation === 'fetch') {
          throw new Error('Context.dev is search-only. Page reads require provider="firecrawl" and FIRECRAWL_API_KEY.');
        }
        const abort = new AbortController();
        const cancel = () => { if (!res.writableEnded) abort.abort(); };
        res.on('close', cancel);
        const timeoutMs = operation === 'fetch' && typeof body.timeout === 'number' && Number.isFinite(body.timeout)
          ? Math.max(1, Math.min(60_000, Math.round(body.timeout))) : 45_000;
        const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(timeoutMs)]);
        try {
          const result = provider === 'contextdev'
            ? await contextDevSearch(body, signal, options.contextDevApiKey, options.contextDevDomains)
            : provider === 'keenable'
              ? await keenableWebRequest(operation, body, signal, options.keenableApiKey)
              : await parallelWebRequest(operation, body, signal);
          sendJson(res, 200, result);
        } finally {
          res.off('close', cancel);
        }
      };

      server.middlewares.use('/api/web-browser', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed — use POST' });
          return;
        }
        try {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const provider = providerFor(body, 'fetch');
          if (provider !== 'firecrawl') return await basic(res, provider, 'fetch', body);
          if (notConfigured(res, options.apiKey)) return;
          await handleScrape(options.apiKey, body, res, log);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[web-browser] ${message}`);
          sendJson(res, 200, { configured: true, ok: false, error: message });
        }
      });

      server.middlewares.use('/api/firecrawl/search', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed — use POST' });
          return;
        }
        try {
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          const provider = providerFor(body, 'search');
          if (provider !== 'firecrawl') return await basic(res, provider, 'search', body);
          if (notConfigured(res, options.apiKey)) return;
          await handleSearch(options.apiKey, body, res);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[firecrawl/search] ${message}`);
          sendJson(res, 200, { configured: true, ok: false, error: message });
        }
      });

      server.middlewares.use('/api/firecrawl/map', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed — use POST' });
          return;
        }
        try {
          if (notConfigured(res, key)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          await handleMap(key, body, res);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[firecrawl/map] ${message}`);
          sendJson(res, 200, { configured: true, ok: false, error: message });
        }
      });

      server.middlewares.use('/api/firecrawl/crawl', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed — use POST' });
          return;
        }
        try {
          if (notConfigured(res, key)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          await handleCrawl(key, body, res, log);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[firecrawl/crawl] ${message}`);
          sendJson(res, 200, { configured: true, ok: false, error: message });
        }
      });

      server.middlewares.use('/api/firecrawl/batch', async (req, res) => {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method not allowed — use POST' });
          return;
        }
        try {
          if (notConfigured(res, key)) return;
          const body = (await readJsonBody(req)) as Record<string, unknown>;
          await handleBatchScrape(key, body, res, log);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[firecrawl/batch] ${message}`);
          sendJson(res, 200, { configured: true, ok: false, error: message });
        }
      });
    },
  };
}
