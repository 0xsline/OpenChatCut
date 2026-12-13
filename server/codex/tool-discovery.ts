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

export function registerCodexTools(tools: readonly CodexAgentToolSpec[], nativeSearch: boolean) {
  const namespaces = new Map<string, string | null>();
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
    if (nativeSearch && tool.deferLoading) {
      deferred.push({ ...spec, deferLoading: true });
      namespaces.set(tool.name, 'openchatcut');
    } else {
      direct.push(spec);
      namespaces.set(tool.name, null);
    }
  }
  const dynamicTools = deferred.length ? [
    ...direct,
    { type: 'namespace', name: 'openchatcut', description: 'OpenChatCut editor tools', tools: deferred },
  ] : direct;
  return { namespaces, dynamicTools, nativeSearch };
}

export type ToolRegistration = ReturnType<typeof registerCodexTools>;
