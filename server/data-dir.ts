// User-chosen storage root ("games-style save folder"): projects, versions and
// media live where the user asks, so removing or reinstalling the app never
// touches their work.
//
// The chosen path CANNOT live in the settings keystore: in an isolated dev
// profile the keystore file itself sits inside the storage root, so reading it
// would require already knowing the root. It is therefore recorded in a small
// pointer file at a fixed location that never moves.
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { mergePublishLedgers } from './plugins/upload-post-ledger.ts';

export const STORAGE_ERROR_CODES = [
  'STORAGE_POINTER_INVALID', 'STORAGE_POINTER_UNREADABLE', 'STORAGE_RELOCATION_INVALID',
  'STORAGE_RELOCATION_UNAVAILABLE', 'STORAGE_RELOCATION_LOW_SPACE', 'STORAGE_RELOCATION_CONFLICT',
  'STORAGE_RELOCATION_BUSY', 'STORAGE_RELOCATION_RECOVERY_REQUIRED', 'STORAGE_RELOCATION_FAILED',
] as const;
export type StorageErrorCode = typeof STORAGE_ERROR_CODES[number];
export class StorageError extends Error {
  readonly code: StorageErrorCode;
  constructor(code: StorageErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}
/** Public error text is a stable code; native errors and legacy saved messages
 *  receive a generic code rather than leaking untranslated diagnostics. */
export function storageErrorCode(error: unknown): StorageErrorCode {
  if (error instanceof StorageError) return error.code;
  if (typeof error === 'string' && (STORAGE_ERROR_CODES as readonly string[]).includes(error)) return error as StorageErrorCode;
  return 'STORAGE_RELOCATION_FAILED';
}

/** Fixed pointer location — deliberately outside the movable storage root. */
export function dataDirPointerPath(home: string = homedir()): string {
  return join(home, '.openchatcut', 'data-dir.json');
}

/** Expand ~/ and require an absolute path; anything else is rejected. */
export function expandDataDir(raw: string, home: string = homedir()): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const expanded = trimmed === '~' ? home : trimmed.replace(/^~(?=\/)/, home);
  if (!isAbsolute(expanded)) return null;
  return resolve(expanded);
}

/** Missing means default storage. Invalid authoritative state must never select
 *  an older/default library or be mistaken for a missing relocation receipt. */
export function readDataDirPointerRecord(home: string = homedir()): { dataDir: string | null; relocationId?: string } | null {
  const pointer = dataDirPointerPath(home);
  let text: string;
  try {
    text = readFileSync(pointer, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      try { lstatSync(pointer); } catch (missing) {
        if ((missing as NodeJS.ErrnoException).code === 'ENOENT') return null;
      }
    }
    throw new StorageError('STORAGE_POINTER_UNREADABLE', '无法读取工程位置指针，请保留原目录并检查 data-dir.json。', { cause: error });
  }
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.version !== 1
      || (parsed.dataDir !== null && (typeof parsed.dataDir !== 'string' || !expandDataDir(parsed.dataDir, home)))
      || (parsed.relocationId !== undefined && (typeof parsed.relocationId !== 'string' || !/^[\da-f-]{36}$/.test(parsed.relocationId)))) {
      throw new Error('invalid pointer');
    }
    return { dataDir: parsed.dataDir === null ? null : expandDataDir(parsed.dataDir, home),
      ...(parsed.relocationId === undefined ? {} : { relocationId: parsed.relocationId }) };
  } catch (error) {
    throw new StorageError('STORAGE_POINTER_INVALID', '工程位置指针损坏，已停止加载以免打开旧工程库。请保留原目录并检查 data-dir.json。', { cause: error });
  }
}

/** Synchronous: the runtime profile resolves at module load. */
export function readDataDirPointer(home: string = homedir()): string | null {
  return readDataDirPointerRecord(home)?.dataDir ?? null;
}

/** Record the storage root, or clear it (empty value) to return to the default. */
export async function writeDataDirPointer(dir: string | null, home: string = homedir(), relocationId?: string): Promise<void> {
  const pointer = dataDirPointerPath(home);
  await mkdir(join(home, '.openchatcut'), { recursive: true });
  if (!dir && !relocationId) {
    await unlink(pointer).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
    return;
  }
  const temporary = `${pointer}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ version: 1, dataDir: dir, ...(relocationId ? { relocationId } : {}) }, null, 2)}\n`, { mode: 0o600, flush: true });
  await rename(temporary, pointer);
}

export interface DataDirProbe { ok: boolean; note?: string; error?: string; }

/** Writability probe for the settings "test" action and for save-time validation. */
export async function checkDataDir(raw: string, currentDir: string): Promise<DataDirProbe> {
  if (!raw.trim()) return { ok: true, note: `未设置 · 使用默认目录 ${currentDir}` };
  const dir = expandDataDir(raw);
  if (!dir) return { ok: false, error: '必须是绝对路径（可用 ~/ 开头）' };
  try {
    await mkdir(dir, { recursive: true });
    const probe = join(dir, `.cc-data-probe-${process.pid}`);
    await writeFile(probe, 'ok');
    await unlink(probe);
    return { ok: true, note: `目录可写 · ${dir}` };
  } catch (err) {
    return { ok: false, error: `目录不可写 · ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Root-level entries that travel with a relocation. Media is NOT here: in the
 *  default profile uploads live outside the root (checkout `public/media/uploads`
 *  or packaged `userData/...`), so it is copied separately from the resolved
 *  upload directory. Anything else in the root is regenerated and left behind. */
const RELOCATED_ENTRIES = [
  'project-store-v1',
  'project-store-v1.json',
  'project-store-auth-v1',
  'deleted-projects-v1.json',
  'generation-operations-v1.json',
  // Upload-Post duplicate-publish record: losing it would let an ambiguous
  // publish be sent again after the restart (server/plugins/upload-post-ledger.ts).
  'upload-post-publishes.json',
] as const;

/** Why a relocation was refused, so the caller can explain it to the user. */
export type RelocationRefusal = 'sqlite-store-active';

export interface RelocationOutcome {
  refused?: RelocationRefusal;
  copiedEntries: number;
}

/** Copy the current storage root into a newly chosen one. The source is left
 *  untouched: a relocation must never be the step that loses the projects.
 *
 *  Refuses outright while the SQLite store is the authority. That database is
 *  the whole project store (documents, FTS, semantic vectors) plus its import
 *  receipt, and copying a live WAL-mode database with a plain file copy can
 *  produce a torn snapshot. Moving it safely needs a quiesced backup taken
 *  under the store lock, which belongs in a follow-up rather than behind a
 *  settings field that looks harmless. */
export async function relocateDataDir(
  source: string,
  target: string,
  log: (msg: string) => void,
  sqliteActive: boolean,
): Promise<RelocationOutcome> {
  if (source === target) return { copiedEntries: 0 };
  if (sqliteActive) {
    log('[data-dir] relocation refused: the SQLite project store is active');
    return { refused: 'sqlite-store-active', copiedEntries: 0 };
  }
  let copiedEntries = 0;
  for (const entry of RELOCATED_ENTRIES) {
    const from = join(source, entry);
    if (!existsSync(from)) continue;
    const to = join(target, entry);
    if (entry === 'upload-post-publishes.json') {
      // A previously used destination also owns permanent duplicate protection.
      // Merge both histories instead of the generic "already present" skip below.
      if (await mergePublishLedgers(from, to)) copiedEntries += 1;
      continue;
    }
    if (existsSync(to)) {
      const existing = await readdir(to).catch(() => ['?']);
      if (existing.length > 0) {
        log(`[data-dir] skipped ${entry}: already present in the new directory`);
        continue;
      }
    }
    // Copy aside, then rename into place. A relocation interrupted midway (disk
    // full, power loss, quit) must never leave a half-copied store looking
    // complete: the entry either exists whole or not at all, so the next attempt
    // sees an absent destination and retries from scratch instead of adopting a
    // partial one. Leftover staging directories are cleaned up on the retry.
    const staging = `${to}.incoming`;
    await rm(staging, { recursive: true, force: true });
    await mkdir(dirname(to), { recursive: true });
    try {
      await cp(from, staging, { recursive: true, force: false, errorOnExist: false });
      await rm(to, { recursive: true, force: true });
      await rename(staging, to);
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
    copiedEntries += 1;
  }
  if (copiedEntries > 0) log(`[data-dir] copied ${copiedEntries} entries: ${source} → ${target}`);
  return { copiedEntries };
}

/** Upload directory the relocated root will resolve to, so the caller can copy
 *  the existing media into it. Mirrors uploadDir()'s layout for a chosen root. */
export function relocatedUploadDir(target: string): string {
  return join(target, 'media', 'uploads');
}

/**
 * Media destination for a data-dir relocation. Setting the field moves media
 * next to the new root; clearing it returns to the default root, whose media
 * dir is checkout-relative and lives OUTSIDE rootDir (mirrors the no-dataDir
 * branch of resolveRuntimeProfile).
 */
export function relocatedMediaDestination(
  target: string | null,
  destination: string,
  defaultUploadDir: string,
): string {
  return target ? relocatedUploadDir(destination) : defaultUploadDir;
}

/** Create the storage root up-front so a first run never races the first write. */
export function ensureDataDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
}
