import { prepareProduct, type Product } from './catalog';
import { backend } from './backend';

let queue = Promise.resolve();
function serialized<T>(action: () => Promise<T>) {
  const result = queue.then(async () => globalThis.navigator?.locks
    ? await navigator.locks.request('openchatcut.products.v1', action)
    : action());
  queue = result.then(() => undefined, () => undefined);
  return result;
}
export async function list() {
  const items = await backend.readAll();
  return items.sort((a, b) => b.updated - a.updated);
}
export async function fresh(product: Product) {
  const stored = await backend.get(product.id);
  if (!stored || stored.revision !== product.revision) throw Error('stale');
  return prepareProduct(stored);
}
export function save(input: Product) {
  return serialized(async () => {
    const next = prepareProduct(input);
    const items = await list();
    const old = items.find(row => row.id === next.id);
    if ((old?.revision ?? 0) !== next.revision) throw Error('stale');
    if (next.sku && items.some(row => row.id !== next.id && row.sku.toLowerCase() === next.sku.toLowerCase())) throw Error('sku');
    next.revision++;
    next.updated = Date.now();
    await backend.set(next);
    return next;
  });
}
export function remove(product: Product) {
  return serialized(async () => {
    await fresh(product);
    await backend.remove(product.id);
  });
}
