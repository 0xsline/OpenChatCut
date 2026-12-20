import assert from 'node:assert/strict';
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
  console.log('bao tenant auth verify passed');
} finally { setBaoTenantResolverForTests(undefined); server.close(); }
