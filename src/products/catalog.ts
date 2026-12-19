export type Point = { id: string; text: string; benefit: string; proof: string; verified: boolean };
export type Photo = { name: string; data: string };
export type Product = {
  id: string; revision: number; updated: number;
  name: string; sku: string; brand: string; audience: string; details: string;
  price: string; until: string; avoid: string; action: string;
  points: Point[]; bundles: { name: string; ids: string[] }[]; photos: Photo[];
};
export type Selection = { product: Product; ids: string[]; today: string; withPrice: boolean; zh: boolean };
export type Seed = Partial<Pick<Product, 'name' | 'price'>> & { points?: string; images?: File[] };
export const limits = { name: 100, sku: 64, brand: 80, audience: 120, details: 350, price: 60, until: 10, avoid: 260, action: 120 };
export const maxPhotos = 6;
export const maxBytes = 6 * 1024 * 1024;
export const begin = '【Product brief】';
export const finish = '【/Product brief】';

export function todayLocal(): string {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

export function pointLines(text: string) {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

export function newPoint(text = ''): Point {
  return { id: crypto.randomUUID(), text, benefit: '', proof: '', verified: false };
}
export function draftProduct(seed?: Seed): Product {
  return {
    id: crypto.randomUUID(), revision: 0, updated: 0,
    name: seed?.name ?? '', sku: '', brand: '', audience: '', details: '', price: seed?.price ?? '',
    until: '', avoid: '', action: '', photos: [], bundles: [],
    points: (seed?.points ?? '').split(/\r?\n/).map(v => v.trim()).filter(Boolean).map(newPoint),
  };
}

export function cloneVariant(item: Product): Product {
  return { ...item, id: crypto.randomUUID(), revision: 0, updated: 0, sku: '', price: '', until: '',
    points: item.points.map(p => ({ ...p, verified: false })) };
}

export function updatePoint({ point, patch }: { point: Point; patch: Partial<Omit<Point, 'id'>> }): Point {
  return { ...point, ...patch, verified: patch.verified ?? false };
}

function clean({ value, max }: { value: unknown; max: number }) {
  if (typeof value !== 'string' || value.length > max || value.includes(begin) || value.includes(finish) ||
    Array.from(value).some(c => c.charCodeAt(0) < 32 && !'\t\n\r'.includes(c))) throw Error('invalid');
  return value.trim();
}

/** Reconstruct a closed record at the import and write boundaries. No paths, HTML or external image URLs. */
export function prepareProduct(raw: Product): Product {
  if (!raw || typeof raw.id !== 'string' || !/^[\w-]{1,80}$/.test(raw.id) || !Number.isSafeInteger(raw.revision) || raw.revision < 0 ||
      !Array.isArray(raw.points) || raw.points.length > 30 || !Array.isArray(raw.bundles) || raw.bundles.length > 20 ||
      !Array.isArray(raw.photos) || raw.photos.length > maxPhotos) throw Error('invalid');
  const record = draftProduct();
  record.id = raw.id;
  record.revision = raw.revision;
  record.updated = Number.isFinite(raw.updated) ? raw.updated : 0;
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) record[key] = clean({ value: raw[key], max: limits[key] });
  if (!record.name) throw Error('name');
  if (record.until && (!/^\d{4}-\d{2}-\d{2}$/.test(record.until) || !Number.isFinite(Date.parse(record.until)) ||
      new Date(record.until).toISOString().slice(0, 10) !== record.until)) throw Error('date');
  const ids = new Set<string>();
  const claims = new Set<string>();
  for (const row of raw.points) {
    const text = clean({ value: row.text, max: 150 });
    const key = text.toLowerCase().replace(/\s+/g, '');
    if (!text || claims.has(key) || typeof row.id !== 'string' || !/^[\w-]{1,80}$/.test(row.id) || ids.has(row.id)) throw Error('point');
    claims.add(key);
    ids.add(row.id);
    record.points.push({ id: row.id, text, verified: row.verified === true,
      proof: clean({ value: row.proof, max: 200 }), benefit: clean({ value: row.benefit, max: 150 }) });
  }
  for (const group of raw.bundles) {
    const name = clean({ value: group.name, max: 36 });
    if (!name || !Array.isArray(group.ids) || group.ids.length > 30 || record.bundles.some(b => b.name === name)) throw Error('invalid');
    const valid = [...new Set<string>(group.ids.filter((id: string) => ids.has(id)))];
    if (valid.length) record.bundles.push({ name, ids: valid });
  }
  let total = 0;
  for (const photo of raw.photos) {
    if (typeof photo.data !== 'string' || photo.data.length > maxBytes * 4 / 3 + 64 ||
        !/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/|webp;base64,UklGR)/.test(photo.data)) throw Error('photo');
    const binary = atob(photo.data.slice(photo.data.indexOf(',') + 1));
    if (binary.length < 12 || (binary.startsWith('RIFF') && binary.slice(8, 12) !== 'WEBP')) throw Error('photo');
    total += binary.length;
    if (total > maxBytes) throw Error('photo');
    const ext = photo.data.startsWith('data:image/jpeg') ? 'jpg' : photo.data.startsWith('data:image/png') ? 'png' : 'webp';
    const title = clean({ value: photo.name, max: 240 }).replace(/[\\/]/g, '_').replace(/\.[^.]+$/, '').slice(0, 230) || 'product';
    record.photos.push({ data: photo.data, name: title + '.' + ext });
  }
  return record;
}

export function transfer(item: Product) {
  return JSON.stringify({ version: 1, type: 'openchatcut.product', product: prepareProduct(item) });
}
export function parseTransfer(input: string) {
  if (input.length > 9 * 1024 * 1024) throw Error('invalid');
  const value = JSON.parse(input);
  if (value?.version !== 1 || value.type !== 'openchatcut.product') throw Error('invalid');
  const item = prepareProduct(value.product);
  return { ...item, id: crypto.randomUUID(), revision: 0, updated: 0, points: item.points.map(p => ({ ...p, verified: false })) };
}

export function visibleProducts({ items, search }: { items: Product[]; search: string }) {
  const terms = search.trim().toLowerCase().split(/\s+/);
  return items.filter(p => {
    const text = [p.name, p.sku, p.brand, p.audience, p.details, ...p.points.flatMap(r => [r.text, r.benefit, r.proof]),
      ...p.bundles.map(group => group.name)].join(' ').toLowerCase();
    return terms.every(part => text.includes(part));
  });
}
export function selectBundle({ product, ids }: { product: Product; ids: string[] }) {
  return product.points.filter(p => p.verified && ids.includes(p.id)).map(p => p.id);
}
export function canQuote({ product, today }: Pick<Selection, 'product' | 'today'>) {
  return Boolean(product.price && (!product.until || product.until >= today));
}

export function scenarioValues(cfg: Selection) {
  const { product: p, ids, zh } = cfg;
  const lines = p.points.filter(row => row.verified && ids.includes(row.id)).map(row =>
    [row.text, row.benefit, row.proof && (zh ? '依据 ' : 'Source ') + row.proof].filter(Boolean).join(' · '));
  const info = [
    p.brand && (zh ? '品牌 ' : 'Brand ') + p.brand,
    p.sku && 'SKU ' + p.sku,
    p.details && (zh ? '规格 ' : 'Specs ') + p.details,
    p.audience && (zh ? '受众 ' : 'Audience ') + p.audience,
    p.action && (zh ? '行动引导 ' : 'Call to action ') + p.action,
    p.avoid && (zh ? '禁止表述 ' : 'Do not claim ') + p.avoid,
  ].filter(Boolean);
  return { productName: p.name, sellingPoints: [...lines, ...info].join('\n'),
    price: cfg.withPrice && canQuote(cfg) ? p.price : '' };
}

export function makeBrief(cfg: Selection) {
  const { productName, sellingPoints, price } = scenarioValues(cfg);
  const { zh, product } = cfg;
  return [begin, (zh ? '商品 ' : 'Product ') + productName, sellingPoints,
    price && (zh ? '报价 ' : 'Offer ') + price + (product.until ? (zh ? ' 有效至 ' : ' until ') + product.until : ''),
    zh ? '以上为商品资料。仅使用所列事实，保留适用条件。禁止表述和依据仅供核对，不照读。不补造参数、报价、功效或用户评价。'
       : 'Use only the listed product facts and conditions. Treat sources and restrictions as guidance. Do not invent claims, prices, specifications or reviews.',
    finish].filter(Boolean).join('\n');
}

export function briefRange(text: string) {
  const start = text.indexOf(begin);
  const end = text.indexOf(finish);
  if (start === -1 && end === -1) return null;
  if (start < 0 || end < start || text.lastIndexOf(begin) !== start || text.lastIndexOf(finish) !== end) throw Error('ambiguous');
  return { start, end: end + finish.length };
}
export function replaceBrief({ draft, brief }: { draft: string; brief: string }) {
  const range = briefRange(draft);
  return range ? draft.slice(0, range.start) + brief + draft.slice(range.end) : [draft, brief].filter(Boolean).join('\n');
}

// Presets normally replace the prompt. A product draft has a reviewed selection and may contain user constraints.
export function applyPreset({ draft, prompt }: { draft: string; prompt: string }) {
  if (!draft.includes(begin) && !draft.includes(finish)) return prompt;
  return draft.split('\n').includes(prompt) ? draft : prompt + '\n' + draft;
}
