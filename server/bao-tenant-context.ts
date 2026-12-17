import { AsyncLocalStorage } from 'node:async_hooks';
export interface TenantContext { userId: number; email: string; }
const storage = new AsyncLocalStorage<TenantContext>();
export const runWithTenant = <T>(tenant: TenantContext, fn: () => T): T => storage.run(tenant, fn);
export const currentTenant = (): TenantContext | undefined => storage.getStore();
