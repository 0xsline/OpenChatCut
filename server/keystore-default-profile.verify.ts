import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixture = await mkdtemp(join(tmpdir(), 'openchatcut-keystore-default-'));
const checkout = join(fixture, 'checkout');
const envPath = join(checkout, '.env.local');
const previousCwd = process.cwd();
const previousProfile = process.env.OPENCHATCUT_DEV_PROFILE_ID;
const previousSettings = process.env.OPENCHATCUT_SETTINGS_FILE;

try {
  await mkdir(checkout, { recursive: true });
  process.chdir(checkout);
  delete process.env.OPENCHATCUT_DEV_PROFILE_ID;
  delete process.env.OPENCHATCUT_SETTINGS_FILE;
  const { setKeys } = await import('./keystore.ts');
  // Startup clears the OAuth mirror when signed out. Vite watches the default env file.
  await setKeys({ LLM_XAI_OAUTH_API_KEY: '' });
  await assert.rejects(stat(envPath), { code: 'ENOENT' });
  await writeFile(envPath, '\n', { mode: 0o644 });
  await utimes(envPath, 1000, 1000);
  const blank = await stat(envPath);
  await setKeys({ LLM_XAI_OAUTH_API_KEY: '' });
  assert.equal((await stat(envPath)).mtimeMs, blank.mtimeMs);
  await writeFile(envPath, 'OPENAI_API_KEY=old\n', { mode: 0o644 });
  await setKeys({ OPENAI_API_KEY: 'old' });
  if (process.platform !== 'win32') assert.equal((await stat(envPath)).mode & 0o777, 0o600);
  await setKeys({ OPENAI_API_KEY: 'new-secret' });
  await utimes(envPath, 1000, 1000);
  const initial = await stat(envPath);
  await setKeys({ LLM_XAI_OAUTH_API_KEY: '' });
  await setKeys({ OPENAI_API_KEY: 'new-secret' });
  assert.equal((await stat(envPath)).mtimeMs, initial.mtimeMs);
  await setKeys({ LLM_XAI_OAUTH_API_KEY: 'fixture' });
  await setKeys({ LLM_XAI_OAUTH_API_KEY: '' });
  assert.equal(await readFile(envPath, 'utf8'), 'OPENAI_API_KEY=new-secret\n');
  if (process.platform !== 'win32') assert.equal((await stat(envPath)).mode & 0o777, 0o600);
} finally {
  process.chdir(previousCwd);
  if (previousSettings === undefined) delete process.env.OPENCHATCUT_SETTINGS_FILE;
  else process.env.OPENCHATCUT_SETTINGS_FILE = previousSettings;
  if (previousProfile === undefined) delete process.env.OPENCHATCUT_DEV_PROFILE_ID;
  else process.env.OPENCHATCUT_DEV_PROFILE_ID = previousProfile;
  await rm(fixture, { recursive: true, force: true });
}
