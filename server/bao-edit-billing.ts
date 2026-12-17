import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BaoBillingError, chargeTenant } from './bao-billing.ts';
import type { BaoTenant } from './bao-tenant-auth.ts';

type Rule = { prefix: string; kind: string; env: string; fallback: number; methods?: string[] };
const rules: Rule[] = [
  { prefix: '/generate/image', kind: 'image', env: 'BAO_EDIT_PRICE_IMAGE_USD', fallback: .02 },
  { prefix: '/generate/video', kind: 'video', env: 'BAO_EDIT_PRICE_VIDEO_USD', fallback: .25 },
  { prefix: '/generate/voice', kind: 'voice', env: 'BAO_EDIT_PRICE_VOICE_USD', fallback: .01 },
  { prefix: '/generate/sound', kind: 'sound', env: 'BAO_EDIT_PRICE_SOUND_USD', fallback: .01 },
  { prefix: '/generate/music', kind: 'music', env: 'BAO_EDIT_PRICE_MUSIC_USD', fallback: .05 },
  { prefix: '/llm', kind: 'llm', env: 'BAO_EDIT_PRICE_LLM_USD', fallback: .002, methods: ['POST'] },
  { prefix: '/export', kind: 'export', env: 'BAO_EDIT_PRICE_EXPORT_USD', fallback: .01 },
  { prefix: '/render-still', kind: 'export', env: 'BAO_EDIT_PRICE_EXPORT_USD', fallback: .01 },
  { prefix: '/render-clip', kind: 'export', env: 'BAO_EDIT_PRICE_EXPORT_USD', fallback: .01 },
];
function amount(rule: Rule): number {
  const raw = process.env[rule.env];
  const value = raw === undefined ? rule.fallback : Number(raw);
  return Number.isFinite(value) ? value : rule.fallback;
}
function send(res: ServerResponse, status: number, error: string): void {
  res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ error, ...(status === 402 ? { code: error } : {}) }));
}
export function baoEditBillingPlugin() {
  return { name: 'bao-edit-billing', configureServer(server: { middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } }) {
    server.middlewares.use((req, res, next) => {
      if (req.method !== 'POST') return next();
      const path = (req.url || '/').split('?')[0]!;
      // Promotion only copies an already-rendered export into the media library.
      if (/^\/export\/job\/[^/]+\/promote\/?$/.test(path)) return next();
      const rule = rules.find((r) => path === r.prefix || path.startsWith(`${r.prefix}/`));
      if (!rule || (rule.methods && !rule.methods.includes(req.method)) || amount(rule) <= 0) return next();
      const tenant = (req as IncomingMessage & { baoTenant?: BaoTenant }).baoTenant;
      if (tenant?.user_id === 0) return next();
      if (!tenant?.token) {
        if (['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket?.remoteAddress || '')) return next();
        if (process.env.BAO_EDIT_BILLING_REQUIRED === '1') return send(res, 401, 'billing_token_required');
        return next();
      }
      const supplied = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key'];
      const idempotencyKey = (Array.isArray(supplied) ? supplied[0] : supplied)?.trim() || `edit:${path}:${randomUUID()}`;
      void chargeTenant({ token: tenant.token, amountUsd: amount(rule), reason: `edit.${rule.kind}`, idempotencyKey }).then((result) => {
        res.setHeader('x-bao-charge-amount-usd', String(amount(rule)));
        res.setHeader('x-bao-balance-usd', String(result.balance_usd));
        next();
      }).catch((error: unknown) => {
        if (error instanceof BaoBillingError && error.status === 402) return send(res, 402, 'insufficient_credit');
        if (process.env.BAO_EDIT_BILLING_REQUIRED === '1') return send(res, error instanceof BaoBillingError && error.status === 401 ? 401 : 503, error instanceof BaoBillingError && error.status === 401 ? 'billing_token_required' : 'billing_unavailable');
        next();
      });
    });
  } };
}
