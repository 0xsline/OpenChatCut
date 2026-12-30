export const itSettingsWeb: Record<string, string> = {
  '网页抓取': 'Acquisizione web',
  '网页搜索提供商': 'Provider di ricerca web',
  'Parallel 免 Key 即可搜索网页；Firecrawl 需要 API Key。停用后 web_search / web_browser 直接报错。留空等同 Firecrawl。':
    'Parallel cerca sul web senza chiave; Firecrawl richiede la sua API key. Se disattivato, web_search / web_browser falliscono subito. Lasciato vuoto equivale a Firecrawl.',
  '默认（Firecrawl，需 Key）': 'Predefinito (Firecrawl, richiede chiave)',
  'Firecrawl（需 Key）': 'Firecrawl (richiede chiave)',
  'Parallel（免 Key）': 'Parallel (nessuna chiave)',
  'Keenable（免 Key）': 'Keenable (nessuna chiave)',
  'Context.dev（仅搜索，需 Key）': 'Context.dev (solo ricerca, richiede chiave)',
  '来源域名（可选，逗号分隔）': 'Domini delle fonti (facoltativi, separati da virgole)',
  '选择 Context.dev 后，web_search 将查询、数量和可选的来源域名发送至 Context.dev，返回标题、链接、摘要和可用的发布日期。最多 100 个域名，包含子域名，留空不限。网页阅读需显式选择 Firecrawl。':
    'Se selezionato, web_search invia la query, il numero di risultati e i domini facoltativi a Context.dev e restituisce titoli, link, estratti e le date di pubblicazione disponibili. Inserisci fino a 100 domini, inclusi i sottodomini, oppure lascia il campo vuoto per ricerche senza restrizioni. Per leggere le pagine seleziona esplicitamente Firecrawl.',
  '停用网页搜索': 'Disattiva ricerca web',
};
