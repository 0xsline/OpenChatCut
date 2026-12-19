import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import editorCss from './index.css?inline';
import { ensureLocaleDict, getLocale, prefetchLocaleDicts } from './i18n/locale';
import { loadProjectFonts } from './fonts/googleFonts';
import { hydratePlugins } from './plugins/store';
import { initSkins } from './skins';

const API_ORIGIN = 'https://edit.baobaooo.com';
const API_PATHS = ['/api/', '/llm', '/e2b', '/generate', '/render', '/export', '/upload', '/media', '/assemblyai', '/agent-runs', '/jobs', '/skills'];
let cssNode: HTMLStyleElement | null = null;
let cssLink: HTMLLinkElement | null = null;
let mediaObserver: MutationObserver | null = null;
const mounted = new Map<HTMLElement, { root: Root; restoreFetch: () => void; previousEmbeddedMode?: boolean }>();

function installApiBridge(token: string): () => void {
  const originalFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const request = input instanceof Request ? input : undefined;
      const sourceUrl = new URL(request ? request.url : String(input), window.location.href);
      if (sourceUrl.origin !== window.location.origin) return originalFetch(input, init);
      const isApi = API_PATHS.some((prefix) => sourceUrl.pathname.startsWith(prefix));
      if (!isApi) return originalFetch(input, init);
      const apiUrl = new URL(API_ORIGIN);
      sourceUrl.protocol = apiUrl.protocol;
      sourceUrl.host = apiUrl.host;
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const headers = new Headers(request?.headers);
      new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (method !== 'GET' && method !== 'HEAD') headers.set('x-bao-tenant-request', '1');
      const target = request ? new Request(sourceUrl, request) : sourceUrl;
      return originalFetch(target, { ...init, headers, credentials: 'include' });
    } catch { return originalFetch(input, init); }
  }) as typeof window.fetch;
  return () => { window.fetch = originalFetch; };
}

function installMediaBridge(): void {
  if (mediaObserver) return;
  const rewrite = (element: Element) => {
    if (!(element instanceof HTMLMediaElement) && !(element instanceof HTMLImageElement) && !(element instanceof HTMLSourceElement)) return;
    const value = element.getAttribute('src');
    if (!value || !value.startsWith('/media/')) return;
    element.crossOrigin = 'use-credentials';
    element.setAttribute('src', API_ORIGIN + value);
  };
  mediaObserver = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target instanceof Element) rewrite(record.target);
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        rewrite(node);
        node.querySelectorAll('img,video,audio,source').forEach(rewrite);
      }
    }
  });
  mediaObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  document.querySelectorAll('img,video,audio,source').forEach(rewrite);
}

function installCss(): void {
  if (cssNode) return;
  const style = document.createElement('style');
  style.dataset.openchatcutEmbed = 'true';
  style.textContent = editorCss.split('url(/').join('url(' + API_ORIGIN + '/');
  document.head.appendChild(style);
  cssNode = style;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = API_ORIGIN + '/embed/openchatcut.css';
  link.crossOrigin = 'anonymous';
  link.dataset.openchatcutEmbed = 'true';
  document.head.appendChild(link);
  cssLink = link;
}

export async function mount(container: HTMLElement, token: string): Promise<() => void> {
  if (mounted.has(container)) return () => unmount(container);
  installCss();
  installMediaBridge();
  const embedWindow = window as Window & { __OPENCHATCUT_EMBEDDED__?: boolean };
  const previousEmbeddedMode = embedWindow.__OPENCHATCUT_EMBEDDED__;
  embedWindow.__OPENCHATCUT_EMBEDDED__ = true;
  initSkins();
  loadProjectFonts();
  const restoreFetch = installApiBridge(token);
  // Start the locale download alongside the app chunks: serial loading made
  // opening the embedded editor wait for both network waterfalls in turn.
  const localeReady = ensureLocaleDict(getLocale()).catch(() => undefined);
  try {
    const embeddedRoute = window.localStorage.getItem('cc.embedRoute') ?? '';
    if (embeddedRoute.startsWith('#/editor/') || window.localStorage.getItem('cc.lastProjectId')) {
      // Resume the last editor in parallel with the app shell and locale.
      void import('./Editor').catch(() => undefined);
    }
  } catch { /* Stored editor navigation is optional. */ }
  const [appModule, sessionModule] = await Promise.all([
    import('./App'),
    import('./baoStudioSession'),
    localeReady,
  ]);
  const App = appModule.default;
  sessionModule.setBaoStudioToken(token);
  void hydratePlugins().catch(() => undefined);
  const root = createRoot(container);
  root.render(<StrictMode><App /></StrictMode>);
  mounted.set(container, { root, restoreFetch, previousEmbeddedMode });
  if (typeof requestIdleCallback === 'function') requestIdleCallback(prefetchLocaleDicts);
  return () => unmount(container);
}

export function unmount(container: HTMLElement): void {
  const entry = mounted.get(container);
  if (!entry) return;
  entry.root.unmount();
  entry.restoreFetch();
  mounted.delete(container);
  if (!mounted.size) (window as Window & { __OPENCHATCUT_EMBEDDED__?: boolean }).__OPENCHATCUT_EMBEDDED__ = entry.previousEmbeddedMode;
  if (!mounted.size && cssNode) { cssNode.remove(); cssNode = null; cssLink?.remove(); cssLink = null; mediaObserver?.disconnect(); mediaObserver = null; }
}
