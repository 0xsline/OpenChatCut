import { localDel, localGet, localKeys, localSet } from '../persist/sharedKvLocal';
import type { Product } from './catalog';

const prefix = 'product-library:v1:';
export const backend = {
  async readAll() {
    const keys = (await localKeys()).filter(key => key.startsWith(prefix));
    const rows = await Promise.all(keys.map(key => localGet<Product>(key)));
    return rows.filter((row): row is Product => !!row);
  },
  get: (id: string) => localGet<Product>(prefix + id),
  set: (item: Product) => localSet(prefix + item.id, item),
  remove: (id: string) => localDel(prefix + id),
};
