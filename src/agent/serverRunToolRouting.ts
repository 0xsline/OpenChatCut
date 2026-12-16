import { suggestTools } from '../decision/routing';
import { ASK_MODE_TOOL_SCHEMAS } from './ask-mode-tools';
import { MAX_SERVER_RUN_BODY_BYTES, type ServerRunPayload } from './serverRunProtocol';
import { isReadOnlyRoutingHint } from './tool-activation';
import { routedToolSelection } from './tool-routing';
import { TOOL_SCHEMAS } from './tools';

// Resolve once before admission. The browser, durable snapshot and server all get the
// same ordered catalog, including on resume. Never route the expanded attachment text.
export async function supplementTools(payload: ServerRunPayload, trimmed: string, signal: AbortSignal): Promise<ServerRunPayload> {
  const readOnly = payload.askOnly || isReadOnlyRoutingHint(trimmed);
  const route = routedToolSelection(trimmed, readOnly);
  if (!route.overflow && route.names.size && (route.matchedGroupCount > 1 || trimmed.length < 12)) return payload;
  const catalog = payload.askOnly ? ASK_MODE_TOOL_SCHEMAS : TOOL_SCHEMAS;
  const names = new Set(payload.tools.map(tool => tool.name));
  const eligible = (readOnly ? ASK_MODE_TOOL_SCHEMAS : catalog).filter(tool => !names.has(tool.name));
  const extra = await suggestTools(trimmed, eligible, signal);
  if (!extra.length) return payload;
  for (const tool of extra) names.add(tool.name);
  const tools = catalog.filter(tool => names.has(tool.name));
  const next = { ...payload, tools };
  if (new TextEncoder().encode(JSON.stringify(next)).length > MAX_SERVER_RUN_BODY_BYTES) return payload;
  return next;
}
