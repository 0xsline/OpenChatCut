// Node-only validation and machine-local persistence for a user-supplied
// whisper.cpp GGML model (issue #127).
//
// The selection is a single absolute path stored in `<model cache>/custom-ggml.json`
// (0600, atomic write) — beside the downloaded model cache, under the user's
// data root. The referenced model file is opened READ-ONLY and only its first
// bytes are inspected; clearing the selection never deletes the user's file.
import { open, mkdir, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import {
  CUSTOM_GGML_CONFIG_FILE,
  CUSTOM_GGML_MAGIC,
  CUSTOM_GGML_MAX_BYTES,
  CUSTOM_GGML_MAX_PATH_LENGTH,
  CUSTOM_GGML_MIN_BYTES,
  GGUF_MAGIC,
  type CustomGgmlErrorCode,
  type CustomGgmlModelStatus,
  type CustomGgmlValidationResult,
} from '../../shared/asr-models-custom.ts';
import { atomicWriteFile } from './project-store-durable.ts';

export function customGgmlConfigPath(cacheDir: string): string {
  return join(cacheDir, CUSTOM_GGML_CONFIG_FILE);
}

function failure(
  code: CustomGgmlErrorCode,
  message: string,
  path?: string,
): CustomGgmlValidationResult {
  return { ok: false, code, message, ...(path ? { path } : {}) };
}

export function normalizeCustomGgmlPath(
  raw: string,
  home: string = homedir(),
): { readonly ok: true; readonly path: string } | CustomGgmlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return failure('path-empty', 'Choose a whisper.cpp GGML model file first.');
  }
  if (trimmed.length > CUSTOM_GGML_MAX_PATH_LENGTH) {
    return failure('path-too-long', `The model path is longer than ${CUSTOM_GGML_MAX_PATH_LENGTH} characters.`);
  }
  if (/[\0\r\n]/.test(trimmed)) {
    return failure('path-invalid', 'The model path contains invalid characters.');
  }
  let expanded = trimmed;
  if (expanded === '~') expanded = home;
  else if (expanded.startsWith('~/') || expanded.startsWith('~\\')) {
    expanded = join(home, expanded.slice(2));
  }
  if (!isAbsolute(expanded)) {
    return failure('path-not-absolute', `The model path must be absolute (got "${trimmed}").`);
  }
  return { ok: true, path: resolve(expanded) };
}

function hasMagic(header: Uint8Array, magic: readonly number[]): boolean {
  if (header.length < magic.length) return false;
  return magic.every((byte, index) => header[index] === byte);
}

/**
 * Pure header check on the bytes read from the model file. Exported so verify
 * can pin the GGML magic, GGUF rejection, truncation and hparams sanity checks
 * without touching a real model.
 */
export function validateGgmlHeader(
  header: Uint8Array,
  sizeBytes: number,
  filePath?: string,
): CustomGgmlValidationResult {
  const displayPath = filePath;
  if (sizeBytes < CUSTOM_GGML_MIN_BYTES) {
    return failure(
      'too-small',
      `The file is only ${sizeBytes} bytes; a whisper.cpp GGML model needs at least ${CUSTOM_GGML_MIN_BYTES} bytes.`,
      displayPath,
    );
  }
  if (sizeBytes > CUSTOM_GGML_MAX_BYTES) {
    return failure(
      'too-large',
      `The file is ${sizeBytes} bytes; that is larger than any supported whisper.cpp GGML model.`,
      displayPath,
    );
  }
  if (hasMagic(header, GGUF_MAGIC)) {
    return failure(
      'gguf-unsupported',
      'This is a GGUF model, which the bundled whisper.cpp does not load. Choose a GGML whisper.cpp .bin file (for example a ggml-*.bin downloaded by voicebox).',
      displayPath,
    );
  }
  if (!hasMagic(header, CUSTOM_GGML_MAGIC)) {
    return failure(
      'invalid-magic',
      'This file is not a whisper.cpp GGML model (invalid header magic). Choose a ggml-*.bin file such as a voicebox Whisper download.',
      displayPath,
    );
  }
  // Legacy GGML whisper format: magic followed by 11 little-endian int32
  // hparams (n_vocab, n_audio_ctx, n_audio_state, n_audio_head, n_audio_layer,
  // n_text_ctx, n_text_state, n_text_head, n_text_layer, n_mels, ftype).
  if (header.length < 4 + 11 * 4) {
    return failure(
      'truncated',
      'The GGML header is truncated; the model file is incomplete or damaged.',
      displayPath,
    );
  }
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const ints = Array.from({ length: 11 }, (_, index) => view.getInt32(4 + index * 4, true));
  const [nVocab, nAudioCtx, nAudioState, nAudioHead, nAudioLayer,
    nTextCtx, nTextState, nTextHead, nTextLayer, nMels, ftype] = ints as [
      number, number, number, number, number, number, number, number, number, number, number,
    ];
  const sane = nVocab >= 1_000 && nVocab <= 1_000_000
    && nAudioCtx >= 1 && nAudioCtx <= 1_000_000
    && nAudioState >= 1 && nAudioState <= 1_000_000
    && nAudioHead >= 1 && nAudioHead <= 4_096
    && nAudioLayer >= 1 && nAudioLayer <= 1_024
    && nTextCtx >= 1 && nTextCtx <= 1_000_000
    && nTextState >= 1 && nTextState <= 1_000_000
    && nTextHead >= 1 && nTextHead <= 4_096
    && nTextLayer >= 1 && nTextLayer <= 1_024
    && nMels >= 1 && nMels <= 4_096
    && ftype >= 0 && ftype <= 1_000_000;
  if (!sane) {
    return failure(
      'invalid-header',
      'The file has GGML magic but not plausible Whisper model parameters; choose a Whisper GGML model file.',
      displayPath,
    );
  }
  return {
    ok: true,
    ...(displayPath ? { path: displayPath, fileName: basename(displayPath) } : {}),
    sizeBytes,
  };
}

/** Validate one user-supplied path with a read-only open (never writes/deletes it). */
export async function validateCustomGgmlFile(
  rawPath: string,
  home: string = homedir(),
): Promise<CustomGgmlValidationResult> {
  const normalized = normalizeCustomGgmlPath(rawPath, home);
  if (!normalized.ok || !('path' in normalized) || typeof normalized.path !== 'string') {
    return normalized as CustomGgmlValidationResult;
  }
  const filePath = normalized.path;
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(filePath, 'r');
    const info = await handle.stat();
    if (!info.isFile()) {
      return failure(
        'not-a-file',
        `The model path is not a regular file: ${filePath}. Choose a ggml-*.bin model file.`,
        filePath,
      );
    }
    if (info.size < CUSTOM_GGML_MIN_BYTES) {
      return failure(
        'too-small',
        `The model file is too small (${info.size} bytes). Choose a complete whisper.cpp GGML model file.`,
        filePath,
      );
    }
    if (info.size > CUSTOM_GGML_MAX_BYTES) {
      return failure(
        'too-large',
        `The model file is too large (${info.size} bytes). Choose a whisper.cpp GGML model file.`,
        filePath,
      );
    }
    const header = Buffer.alloc(4 + 11 * 4);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    return validateGgmlHeader(header.subarray(0, bytesRead), info.size, filePath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return failure(
        'not-found',
        `The model file was not found: ${filePath}. Choose the custom GGML file again or clear the selection.`,
        filePath,
      );
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return failure(
        'not-readable',
        `The model file cannot be read (permission denied): ${filePath}. Check its permissions or choose another file.`,
        filePath,
      );
    }
    if (code === 'EISDIR') {
      return failure(
        'not-a-file',
        `The model path is a directory, not a file: ${filePath}. Choose a ggml-*.bin model file.`,
        filePath,
      );
    }
    return failure(
      'not-readable',
      `The model file cannot be read: ${filePath}. ${error instanceof Error ? error.message : String(error)}`,
      filePath,
    );
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

interface StoredSelection {
  readonly configured: boolean;
  readonly path?: string;
  readonly error?: string;
}

async function readStoredSelection(cacheDir: string): Promise<StoredSelection> {
  try {
    const text = await readFile(customGgmlConfigPath(cacheDir), 'utf8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return {
        configured: true,
        error: 'The custom GGML setting is damaged. Choose the file again or clear the selection in Settings → Local Models → Local Transcription.',
      };
    }
    if (typeof parsed !== 'object' || parsed === null
      || typeof (parsed as { path?: unknown }).path !== 'string'
      || (parsed as { path: string }).path.trim() === '') {
      return {
        configured: true,
        error: 'The custom GGML setting is missing its path. Choose the file again or clear the selection in Settings → Local Models → Local Transcription.',
      };
    }
    return { configured: true, path: (parsed as { path: string }).path };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { configured: false };
    return {
      configured: true,
      error: 'The custom GGML setting cannot be read. Choose the file again or clear the selection in Settings → Local Models → Local Transcription.',
    };
  }
}

/**
 * Validate and persist a custom GGML path. A failed validation leaves any
 * previously saved selection untouched (except a damaged config is left as-is
 * until the user saves a valid file or clears it).
 */
export async function saveCustomGgmlConfig(
  cacheDir: string,
  rawPath: string,
): Promise<CustomGgmlValidationResult> {
  const validation = await validateCustomGgmlFile(rawPath);
  if (!validation.ok || !validation.path) return validation;
  try {
    await mkdir(cacheDir, { recursive: true });
    await atomicWriteFile(
      customGgmlConfigPath(cacheDir),
      `${JSON.stringify({ path: validation.path }, null, 2)}\n`,
      { mode: 0o600 },
    );
  } catch (error) {
    return failure(
      'write-failed',
      `Could not save the custom GGML selection: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return validation;
}

/** Clear the saved selection only; the user's model file is never touched. */
export async function clearCustomGgmlConfig(cacheDir: string): Promise<void> {
  await rm(customGgmlConfigPath(cacheDir), { force: true });
}

/** Startup/switch validation state for the GET response and the desktop service. */
export async function inspectCustomGgmlConfig(cacheDir: string): Promise<CustomGgmlModelStatus> {
  const stored = await readStoredSelection(cacheDir);
  if (!stored.configured) return { configured: false, valid: false };
  if (!stored.path) {
    return {
      configured: true,
      valid: false,
      errorCode: 'config-invalid',
      error: stored.error ?? 'The custom GGML setting is invalid. Choose the file again or clear the selection.',
    };
  }
  const validation = await validateCustomGgmlFile(stored.path);
  if (!validation.ok) {
    return {
      configured: true,
      valid: false,
      path: validation.path ?? stored.path,
      ...(validation.code ? { errorCode: validation.code } : {}),
      error: validation.message ?? 'The custom GGML model file is invalid. Choose the file again or clear the selection.',
    };
  }
  return {
    configured: true,
    valid: true,
    path: validation.path,
    fileName: validation.fileName,
    sizeBytes: validation.sizeBytes,
  };
}
