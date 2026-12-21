import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { CodexAgentToolSpec } from '../../shared/codex-agent.ts';
import type { CodexCommand } from './command.ts';

export async function catalogSupportsToolSearch(
  command: CodexCommand,
  model: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
): Promise<boolean> {
  const { stdout } = await promisify(execFile)(command.executable, command.args, {
    cwd, env, signal, timeout: 3000, maxBuffer: 8 * 1024 * 1024,
    windowsHide: true, windowsVerbatimArguments: command.windowsVerbatimArguments,
  });
  const catalog = JSON.parse(stdout);
  return Array.isArray(catalog?.models) && catalog.models.some((entry: {
    slug?: string; supports_search_tool?: boolean;
  } | null) => entry?.slug === model && entry.supports_search_tool === true);
}

export const ON_DEMAND_TOOL = 'openchatcut_tool';

export function registerCodexTools(tools: readonly CodexAgentToolSpec[], nativeSearch: boolean) {
  const namespaces = new Map<string, string | null>();
  // Older local CLIs otherwise receive the entire catalog on every model step.
  // Only consider schemas already allowed for this turn, never the global catalog.
  const lazy = new Map<string, CodexAgentToolSpec>();
  const compact = !nativeSearch && !tools.some(t => t.name === ON_DEMAND_TOOL)
    && tools.filter(t => t.deferLoading && t.name !== 'ToolSearch').length >= 24;
  const direct = [];
  const deferred = [];
  for (const tool of tools) {
    if (nativeSearch && tool.name === 'ToolSearch') continue;
    const spec = {
      type: 'function',
      name: tool.name,
      description: tool.description ?? tool.name,
      inputSchema: tool.inputSchema,
    };
    if (compact && tool.deferLoading && tool.name !== 'ToolSearch' && tool.name !== 'listen_media') {
      lazy.set(tool.name, tool);
      namespaces.set(tool.name, null);
    } else if (nativeSearch && tool.deferLoading) {
      deferred.push({ ...spec, deferLoading: true });
      namespaces.set(tool.name, 'openchatcut');
    } else {
      direct.push(spec);
      namespaces.set(tool.name, null);
    }
  }
  if (lazy.size) {
    direct.push({
      type: 'function', name: ON_DEMAND_TOOL,
      description: 'OpenChatCut tools on demand. Send name alone to read its exact schema, or name and arguments to execute ({} for no arguments). Use ToolSearch to discover operations.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['name'],
        properties: {
          name: { type: 'string', enum: [...lazy.keys()] },
          arguments: { type: 'object', additionalProperties: true },
        },
      },
    });
  }
  const dynamicTools = deferred.length ? [
    ...direct,
    { type: 'namespace', name: 'openchatcut', description: 'OpenChatCut editor tools', tools: deferred },
  ] : direct;
  return { namespaces, dynamicTools, nativeSearch, lazy };
}

export type ToolRegistration = ReturnType<typeof registerCodexTools>;
