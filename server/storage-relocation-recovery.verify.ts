import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, existsSync, promises as fs } from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { isolateVerifyHome } from '../shared/verify-home.ts';
import type { StorageRelocation } from './storage-relocation.ts';

const DATABASE = 'project-store-v1.sqlite3';
const CRASH_EXIT = 77;
type Fixture = { root: string; home: string; config: string; plan: StorageRelocation };
const mediaLines = (text: string) => text.split(/\r?\n/).filter(line => /^\s*MEDIA_DIR\s*=/.test(line));
const portable = (path: string) => path.replaceAll('\\', '/');

// Exit after the real rename, without unwinding migration catch/finally blocks.
// Recovery in the parent cannot reuse the child's module state or SQLite handles.
async function crashChild(input: string, point: string): Promise<never> {
  const fixture: Fixture = JSON.parse(await fs.readFile(input, 'utf8'));
  isolateVerifyHome(fixture.home);
  process.env.OPENCHATCUT_DATA_DIR = fixture.plan.source;
  const { dataDirPointerPath } = await import('./data-dir.ts');
  const actualRename = fs.rename;
  const target = point === '--crash-config' ? fixture.config : dataDirPointerPath(fixture.home);
  fs.rename = async (from, to) => {
    await actualRename(from, to);
    if (to === target) process.exit(CRASH_EXIT);
  };
  syncBuiltinESMExports();
  const { runPendingStorageRelocation } = await import('./storage-relocation.ts');
  await runPendingStorageRelocation(fixture.config, fixture.home);
  throw new Error(`Crash hook did not run: ${point}`);
}

// A fresh process lets the actual settings route resolve a normal desktop
// profile, with cwd, HOME, data pointer and .env.local all inside one fixture.
async function settingsChild(input: string): Promise<void> {
  const f: Fixture = JSON.parse(await fs.readFile(input, 'utf8'));
  isolateVerifyHome(f.home);
  process.chdir(f.root);
  delete process.env.OPENCHATCUT_DATA_DIR;
  delete process.env.OPENCHATCUT_DEV_PROFILE_ID;
  Object.defineProperty(process.versions, 'electron', { value: 'verify', configurable: true });
  const { settingsPlugin } = await import('./plugins/settings.ts');
  const { getKey } = await import('./keystore.ts');
  const relocation = await import('./storage-relocation.ts');
  let handle!: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  const plugin = settingsPlugin();
  (plugin.configureServer as (server: unknown) => void)({
    middlewares: { use(_path: string, handler: typeof handle) { handle = handler; } },
    config: { logger: { info() {}, error() {} } },
  });
  async function post(patch: Record<string, unknown>) {
    const req = Readable.from([JSON.stringify(patch)]) as IncomingMessage;
    req.method = 'POST'; req.url = '/';
    let status = 0, body = '';
    const res = { headersSent: false, set statusCode(value: number) { status = value; },
      setHeader() {}, end(value: string) { body = value; } } as unknown as ServerResponse;
    await handle(req, res);
    return { status, body: JSON.parse(body) };
  }
  const original = await fs.readFile(f.config, 'utf8');
  const invalid = await post({ OPENCHATCUT_DATA_DIR: f.plan.destination, LLM_MODEL: 'bad\nvalue' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, 'STORAGE_RELOCATION_FAILED');
  assert.equal(invalid.body.code, invalid.body.error);
  assert.equal(await relocation.readPendingRelocation(f.home), null, 'invalid mixed settings cannot leave a hidden queued job');
  assert.equal(await fs.readFile(f.config, 'utf8'), original);

  const actualOpen = fs.open;
  fs.open = (async (path, flags, mode) => {
    if (String(path).startsWith(`${f.config}.`)) throw Object.assign(new Error('Injected settings write failure'), { code: 'EACCES' });
    return actualOpen(path, flags, mode);
  }) as typeof fs.open;
  syncBuiltinESMExports();
  try {
    const failed = await post({ OPENCHATCUT_DATA_DIR: f.plan.destination, LLM_MODEL: 'new-model' });
    assert.equal(failed.status, 400);
    assert.equal(await relocation.readPendingRelocation(f.home), null, 'failed non-storage persistence precedes queue publication');
    assert.equal(getKey('LLM_MODEL'), '', 'failed save leaves memory unchanged');
  } finally { fs.open = actualOpen; syncBuiltinESMExports(); }

  for (const raw of ['   ', `  ${f.plan.destinationMedia}  `]) {
    const saved = await post({ OPENCHATCUT_DATA_DIR: f.plan.destination, MEDIA_DIR: raw, LLM_MODEL: 'saved-model' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.restartRequired, true);
    const pending = await relocation.readPendingRelocation(f.home);
    assert.equal(pending?.mediaSetting, raw.trim());
    assert.equal(pending?.destinationMedia, raw.trim() || join(f.plan.destination, 'media', 'uploads'));
    assert.equal(getKey('MEDIA_DIR'), '', 'MEDIA_DIR stays deferred until migration');
    assert.match(await fs.readFile(f.config, 'utf8'), /LLM_MODEL=saved-model/);
    await relocation.cancelStorageRelocation(f.home);
  }
  // Older records may contain untranslated diagnostics; never return them.
  await fs.writeFile(join(f.home, '.openchatcut', 'pending-relocation.json'), JSON.stringify({
    ...f.plan, state: 'failed', error: '旧错误文案',
  }));
  const legacy = await post({ LLM_MODEL: 'saved-model' });
  assert.equal(legacy.body.storage.pending.error, 'STORAGE_RELOCATION_FAILED');
  console.log('storage-relocation-recovery.verify: mixed settings validation/write failures, MEDIA_DIR trim and stable API/pending error codes passed');
}

async function withoutVecChild(input: string): Promise<void> {
  const f: Fixture = JSON.parse(await fs.readFile(input, 'utf8'));
  isolateVerifyHome(f.home);
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (specifier === 'sqlite-vec') throw new Error('sqlite-vec intentionally unavailable');
    return next(specifier, context);
  } });
  try {
    const { runPendingStorageRelocation } = await import('./storage-relocation.ts');
    assert.equal(await runPendingStorageRelocation(f.config, f.home), true);
  } finally { hooks.deregister(); }
}

async function verify(): Promise<void> {
  // Keep all scratch files alongside the checkout, inside the parent session.
  const root = await fs.mkdtemp(join(fileURLToPath(new URL('../../', import.meta.url)), 'storage-relocation-recovery-'));
  const restoreHome = isolateVerifyHome(join(root, 'isolated-home'));
  const previousDataDir = process.env.OPENCHATCUT_DATA_DIR;
  process.env.OPENCHATCUT_DATA_DIR = join(root, 'isolated-profile');
  try {
    const relocation = await import('./storage-relocation.ts');
    const { dataDirPointerPath, readDataDirPointer, writeDataDirPointer } = await import('./data-dir.ts');
    async function fixture(name: string): Promise<Fixture> {
      const base = join(root, name), source = join(base, 'source'), destination = join(base, 'destination');
      const home = join(base, 'home'), sourceMedia = join(base, 'old-media'), destinationMedia = join(base, 'new-media');
      for (const path of [source, sourceMedia, home]) await fs.mkdir(path, { recursive: true });
      const plan: StorageRelocation = { version: 1, id: randomUUID(), source, destination, sourceMedia,
        destinationMedia, previousDataDir: source, dataDir: destination, state: 'queued', mediaSetting: destinationMedia };
      const config = join(base, '.env.local');
      await writeDataDirPointer(source, home);
      await fs.writeFile(config, `# Keep this comment\nUNRELATED_SETTING=before\n  MEDIA_DIR="${portable(sourceMedia)}"\n`);
      return { root: base, home, config, plan };
    }
    async function crash(f: Fixture, point: '--crash-config' | '--crash-receipt'): Promise<void> {
      const input = join(f.root, 'child-input.json');
      await fs.writeFile(input, JSON.stringify(f));
      const child = spawnSync(process.execPath,
        ['--import', 'tsx', fileURLToPath(import.meta.url), point, input],
        { cwd: fileURLToPath(new URL('../', import.meta.url)), env: { ...process.env,
          HOME: f.home, USERPROFILE: f.home, OPENCHATCUT_DATA_DIR: f.plan.source },
        encoding: 'utf8', timeout: 20_000, windowsHide: true });
      assert.ifError(child.error);
      assert.equal(child.status, CRASH_EXIT, `Expected hard crash at ${point}: ${child.stderr}\n${child.stdout}`);
    }

    // No hardlink probe is needed: the conservative per-volume bound always
    // includes the largest extra publication copy. Fake the size, not the disk.
    {
      const f = await fixture('publication-space-bound');
      const source = join(f.plan.sourceMedia, 'large.mp4');
      await fs.writeFile(source, 'small-fixture');
      await relocation.queueStorageRelocation(f.plan, f.home);
      const actualLstat = fs.lstat, actualStatfs = fs.statfs;
      const size = 2 ** 30, required = Math.ceil(size * 1.1) + size + 256 * 2 ** 20;
      fs.lstat = (async (path, options) => {
        const info = await actualLstat(path, options);
        if (path === source) Object.defineProperty(info, 'size', { value: size });
        return info;
      }) as typeof fs.lstat;
      fs.statfs = (async (path, options) => {
        const info = await actualStatfs(path, options);
        Object.defineProperties(info, { bsize: { value: 1 }, bavail: { value: required - 1 } });
        return info;
      }) as typeof fs.statfs;
      syncBuiltinESMExports();
      try {
        await assert.rejects(relocation.previewStorageRelocation(f.plan, async () => required - 1), /空间不足/);
        assert.equal((await relocation.previewStorageRelocation(f.plan, async () => required)).requiredBytes, required);
        await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /空间不足/);
      } finally { fs.lstat = actualLstat; fs.statfs = actualStatfs; syncBuiltinESMExports(); }
      assert.equal(existsSync(f.plan.destinationMedia), false, 'space refusal precedes staging');
      assert.equal((await relocation.readPendingRelocation(f.home))?.error, 'STORAGE_RELOCATION_LOW_SPACE');
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal(await fs.readFile(source, 'utf8'), 'small-fixture');
    }

    // A corrupt receipt cannot prove either commit or rollback. Neither queued
    // jobs nor a committing job may change config/pointer/record in that case.
    for (const state of ['queued', 'committing'] as const) for (const pointer of [
      '{broken', 'null', '[]', '{"version":1}', '{"version":1,"dataDir":42}',
      '{"version":1,"dataDir":"relative"}', '{"version":2,"dataDir":null}',
    ]) {
      const f = await fixture(`invalid-pointer-${state}-${randomUUID()}`);
      const pending = join(f.home, '.openchatcut', 'pending-relocation.json');
      const record = { ...f.plan, state, previousMediaLines: ['MEDIA_DIR=before'] };
      await fs.writeFile(pending, JSON.stringify(record));
      await fs.writeFile(dataDirPointerPath(f.home), pointer);
      const config = await fs.readFile(f.config, 'utf8'), saved = await fs.readFile(pending, 'utf8');
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /指针损坏/);
      assert.throws(() => readDataDirPointer(f.home), /指针损坏/, 'runtime must not fall back to stale default data');
      assert.equal(await fs.readFile(dataDirPointerPath(f.home), 'utf8'), pointer);
      assert.equal(await fs.readFile(f.config, 'utf8'), config);
      assert.equal(await fs.readFile(pending, 'utf8'), saved);
      assert.equal(existsSync(f.plan.destination), false);
    }
    {
      const f = await fixture('committing-record-guards');
      const pending = join(f.home, '.openchatcut', 'pending-relocation.json');
      const record = { ...f.plan, state: 'committing', previousMediaLines: ['MEDIA_DIR=before'] };
      const saved = JSON.stringify(record), config = await fs.readFile(f.config, 'utf8');
      await fs.writeFile(pending, saved);
      await assert.rejects(relocation.cancelStorageRelocation(f.home), /先恢复/);
      await assert.rejects(relocation.queueStorageRelocation(f.plan, f.home), /先恢复/);
      assert.equal(await fs.readFile(pending, 'utf8'), saved);
      // Missing pointer and an unrelated valid pointer are both indeterminate.
      for (const dir of [null, join(f.root, 'unrelated')]) {
        await writeDataDirPointer(dir, f.home);
        await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /无法确认/);
        assert.equal(await fs.readFile(pending, 'utf8'), saved);
        assert.equal(await fs.readFile(f.config, 'utf8'), config);
      }
      // Matching id alone does not authorize an inconsistent pointer.
      await writeDataDirPointer(f.plan.source, f.home, f.plan.id);
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /回执与工程位置不符/);
      assert.equal(await fs.readFile(pending, 'utf8'), saved);
    }
    {
      const f = await fixture('crlf-recovery');
      const pending = join(f.home, '.openchatcut', 'pending-relocation.json');
      const record = { ...f.plan, state: 'committing', previousMediaLines: ['  MEDIA_DIR=before'] };
      await fs.writeFile(pending, JSON.stringify(record));
      await fs.writeFile(f.config, '# comment\r\n\r\nUNRELATED_SETTING=after\r\nMEDIA_DIR=changed\r\n');
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /中断/);
      assert.equal(await fs.readFile(f.config, 'utf8'), '# comment\r\n\r\nUNRELATED_SETTING=after\r\n  MEDIA_DIR=before\r\n');
      assert.equal((await relocation.readPendingRelocation(f.home))?.error, 'STORAGE_RELOCATION_RECOVERY_REQUIRED');
    }
    {
      const f = await fixture('crlf-only-media-config');
      const original = `MEDIA_DIR="${portable(f.plan.sourceMedia)}"\r\n`;
      await fs.writeFile(f.config, original);
      await relocation.queueStorageRelocation(f.plan, f.home);
      await crash(f, '--crash-config');
      const written = await fs.readFile(f.config, 'utf8');
      assert.ok(written.endsWith('\r\n'));
      assert.equal(written.replaceAll('\r\n', '').includes('\n'), false, 'commit preserves CRLF even when it replaces the only original line');
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /中断/);
      assert.equal(await fs.readFile(f.config, 'utf8'), original, 'rollback does not append blank lines');
    }
    console.log('storage-relocation-recovery.verify: conservative publication space, malformed/missing/mismatched pointer guards, committing cancel/queue guards and CRLF rollback passed');

    // A mocked dangling-link lstat needs no Windows symlink privilege. The
    // final path and this job's staging path must both be treated as occupied.
    for (const kind of ['directory', 'dangling-link', 'staging-link'] as const) {
      const f = await fixture(`lstat-conflict-${kind}`);
      const source = join(f.plan.sourceMedia, 'video.mp4'), target = join(f.plan.destinationMedia, 'video.mp4');
      await fs.writeFile(source, 'protected-source');
      await relocation.queueStorageRelocation(f.plan, f.home);
      await fs.mkdir(f.plan.destinationMedia, { recursive: true });
      const occupied = kind === 'staging-link' ? `${target}.${f.plan.id}.incoming` : target;
      if (kind === 'directory') await fs.mkdir(occupied);
      const actualLstat = fs.lstat;
      const linkInfo = await fs.lstat(source);
      linkInfo.isSymbolicLink = () => true;
      linkInfo.isFile = () => false;
      fs.lstat = (async (path, options) => path === occupied && kind !== 'directory'
        ? linkInfo : actualLstat(path, options)) as typeof fs.lstat;
      syncBuiltinESMExports();
      try {
        if (kind !== 'staging-link') await assert.rejects(relocation.previewStorageRelocation(f.plan), /目标已有文件/);
        await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /目标已有不同文件|暂存位置被占用/);
        assert.equal((await fs.lstat(occupied)).isSymbolicLink(), kind !== 'directory');
      } finally { fs.lstat = actualLstat; syncBuiltinESMExports(); }
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal(await fs.readFile(source, 'utf8'), 'protected-source');
    }
    console.log('storage-relocation-recovery.verify: directory/dangling-link/staging-link conflicts preserve source and occupied paths');

    {
      const f = await fixture('settings-route');
      const input = join(f.root, 'child-input.json');
      await fs.writeFile(input, JSON.stringify(f));
      const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--settings-child', input],
        { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 20_000, windowsHide: true,
          env: { ...process.env, HOME: f.home, USERPROFILE: f.home, OPENCHATCUT_DATA_DIR: f.plan.source } });
      assert.ifError(child.error);
      assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`);
      console.log(child.stdout.trim());
    }

    {
      const f = await fixture('corrupt-external-fts-index');
      const db = new DatabaseSync(join(f.plan.source, DATABASE));
      try {
        db.exec(`CREATE TABLE documents(id INTEGER PRIMARY KEY, content TEXT);
          CREATE VIRTUAL TABLE search_fts USING fts5(content, content='documents', content_rowid='id');
          INSERT INTO documents VALUES (1, 'indexed');
          INSERT INTO search_fts(search_fts) VALUES ('rebuild');
          UPDATE documents SET content = 'changed without indexing';`);
        assert.equal(Object.values(db.prepare('PRAGMA integrity_check').get()!)[0], 'ok', 'generic integrity check misses stale external FTS index');
      } finally { db.close(); }
      const original = await fs.readFile(f.config, 'utf8');
      await relocation.queueStorageRelocation(f.plan, f.home);
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /malformed|corrupt/i);
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal(await fs.readFile(f.config, 'utf8'), original);
      assert.equal(existsSync(join(f.plan.destination, DATABASE)), false, 'FTS corruption fails before publication');
      console.log('storage-relocation-recovery.verify: external-content FTS corruption rejected despite passing generic integrity_check');
    }

    {
      const f = await fixture('sqlite-vec-optional');
      const db = new DatabaseSync(join(f.plan.source, DATABASE));
      db.exec('CREATE TABLE kv(v TEXT)'); db.close();
      await relocation.queueStorageRelocation(f.plan, f.home);
      const input = join(f.root, 'child-input.json');
      await fs.writeFile(input, JSON.stringify(f));
      const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--without-vec', input],
        { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 20_000, windowsHide: true,
          env: { ...process.env, HOME: f.home, USERPROFILE: f.home, OPENCHATCUT_DATA_DIR: f.plan.source } });
      assert.ifError(child.error);
      assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`);
      console.log('storage-relocation-recovery.verify: import and plain SQLite backup succeed with sqlite-vec unavailable');
    }

    {
      const f = await fixture('cleanup-preserves-original-error');
      const source = join(f.plan.source, DATABASE);
      const db = new DatabaseSync(source);
      db.exec('CREATE TABLE kv(v TEXT)');
      await relocation.queueStorageRelocation(f.plan, f.home);
      const actualExec = DatabaseSync.prototype.exec, actualClose = DatabaseSync.prototype.close, actualLink = fs.link;
      const primary = new Error('Primary publication failure');
      const locks = new Set<DatabaseSync>();
      let closed = false;
      DatabaseSync.prototype.exec = function (sql: string) {
        actualExec.call(this, sql);
        if (sql.includes('BEGIN IMMEDIATE')) locks.add(this);
        if (locks.has(this) && sql === 'ROLLBACK') throw new Error('Injected rollback failure');
      };
      DatabaseSync.prototype.close = function () {
        actualClose.call(this);
        if (locks.has(this)) { closed = true; throw new Error('Injected close failure'); }
      };
      fs.link = async () => { throw primary; };
      syncBuiltinESMExports();
      try {
        await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), error => error === primary);
        assert.equal(closed, true, 'lock close attempted despite rollback error');
        db.exec("INSERT INTO kv VALUES ('writer-after-failure')");
        assert.equal(readDataDirPointer(f.home), f.plan.source);
      } finally {
        DatabaseSync.prototype.exec = actualExec; DatabaseSync.prototype.close = actualClose;
        fs.link = actualLink; syncBuiltinESMExports(); db.close();
      }
    }
    {
      const store = await import('./storage/sqlite-store.ts');
      await store.initializeSqliteProjectStore();
      const calls: string[] = [];
      let fail = true;
      store.registerSqliteStoreConnectionCloser(() => { calls.push('first'); if (fail) throw new Error('first closer failed'); });
      store.registerSqliteStoreConnectionCloser(() => { calls.push('second'); if (fail) throw new Error('second closer failed'); });
      const actualClose = DatabaseSync.prototype.close;
      let mainClosed = false;
      DatabaseSync.prototype.close = function () { mainClosed = true; actualClose.call(this); };
      try {
        assert.throws(() => store.closeSqliteProjectStore(), error => error instanceof AggregateError && error.errors.length === 2);
        assert.deepEqual(calls, ['first', 'second']);
        assert.equal(mainClosed, true, 'main connection closes after every auxiliary closer was attempted');
        assert.equal(store.sqliteStoreReady(), false);
      } finally { DatabaseSync.prototype.close = actualClose; fail = false; }
      // State reset remains complete even when shutdown reported failures.
      await store.initializeSqliteProjectStore();
      assert.equal(store.sqliteStoreReady(), true);
      DatabaseSync.prototype.close = function () { throw new Error('main close failed before release'); };
      try { assert.throws(() => store.closeSqliteProjectStore(), error => error instanceof AggregateError && error.errors.length === 1); }
      finally { DatabaseSync.prototype.close = actualClose; }
      let retried = false;
      DatabaseSync.prototype.close = function () { retried = true; actualClose.call(this); };
      try { store.closeSqliteProjectStore(); }
      finally { DatabaseSync.prototype.close = actualClose; }
      assert.equal(retried, true, 'a failed main close retains its handle for shutdown retry');
    }
    console.log('storage-relocation-recovery.verify: migration cleanup retains primary error; all store closers/main handle attempted and lifecycle reset');

    // Data and media can otherwise produce the same final name and staging name.
    {
      const f = await fixture('duplicate-final-targets');
      f.plan.destinationMedia = f.plan.destination;
      const name = 'project-store-v1.json';
      await fs.writeFile(join(f.plan.source, name), 'original-project');
      await fs.writeFile(join(f.plan.sourceMedia, name), 'different-media');
      const originalConfig = await fs.readFile(f.config, 'utf8');
      await assert.rejects(relocation.previewStorageRelocation(f.plan), /同一目标/);
      await assert.rejects(relocation.queueStorageRelocation(f.plan, f.home), /同一目标/);
      assert.equal(await relocation.readPendingRelocation(f.home), null);
      // A job queued by an older build must be checked again before any copy.
      await fs.writeFile(join(f.home, '.openchatcut', 'pending-relocation.json'), JSON.stringify(f.plan));
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /同一目标/);
      assert.equal(existsSync(f.plan.destination), false, 'duplicate destinations rejected before writes');
      assert.equal(await fs.readFile(join(f.plan.source, name), 'utf8'), 'original-project');
      assert.equal(await fs.readFile(join(f.plan.sourceMedia, name), 'utf8'), 'different-media');
      assert.equal(await fs.readFile(f.config, 'utf8'), originalConfig);
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal((await relocation.readPendingRelocation(f.home))?.state, 'failed');
      console.log('storage-relocation-recovery.verify: duplicate final targets rejected before writes');
    }

    // A custom upload directory can coexist with older fallback uploads and
    // references. All readable roots must survive migration, including when the
    // destination filesystem requires exclusive-copy publication.
    for (const code of ['EPERM', 'ENOTSUP']) {
      const f = await fixture(`fallback-read-root-${code}`);
      f.plan.destination = f.plan.source;
      f.plan.dataDir = f.plan.source;
      const fallback = join(f.root, 'fallback-uploads');
      f.plan.sourceMediaRoots = [f.plan.sourceMedia, fallback, fallback];
      await fs.mkdir(join(fallback, '.references'), { recursive: true });
      await fs.mkdir(f.plan.destinationMedia, { recursive: true });
      const external = join(f.root, 'external-original.mov');
      await fs.writeFile(external, 'external-original');
      const files = [
        { source: join(f.plan.sourceMedia, 'active.mp4'), name: 'active.mp4', text: 'custom-upload' },
        { source: join(fallback, 'legacy.mov'), name: 'legacy.mov', text: 'fallback-upload' },
        { source: join(fallback, '.references', 'linked.mov.json'), name: join('.references', 'linked.mov.json'),
          text: JSON.stringify({ sourcePath: external }) },
      ];
      for (const file of files) await fs.writeFile(file.source, file.text);
      const queried: string[] = [];
      const preview = await relocation.previewStorageRelocation(f.plan, async path => {
        queried.push(path);
        return path === f.plan.source ? 0 : 2 ** 40;
      });
      assert.equal(preview.files, files.length, 'repeated read roots do not duplicate copies');
      assert.deepEqual(queried, [f.plan.destinationMedia], 'unmoved project root is not checked for free space');
      await relocation.queueStorageRelocation(f.plan, f.home);
      const actualLink = fs.link, actualCopy = fs.copyFile;
      const targets = new Set(files.map(file => join(f.plan.destinationMedia, file.name)));
      const published = new Set<string>();
      fs.link = async () => { throw Object.assign(new Error('Hardlinks unavailable'), { code }); };
      fs.copyFile = async (from, to, mode) => {
        if (typeof to === 'string' && targets.has(to)) {
          assert.equal(mode, constants.COPYFILE_EXCL, 'fallback publish must refuse existing targets');
          published.add(to);
        }
        await actualCopy(from, to, mode);
      };
      syncBuiltinESMExports();
      try { assert.equal(await relocation.runPendingStorageRelocation(f.config, f.home), true); }
      finally { fs.link = actualLink; fs.copyFile = actualCopy; syncBuiltinESMExports(); }
      assert.equal(published.size, files.length, 'all files use exclusive-copy fallback');
      for (const file of files) {
        const target = join(f.plan.destinationMedia, file.name);
        assert.equal(await fs.readFile(target, 'utf8'), file.text);
        assert.equal(await fs.readFile(file.source, 'utf8'), file.text, 'original read root retained');
        assert.equal(existsSync(`${target}.${f.plan.id}.incoming`), false, 'published staging file removed');
      }
      assert.equal(await fs.readFile(external, 'utf8'), 'external-original', 'reference original retained');
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal(await relocation.readPendingRelocation(f.home), null);
      assert.ok((await fs.readFile(f.config, 'utf8')).includes(portable(f.plan.destinationMedia)));
    }
    console.log('storage-relocation-recovery.verify: fallback read roots/references retained; EPERM/ENOTSUP exclusive-copy publish; only moving destination space checked');

    // The final paths differ (video.mov versus .references/video.mov.json), but
    // merging these roots would silently change which logical media is read.
    for (const primaryReference of [false, true]) {
      const f = await fixture(`physical-reference-conflict-${primaryReference}`);
      const fallback = join(f.root, 'fallback-uploads');
      f.plan.sourceMediaRoots = [f.plan.sourceMedia, fallback];
      const referenceRoot = primaryReference ? f.plan.sourceMedia : fallback;
      const physicalRoot = primaryReference ? fallback : f.plan.sourceMedia;
      await fs.mkdir(join(referenceRoot, '.references'), { recursive: true });
      await fs.mkdir(physicalRoot, { recursive: true });
      const reference = join(referenceRoot, '.references', 'video.mov.json');
      const physical = join(physicalRoot, 'video.mov');
      const referenceText = JSON.stringify({ sourcePath: join(f.root, 'different-original.mov') });
      await fs.writeFile(reference, referenceText);
      await fs.writeFile(physical, 'physical-media');
      const originalConfig = await fs.readFile(f.config, 'utf8');
      await assert.rejects(relocation.previewStorageRelocation(f.plan), /实体与引用名称冲突/);
      await assert.rejects(relocation.queueStorageRelocation(f.plan, f.home), /实体与引用名称冲突/);
      assert.equal(await relocation.readPendingRelocation(f.home), null);
      await fs.writeFile(join(f.home, '.openchatcut', 'pending-relocation.json'), JSON.stringify(f.plan));
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /实体与引用名称冲突/);
      assert.equal(existsSync(f.plan.destination), false);
      assert.equal(existsSync(f.plan.destinationMedia), false, 'logical name conflict rejected before copy');
      assert.equal(await fs.readFile(reference, 'utf8'), referenceText);
      assert.equal(await fs.readFile(physical, 'utf8'), 'physical-media');
      assert.equal(await fs.readFile(f.config, 'utf8'), originalConfig);
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal((await relocation.readPendingRelocation(f.home))?.state, 'failed');
    }
    console.log('storage-relocation-recovery.verify: physical/reference name conflicts rejected in both root orders');

    // Introduce the conflict after the existence check, at the atomic publish.
    {
      const f = await fixture('no-overwrite-race');
      const name = 'project-store-v1.json', target = join(f.plan.destination, name);
      await fs.writeFile(join(f.plan.source, name), 'original-project');
      const originalConfig = await fs.readFile(f.config, 'utf8');
      await relocation.queueStorageRelocation(f.plan, f.home);
      const actualLink = fs.link;
      let injected = false;
      fs.link = async (from, to) => {
        if (to === target) {
          injected = true;
          await fs.writeFile(target, 'concurrent-owner', { flag: 'wx' });
          // EEXIST must not enter the unsupported-hardlink fallback.
          throw Object.assign(new Error('Injected publish collision'), { code: 'EEXIST' });
        }
        await actualLink(from, to);
      };
      syncBuiltinESMExports();
      try {
        await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home),
          (error: NodeJS.ErrnoException) => error.code === 'EEXIST');
      } finally { fs.link = actualLink; syncBuiltinESMExports(); }
      assert.ok(injected, 'publish race hook reached');
      assert.equal(await fs.readFile(target, 'utf8'), 'concurrent-owner');
      assert.equal(await fs.readFile(join(f.plan.source, name), 'utf8'), 'original-project');
      assert.equal(await fs.readFile(f.config, 'utf8'), originalConfig);
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal((await relocation.readPendingRelocation(f.home))?.state, 'failed');
      console.log('storage-relocation-recovery.verify: EEXIST publish race preserves competing target');
    }

    {
      const f = await fixture('crash-after-media-config');
      const db = new DatabaseSync(join(f.plan.source, DATABASE));
      try { db.exec("CREATE TABLE kv(v TEXT); INSERT INTO kv VALUES ('original')"); }
      finally { db.close(); }
      const originalMedia = mediaLines(await fs.readFile(f.config, 'utf8'));
      await relocation.queueStorageRelocation(f.plan, f.home);
      await crash(f, '--crash-config');
      assert.equal(readDataDirPointer(f.home), f.plan.source, 'pointer has not switched');
      const interrupted = await relocation.readPendingRelocation(f.home);
      assert.equal(interrupted?.state, 'committing');
      assert.deepEqual(interrupted?.previousMediaLines, originalMedia);
      const committedConfig = await fs.readFile(f.config, 'utf8');
      assert.ok(committedConfig.includes(portable(f.plan.destinationMedia)));
      // Recovery restores only MEDIA_DIR; unrelated edits since the crash survive.
      await fs.writeFile(f.config, committedConfig.replace('UNRELATED_SETTING=before', 'UNRELATED_SETTING=after'));
      await assert.rejects(relocation.runPendingStorageRelocation(f.config, f.home), /中断/);
      const restored = await fs.readFile(f.config, 'utf8');
      assert.deepEqual(mediaLines(restored), originalMedia);
      assert.match(restored, /UNRELATED_SETTING=after/);
      assert.match(restored, /# Keep this comment/);
      assert.equal(readDataDirPointer(f.home), f.plan.source);
      assert.equal((await relocation.readPendingRelocation(f.home))?.state, 'failed');
      assert.equal(await relocation.runPendingStorageRelocation(f.config, f.home), false);
      assert.ok(existsSync(join(f.plan.source, DATABASE)), 'original database retained');
      assert.ok(existsSync(join(f.plan.destination, DATABASE)), 'partial target retained for review');
      console.log('storage-relocation-recovery.verify: hard crash after config rename restores original MEDIA_DIR');
    }

    // Both a custom data pointer and the default null pointer can stay unchanged
    // during a successful media-only migration. The receipt distinguishes commit.
    for (const defaultPointer of [false, true]) {
      const f = await fixture(`media-only-receipt-${defaultPointer ? 'default' : 'custom'}`);
      f.plan.destination = f.plan.source;
      f.plan.dataDir = f.plan.previousDataDir = defaultPointer ? null : f.plan.source;
      await writeDataDirPointer(f.plan.dataDir, f.home);
      const source = join(f.plan.sourceMedia, 'video.mp4'), target = join(f.plan.destinationMedia, 'video.mp4');
      await fs.writeFile(source, 'committed-media');
      await relocation.queueStorageRelocation(f.plan, f.home);
      await crash(f, '--crash-receipt');
      assert.equal((await relocation.readPendingRelocation(f.home))?.state, 'committing');
      assert.equal(readDataDirPointer(f.home), f.plan.previousDataDir);
      const receipt = JSON.parse(await fs.readFile(dataDirPointerPath(f.home), 'utf8'));
      assert.equal(receipt.relocationId, f.plan.id);
      assert.equal(receipt.dataDir, f.plan.dataDir);
      const committedConfig = await fs.readFile(f.config, 'utf8');
      assert.ok(committedConfig.includes(portable(f.plan.destinationMedia)));
      await fs.writeFile(source, 'source-changed-after-commit');
      // If recovery copied again, this newer target would conflict or be lost.
      await fs.writeFile(target, 'target-changed-after-commit');
      assert.equal(await relocation.runPendingStorageRelocation(f.config, f.home), true);
      assert.equal(await relocation.readPendingRelocation(f.home), null);
      assert.equal(await fs.readFile(f.config, 'utf8'), committedConfig, 'receipt prevents MEDIA_DIR rollback');
      assert.equal(await fs.readFile(source, 'utf8'), 'source-changed-after-commit');
      assert.equal(await fs.readFile(target, 'utf8'), 'target-changed-after-commit');
      assert.equal(readDataDirPointer(f.home), f.plan.dataDir);
      assert.equal(await relocation.runPendingStorageRelocation(f.config, f.home), false);
    }
    console.log('storage-relocation-recovery.verify: media-only receipt recovery passed for custom and null pointers');

    {
      const f = await fixture('source-writer-lock');
      const source = join(f.plan.source, DATABASE), target = join(f.plan.destination, DATABASE);
      const db = new DatabaseSync(source);
      const actualCopy = fs.copyFile, actualLink = fs.link, actualRename = fs.rename;
      const phases = new Set<string>();
      try {
        db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=0; CREATE TABLE kv(v TEXT); INSERT INTO kv VALUES ('wal-commit')");
        assert.ok(existsSync(`${source}-wal`));
        const media = join(f.plan.sourceMedia, 'video.mp4');
        await fs.writeFile(media, 'media');
        await relocation.queueStorageRelocation(f.plan, f.home);
        const assertBusy = (phase: string) => {
          assert.throws(() => db.prepare('INSERT INTO kv VALUES (?)').run(phase),
            (error: Error & { errcode?: number }) => error.errcode === 5, `SQLITE_BUSY required during ${phase}`);
          phases.add(phase);
        };
        fs.copyFile = async (from, to, mode) => {
          if (from === media) assertBusy('staging-copy');
          await actualCopy(from, to, mode);
        };
        fs.link = async (from, to) => {
          if (to === target) assertBusy('database-publish');
          await actualLink(from, to);
        };
        fs.rename = async (from, to) => {
          if (to === dataDirPointerPath(f.home)) assertBusy('pointer-commit');
          await actualRename(from, to);
        };
        syncBuiltinESMExports();
        assert.equal(await relocation.runPendingStorageRelocation(f.config, f.home), true);
        assert.deepEqual([...phases].sort(), ['database-publish', 'pointer-commit', 'staging-copy']);
        db.prepare('INSERT INTO kv VALUES (?)').run('after-commit');
        assert.equal(db.prepare('SELECT count(*) AS n FROM kv').get()?.n, 2, 'write lock released after commit');
        const copied = new DatabaseSync(target, { readOnly: true });
        try {
          assert.deepEqual(copied.prepare('SELECT v FROM kv').all().map(row => row.v), ['wal-commit']);
          assert.equal(Object.values(copied.prepare('PRAGMA integrity_check').get()!)[0], 'ok');
        } finally { copied.close(); }
      } finally {
        fs.copyFile = actualCopy; fs.link = actualLink; fs.rename = actualRename;
        syncBuiltinESMExports();
        db.close();
      }
      console.log('storage-relocation-recovery.verify: WAL snapshot and SQLITE_BUSY through copy, publish and pointer commit');
    }
    console.log('storage-relocation-recovery.verify: all recovery regressions passed');
  } finally {
    restoreHome();
    if (previousDataDir === undefined) delete process.env.OPENCHATCUT_DATA_DIR;
    else process.env.OPENCHATCUT_DATA_DIR = previousDataDir;
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

if (process.argv[2] === '--crash-config' || process.argv[2] === '--crash-receipt') {
  await crashChild(process.argv[3]!, process.argv[2]);
} else if (process.argv[2] === '--settings-child') {
  await settingsChild(process.argv[3]!);
} else if (process.argv[2] === '--without-vec') {
  await withoutVecChild(process.argv[3]!);
} else {
  await verify();
}
