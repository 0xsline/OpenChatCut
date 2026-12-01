import { isAgentLocalTextRequest, type AgentLocalTextRequest, type AgentLocalTextResult } from '../../../shared/agent-local-text';
import { readLocalTextFileOverHttp } from '../../media/localMediaServerApi';

export interface LocalTextApi {
  readLocalTextFile?(request: AgentLocalTextRequest): Promise<AgentLocalTextResult>;
}

const LOCAL_TEXT_ERROR_CODES = new Set([
  'INVALID_REQUEST', 'INVALID_PATH', 'UNSUPPORTED_FILE_TYPE', 'UNSAFE_PATH', 'NOT_A_FILE',
  'FILE_TOO_LARGE', 'UNSUPPORTED_ENCODING', 'BINARY_FILE', 'FILE_CHANGED', 'INVALID_OFFSET',
  'RESULT_BUDGET_EXCEEDED', 'PATH_OUTSIDE_IMPORT_ROOTS', 'FILE_NOT_FOUND', 'PERMISSION_DENIED',
  'READ_FAILED', 'IMPORT_ROOTS_NOT_CONFIGURED',
]);

export async function readLocalTextFileResult(
  args: Record<string, unknown>, api: LocalTextApi,
): Promise<Record<string, unknown>> {
  if (!isAgentLocalTextRequest(args)) return { error: 'invalid local text request', code: 'INVALID_REQUEST' };
  if (!api.readLocalTextFile) return { error: 'read_local_text_file is not available on this host', code: 'UNAVAILABLE' };
  try {
    const result = await api.readLocalTextFile(args);
    return 'error' in result ? { ...result } : { ok: true, ...result };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return { error: 'unable to read local text file',
      code: typeof code === 'string' && LOCAL_TEXT_ERROR_CODES.has(code) ? code : 'READ_FAILED' };
  }
}

export async function execLocalTextTool(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (name !== 'read_local_text_file') return { error: `unknown tool ${name}` };
  const bridge = typeof window === 'undefined' ? undefined
    : window.openChatCutDesktop;
  const api = bridge ?? (typeof window === 'undefined' ? {} : { readLocalTextFile: readLocalTextFileOverHttp });
  return readLocalTextFileResult(args, api);
}
