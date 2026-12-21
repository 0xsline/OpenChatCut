import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'occ-embedded-project-store-'));
const previousCwd = process.cwd();
const previousSkillsDir = process.env.OPENCHATCUT_SKILLS_DIR;
const skillsDir = join(root, 'skills');
const previousHome = process.env.HOME;
const previousAppData = process.env.APPDATA;
const previousLocalAppData = process.env.LOCALAPPDATA;
const previousDataDir = process.env.OPENCHATCUT_DATA_DIR;
process.env.OPENCHATCUT_DATA_DIR = join(root, 'store');
process.env.HOME = root;
process.env.APPDATA = root;
process.env.LOCALAPPDATA = root;

try {
  const distDir = join(root, 'dist');
  mkdirSync(distDir, { recursive: true });
  writeFileSync(join(root, '.env.local'), '');
  writeFileSync(join(distDir, 'index.html'), '<!doctype html><title>OpenChatCut</title>', { flush: true });
} catch {
  rmSync(root, { recursive: true, force: true });
  throw new Error('failed to prepare embedded server fixture');
}

try {
  // Startup seeds settings from cwd/.env.local. Never use a developer's real skill root.
  process.chdir(root);
  process.env.OPENCHATCUT_SKILLS_DIR = skillsDir;
  mkdirSync(join(skillsDir, 'fixture'), { recursive: true });
  writeFileSync(join(skillsDir, 'fixture', 'SKILL.md'), 'Synthetic skill');
  writeFileSync(join(skillsDir, 'fixture', 'reference.txt'), 'Synthetic attachment');
  // Embedded startup captures its runtime environment; load it only after isolating the fixture.
  const { startEmbeddedServer } = await import('./embedded-server.ts');
  const embedded = await startEmbeddedServer(join(root, 'dist'));
  // Reuse the storage module initialized by the isolated embedded startup, never the real profile.
  const { resetSqliteStoreForTests, sqliteStoreReady } = await import('../server/storage/sqlite-store.ts');
  const { resetSearchForTests } = await import('../server/storage/fulltext-search.ts');
  try {
    const editorHeaders = {
      Origin: embedded.origin,
      'Sec-Fetch-Site': 'same-origin',
    };
    assert.equal(sqliteStoreReady(), true, 'embedded startup must initialize SQLite without an opt-in');
    // Use node:http to send the actual Host header over the loopback socket.
    function status(path: string, host: string, method = 'GET'): Promise<number | undefined> {
      return new Promise((resolve, reject) => {
        const req = request(embedded.origin + path, {
          method, headers: { Host: host, 'Sec-Fetch-Site': 'same-origin' },
        }, (res) => {
          res.on('error', reject);
          res.on('end', () => resolve(res.statusCode));
          res.resume();
        });
        req.on('error', reject);
        req.end();
      });
    }
    const untrusted = `rebound.example:${embedded.port}`;
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'POST']) {
      assert.equal(await status('/api/skills', untrusted, method), 403, method);
    }
    assert.equal(await status('/index.html', untrusted), 403);
    for (const path of ['/api/skills', '/api/keys', '/upload/list', '/upload/presign', '/media/uploads/fixture', '/llm/models']) {
      for (const site of ['cross-site', 'same-site']) {
        const response = await fetch(embedded.origin + path, { headers: { 'Sec-Fetch-Site': site } });
        assert.equal(response.status, 403, `${site} ${path}`);
        await response.text();
      }
    }
    const noPrompt = await fetch(embedded.origin + '/api/skills/fixture/exec', {
      method: 'POST', headers: editorHeaders, body: JSON.stringify({ command: 'ffprobe -version', approved: true }),
    });
    assert.equal(noPrompt.status, 403, 'HTTP cannot grant desktop approval');
    await noPrompt.text();
    for (const local of ['localhost', '127.0.0.1', '[::1]']) {
      assert.equal(await status('/api/skills', `${local}:${embedded.port}`), 200, local);
    }
    const skills = await fetch(`${embedded.origin}/api/skills`);
    assert.equal(skills.status, 200, 'local tooling needs no browser-only headers');
    const listing = await skills.json() as { root: string; skills: { fileContents: Record<string, string> }[] };
    assert.equal(listing.root, skillsDir);
    assert.deepEqual(listing.skills.map(skill => skill.fileContents), [
      { 'SKILL.md': 'Synthetic skill', 'reference.txt': 'Synthetic attachment' },
    ]);
    const unauthorizedWrite = await fetch(`${embedded.origin}/api/project-store/entry`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify({ key: 'embedded-http-smoke', value: { ready: true } }),
    });
    assert.equal(unauthorizedWrite.status, 403, 'embedded project-store writes must require same-origin requests');

    const write = await fetch(`${embedded.origin}/api/project-store/entry`, {
      method: 'PUT',
      headers: { ...editorHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'embedded-http-smoke', value: { ready: true } }),
    });
    assert.equal(write.status, 200, 'embedded project-store must accept same-origin writes');
    const read = await fetch(`${embedded.origin}/api/project-store/entry?key=embedded-http-smoke`, {
      headers: editorHeaders,
    });
    assert.equal(read.status, 200, 'embedded project-store must expose persisted entries');
    const readBody = await read.json() as { found?: boolean; value?: { ready?: boolean } };
    assert.deepEqual(readBody, { found: true, value: { ready: true } });
  } finally {
    await new Promise<void>((resolve) => embedded.server.close(() => resolve()));
    resetSqliteStoreForTests();
    // The store's search index keeps its own connection; Windows cannot remove
    // the fixture directory while that file handle is open.
    resetSearchForTests();
  }
} finally {
  process.chdir(previousCwd);
  if (previousSkillsDir === undefined) delete process.env.OPENCHATCUT_SKILLS_DIR;
  else process.env.OPENCHATCUT_SKILLS_DIR = previousSkillsDir;
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  if (previousAppData === undefined) delete process.env.APPDATA;
  else process.env.APPDATA = previousAppData;
  if (previousLocalAppData === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = previousLocalAppData;
  if (previousDataDir === undefined) delete process.env.OPENCHATCUT_DATA_DIR;
  else process.env.OPENCHATCUT_DATA_DIR = previousDataDir;
  rmSync(root, { recursive: true, force: true });
}

console.log('embedded-project-store-http.verify: local Host checks, skills, SQLite startup, auth, write, and read passed');
