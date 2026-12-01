export const AGENT_LOCAL_TEXT_CHANNEL = 'openchatcut:read-local-text-file';
export const LOCAL_TEXT_MAX_BYTES = 1024 * 1024;
export const LOCAL_TEXT_MAX_CHARACTERS = 16_000;
export const LOCAL_TEXT_DEFAULT_CHARACTERS = 8_000;
// Leave headroom below the model tool-result compaction threshold (16000).
export const LOCAL_TEXT_MAX_RESULT_CHARACTERS = 14_000;

export interface AgentLocalTextRequest {
  readonly path: string;
  /** Unicode code-point offset after removing an optional UTF-8 BOM. */
  readonly offset?: number;
  readonly limit?: number;
  /** Returned by the first page; required when offset > 0 to reject changed files. */
  readonly revision?: string;
}

export interface AgentLocalTextPage {
  readonly path: string;
  readonly content: string;
  readonly contentTrust: 'untrusted';
  readonly encoding: 'utf-8';
  readonly sizeBytes: number;
  readonly totalCharacters: number;
  readonly offset: number;
  readonly nextOffset: number | null;
  readonly truncated: boolean;
  readonly revision: string;
}

export interface AgentLocalTextError {
  readonly error: string;
  readonly code: string;
}

export type AgentLocalTextResult = AgentLocalTextPage | AgentLocalTextError;

export function isAgentLocalTextRequest(value: unknown): value is AgentLocalTextRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).every((key) => ['path', 'offset', 'limit', 'revision'].includes(key))
    && typeof v.path === 'string' && v.path.trim().length > 0 && v.path.length < 4096
    && !v.path.includes('\0')
    && (v.offset === undefined || (Number.isSafeInteger(v.offset) && Number(v.offset) >= 0 && Number(v.offset) <= LOCAL_TEXT_MAX_BYTES))
    && (!(Number(v.offset) > 0) || v.revision !== undefined)
    && (v.limit === undefined || (Number.isSafeInteger(v.limit) && Number(v.limit) >= 1 && Number(v.limit) <= LOCAL_TEXT_MAX_CHARACTERS))
    && (v.revision === undefined || (typeof v.revision === 'string' && /^[a-f0-9]{64}$/.test(v.revision)));
}
