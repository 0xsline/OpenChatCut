export class BaoBillingError extends Error { readonly status: number; readonly code: string; constructor(status: number, code: string) { super(code); this.status = status; this.code = code; } }
export async function chargeTenant(input: { token: string; amountUsd: number; reason: string; idempotencyKey: string }): Promise<{ charged?: boolean; ok?: boolean; balance_usd: number; amount_usd?: number; idempotent_replay?: boolean }> {
  const response = await fetch(`${(process.env.BAO_STUDIO_API_BASE || 'https://taovideoai-api.bao-trangia012.workers.dev').replace(/\/$/, '')}/api/billing/edit-charge`, { method: 'POST', headers: { Authorization: `Bearer ${input.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ amount_usd: input.amountUsd, reason: input.reason, idempotency_key: input.idempotencyKey }) });
  if (response.status === 402) throw new BaoBillingError(402, 'insufficient_credit');
  if (response.status === 401) throw new BaoBillingError(401, 'billing_unavailable');
  if (!response.ok) throw new BaoBillingError(503, 'billing_unavailable');
  const body = await response.json() as { charged?: boolean; ok?: boolean; balance_usd?: unknown; amount_usd?: number; idempotent_replay?: boolean };
  if (typeof body.balance_usd !== 'number' || !Number.isFinite(body.balance_usd)) throw new BaoBillingError(503, 'billing_unavailable');
  return { ...body, balance_usd: body.balance_usd };
}
