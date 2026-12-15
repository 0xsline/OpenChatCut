// User-supplied desktop whisper.cpp GGML model (issue #127).
//
// Browser-safe: constants/status types are shared by the settings UI, the
// local-ASR readiness layer, the server plugin, and the desktop worker. The
// path itself is persisted machine-locally beside the model cache (never in
// project files/docs) and is only read by the desktop whisper.cpp engine.
export const CUSTOM_GGML_CONFIG_FILE = 'custom-ggml.json';
/** Smallest plausible whisper.cpp GGML model file (tiny quantized is ~32 MB). */
export const CUSTOM_GGML_MIN_BYTES = 1024 * 1024;
/** Large unquantized whisper models are ~3 GB; leave headroom for fine-tunes. */
export const CUSTOM_GGML_MAX_BYTES = 16 * 1024 * 1024 * 1024;
export const CUSTOM_GGML_MAX_PATH_LENGTH = 4_096;

/**
 * whisper.cpp's `GGML_FILE_MAGIC` (0x67676d6c, "ggml") as stored little-endian.
 * Some tools call these four bytes "lmgg" when they print the raw file header.
 */
export const CUSTOM_GGML_MAGIC = Object.freeze([0x6c, 0x6d, 0x67, 0x67] as const);
/** GGUF files share the `.bin` extension but the bundled whisper.cpp rejects them. */
export const GGUF_MAGIC = Object.freeze([0x47, 0x47, 0x55, 0x46] as const);

export type CustomGgmlErrorCode =
  | 'path-empty'
  | 'path-too-long'
  | 'path-invalid'
  | 'path-not-absolute'
  | 'not-found'
  | 'not-readable'
  | 'not-a-file'
  | 'too-small'
  | 'too-large'
  | 'truncated'
  | 'invalid-magic'
  | 'gguf-unsupported'
  | 'invalid-header'
  | 'config-invalid'
  | 'write-failed';

export interface CustomGgmlValidationResult {
  readonly ok: boolean;
  readonly path?: string;
  readonly fileName?: string;
  readonly sizeBytes?: number;
  readonly code?: CustomGgmlErrorCode;
  readonly message?: string;
}

/**
 * What GET/POST /api/asr-models report for the optional desktop-only model.
 * `configured` stays true even when `valid` is false so Settings can explain
 * the failure and offer Clear; the built-in catalog is never affected.
 */
export interface CustomGgmlModelStatus {
  readonly configured: boolean;
  readonly valid: boolean;
  readonly path?: string;
  readonly fileName?: string;
  readonly sizeBytes?: number;
  readonly errorCode?: CustomGgmlErrorCode;
  readonly error?: string;
}
