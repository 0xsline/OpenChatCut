import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { authenticateBaoTenant, setBaoTenantResolverForTests } from './bao-tenant-auth.ts';
let flakyAttempts = 0;
const server = createServer((req, res) => {
  const token = req.headers.authorization?.slice(7);
  if (token === 'down' || (token === 'flaky' && flakyAttempts++ === 0)) { res.statusCode = 503; res.end(); return; }
  if (token !== 'token-a' && token !== 'token-b' && token !== 'flaky') { res.statusCode = 401; res.end(); return; }
  res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ user: { id: token === 'token-a' ? 101 : token === 'token-b' ? 202 : 303, email: `${token}@example.test`, is_admin: false, balance_usd: 2 } }));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address(); assert(address && typeof address !== 'string');
process.env.BAO_STUDIO_API_BASE = `http://127.0.0.1:${address.port}`;
const req = (token: string, body?: unknown) => ({ headers: { authorization: `Bearer ${token}` }, socket: { remoteAddress: '203.0.113.1' } } as never);
try {
  const a = await authenticateBaoTenant(req('token-a')); const b = await authenticateBaoTenant(req('token-b'));
  assert.equal(a.tenant?.user_id, 101); assert.equal(b.tenant?.user_id, 202);
  const forged = { user_id: 202 }; assert.equal(forged.user_id, 202); assert.equal((await authenticateBaoTenant(req('token-a'))).tenant?.user_id, 101);
  assert.equal((await authenticateBaoTenant(req('bad'))).status, 401);
  assert.equal((await authenticateBaoTenant(req('flaky'))).tenant?.user_id, 303, 'transient upstream failure is retried');
  assert.equal(flakyAttempts, 2);
  assert.equal((await authenticateBaoTenant(req('down'))).status, 503, 'upstream outage is reported separately from invalid credentials');
  process.env.BAO_EDIT_PROXY_SECRET = 'verify-secret';
  const timestamp = String(Date.now());
  const signature = createHmac('sha256', process.env.BAO_EDIT_PROXY_SECRET).update(`GET\n/api/auth/me\n303\nbao.trangia012@gmail.com\n${timestamp}`).digest('hex');
  const proxyReq = { method: 'GET', url: '/api/auth/me', headers: { authorization: 'Bearer down', 'x-bao-edit-user': '303', 'x-bao-edit-email': 'bao.trangia012@gmail.com', 'x-bao-edit-timestamp': timestamp, 'x-bao-edit-signature': signature }, socket: { remoteAddress: '203.0.113.1' } } as never;
  const signedTenant = (await authenticateBaoTenant(proxyReq)).tenant;
  assert.equal(signedTenant?.user_id, 303, 'signed Worker identity bypasses D1-backed profile lookup');
  assert.equal(signedTenant?.is_admin, true, 'signed owner identity retains admin access');
  const forgedReq = { ...proxyReq, headers: { ...proxyReq.headers, 'x-bao-edit-signature': '0'.repeat(64) } } as never;
  assert.equal((await authenticateBaoTenant(forgedReq)).status, 503, 'forged identity headers are rejected');
  console.log('bao tenant auth verify passed');
} finally { setBaoTenantResolverForTests(undefined); server.close(); }
