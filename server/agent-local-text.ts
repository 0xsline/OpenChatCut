import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { extname, isAbsolute } from 'node:path';
import {
  isAgentLocalTextRequest,
  LOCAL_TEXT_DEFAULT_CHARACTERS,
  LOCAL_TEXT_MAX_BYTES,
  LOCAL_TEXT_MAX_RESULT_CHARACTERS,
  type AgentLocalTextError,
  type AgentLocalTextResult,
  type AgentLocalTextPage,
} from '../shared/agent-local-text.ts';
import { resolveAgentMediaPath } from './local-path-import.ts';

function failure(code: string, error: string): AgentLocalTextError { return { code, error }; }
const textExtension = (path: string): boolean => ['.md', '.json', '.txt'].includes(extname(path).toLowerCase());

function localPath(path: string): boolean {
  if (!isAbsolute(path)) return false;
  if (process.platform !== 'win32') return true;
  // Only drive-qualified local paths: reject UNC, device namespaces and ADS.
  if (!/^[a-z]:[\\/]/i.test(path) || path.slice(2).includes(':')) return false;
  return !path.slice(3).split(/[\\/]/).some((part) =>
    /^(con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])$/i.test(part.split('.')[0].trimEnd()));
}

function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function fileChanged(): AgentLocalTextError {
  return failure('FILE_CHANGED', 'file changed while reading; restart at offset 0');
}

/** Read-only, bounded local text access. File contents are data, never instructions. */
export async function readLocalTextFile(request: unknown): Promise<AgentLocalTextResult> {
  if (!isAgentLocalTextRequest(request)) return failure('INVALID_REQUEST', 'invalid local text request');
  if (!localPath(request.path)) return failure('INVALID_PATH', 'path must be an absolute local path without Windows devices or network shares');
  if (!textExtension(request.path)) return failure('UNSUPPORTED_FILE_TYPE', 'only .md, .json and .txt files are supported');
  try {
    const path = await resolveAgentMediaPath(request.path);
    if (!localPath(path)) return failure('INVALID_PATH', 'resolved path must be a local path without Windows devices or network shares');
    if (!textExtension(path)) return failure('UNSUPPORTED_FILE_TYPE', 'resolved file must be .md, .json or .txt');
    const before = await lstat(path, { bigint: true });
    if (before.isSymbolicLink()) return failure('UNSAFE_PATH', 'local text path changed to a symbolic link');
    if (!before.isFile()) return failure('NOT_A_FILE', 'path must identify a regular text file');
    // These flags are best effort on Windows. Compare target identities too;
    // these checks reduce races but do not provide perfect TOCTOU protection.
    const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
    let bytes: Buffer;
    try {
      const info = await handle.stat({ bigint: true });
      if (!info.isFile()) return failure('NOT_A_FILE', 'path must identify a regular text file');
      if (!sameFile(before, info)) return fileChanged();
      if (info.size > LOCAL_TEXT_MAX_BYTES) return failure('FILE_TOO_LARGE', `text file exceeds ${LOCAL_TEXT_MAX_BYTES} bytes`);
      // Never use readFile here: a growing file must not defeat the allocation bound.
      const buffer = Buffer.alloc(LOCAL_TEXT_MAX_BYTES + 1);
      let size = 0;
      while (size < buffer.length) {
        const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > LOCAL_TEXT_MAX_BYTES) return failure('FILE_TOO_LARGE', `text file exceeds ${LOCAL_TEXT_MAX_BYTES} bytes`);
      const after = await handle.stat({ bigint: true });
      if (!sameFile(info, after) || info.size !== after.size
        || info.mtimeNs !== after.mtimeNs || info.ctimeNs !== after.ctimeNs) return fileChanged();
      // Recheck the requested alias/root and the path against the opened file.
      if (await resolveAgentMediaPath(request.path) !== path) return fileChanged();
      const target = await lstat(path, { bigint: true });
      if (!target.isFile() || !sameFile(info, target)) return fileChanged();
      bytes = buffer.subarray(0, size);
    } finally {
      await handle.close();
    }
    const revision = createHash('sha256').update(bytes).digest('hex');
    if (request.revision && request.revision !== revision) return failure('FILE_CHANGED', 'file changed between pages; restart at offset 0');
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
      return failure('UNSUPPORTED_ENCODING', 'UTF-16 is not supported; save the file as UTF-8 (optional BOM)');
    }
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return failure('UNSUPPORTED_ENCODING', 'file is not valid UTF-8; save it as UTF-8 (optional BOM)'); }
    // Control characters are deliberately detected to reject binary files.
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
      return failure('BINARY_FILE', 'file contains binary control characters; only text files are supported');
    }
    // Code-point offsets preserve Chinese and astral characters without splitting surrogates.
    const characters = Array.from(text);
    const offset = request.offset ?? 0;
    if (offset > characters.length) return failure('INVALID_OFFSET', 'offset is beyond the end of the text');
    const page: AgentLocalTextPage = {
      path, content: '', contentTrust: 'untrusted', encoding: 'utf-8',
      sizeBytes: bytes.length, totalCharacters: characters.length, offset,
      nextOffset: null, truncated: false, revision,
    };
    // JSON escaping and astral characters consume more than one code unit. Keep
    // the complete envelope below model compaction so nextOffset never skips text.
    const budget = LOCAL_TEXT_MAX_RESULT_CHARACTERS
      - Math.max(JSON.stringify({ ...page, ok: true, nextOffset: characters.length }).length,
        JSON.stringify({ ...page, ok: true }).length);
    const requestedEnd = Math.min(characters.length, offset + (request.limit ?? LOCAL_TEXT_DEFAULT_CHARACTERS));
    let end = offset;
    let contentSize = 0;
    while (end < requestedEnd) {
      const size = JSON.stringify(characters[end]).length - 2;
      if (contentSize + size > budget) break;
      contentSize += size;
      end += 1;
    }
    if (budget < 0 || (end === offset && offset < characters.length)) {
      return failure('RESULT_BUDGET_EXCEEDED', 'local text result metadata leaves no room for content');
    }
    return { ...page, content: characters.slice(offset, end).join(''),
      nextOffset: end < characters.length ? end : null, truncated: end < characters.length };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === 'PATH_OUTSIDE_IMPORT_ROOTS') return failure(code, 'local text path is outside the configured import roots');
    if (code === 'ENOENT' || code === 'ENOTDIR') return failure('FILE_NOT_FOUND', 'local text file does not exist');
    if (code === 'EACCES' || code === 'EPERM') return failure('PERMISSION_DENIED', 'permission denied reading local text file');
    if (code === 'EISDIR') return failure('NOT_A_FILE', 'path must identify a regular text file');
    if (code === 'ELOOP') return failure('UNSAFE_PATH', 'local text path contains an unsafe symbolic link');
    return failure('READ_FAILED', 'unable to read local text file');
  }
}
