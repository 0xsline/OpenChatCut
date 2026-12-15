// `occ mcp` — a stdio MCP server that bridges to the local OpenChatCut HTTP
// endpoint. MCP clients that only spawn stdio commands get a stable entry
// point; when the app is not running this command starts it (package app,
// development electron, or Vite dev server) and waits for the endpoint.
//
// stdout belongs to the MCP protocol: every diagnostic goes to stderr.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flagBoolean, flagText, rejectUnknownFlags, type CommandLine } from '../args.ts';
import { CliError, UsageError } from '../errors.ts';
import { writeStderr } from '../output.ts';
import { GLOBAL_FLAGS } from './common.ts';
import {
  DEFAULT_LAUNCH_TIMEOUT_MS,
  MCP_LAUNCH_ENV,
  MCP_LAUNCH_TIMEOUT_ENV,
  MCP_URL_ENV,
  detectLaunchSpec,
  mcpEndpointCandidates,
  normalizeMcpUrl,
  startLaunchSpec,
  waitForMcpEndpoint,
  type McpLaunchSpec,
} from '../mcp-launch.ts';
import { runtimeProfile } from '../../server/runtime-profile.ts';
import { externalMcpToken } from '../../server/editor-auth.ts';
import { readRememberedPort } from '../../desktop/embedded-port.ts';
import { probeMcpEndpoint, startMcpStdioBridge } from '../../server/external-agent/mcp-bridge.ts';

const FLAGS = [...GLOBAL_FLAGS, 'url', 'launch', 'timeout', 'no-launch', 'token'] as const;

function repositoryRoot(): string | null {
  let directory = dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 5; depth += 1) {
    if (existsSync(join(directory, 'package.json'))
      && existsSync(join(directory, 'cli', 'main.ts'))) return directory;
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

function positiveMs(raw: string, label: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new UsageError(`${label} expects a positive number of milliseconds, got "${raw}"`);
  }
  return value;
}

function parseTimeout(commandLine: CommandLine): number {
  const flag = flagText(commandLine, 'timeout');
  const env = process.env[MCP_LAUNCH_TIMEOUT_ENV]?.trim();
  if (flag !== undefined) return positiveMs(flag, '--timeout');
  if (env) return positiveMs(env, MCP_LAUNCH_TIMEOUT_ENV);
  return DEFAULT_LAUNCH_TIMEOUT_MS;
}

function authMessage(url: string): string {
  return `OpenChatCut is running at ${url}, but rejected the MCP token (HTTP 401). `
    + 'Set OPENCHATCUT_MCP_TOKEN to the token the app uses (or make sure occ runs with the same HOME/profile as the app), then retry.';
}

function endpointCandidates(explicitUrl: string | undefined): string[] {
  if (explicitUrl?.trim()) return [normalizeMcpUrl(explicitUrl)];
  // Match the desktop server's port affinity: if its last run fell back from
  // 5199, the remembered port is the real endpoint. Probe both that and the
  // documented canonical port.
  let rememberedPort: number | null = null;
  try {
    const profile = runtimeProfile();
    rememberedPort = readRememberedPort(
      profile.mode === 'isolated-dev' ? { profileId: profile.id } : { home: homedir() },
    );
  } catch {
    rememberedPort = null;
  }
  return mcpEndpointCandidates({ rememberedPort });
}

function resolveToken(commandLine: CommandLine): string {
  const explicit = flagText(commandLine, 'token') ?? process.env.OPENCHATCUT_MCP_TOKEN?.trim();
  if (explicit) return explicit;
  // The app persists a stable token for the active profile (or honors
  // OPENCHATCUT_MCP_TOKEN). Reading it creates the same token file the app will
  // use when it is started later, so both sides agree.
  return externalMcpToken();
}

function resolveLaunchSpec(commandLine: CommandLine): McpLaunchSpec | null {
  const override = flagText(commandLine, 'launch')?.trim() || process.env[MCP_LAUNCH_ENV]?.trim();
  if (override) {
    return {
      command: override,
      args: [],
      shell: true,
      description: `--launch command: ${override}`,
    };
  }
  return detectLaunchSpec({ repoRoot: repositoryRoot() });
}

async function findEndpoint(
  candidates: readonly string[],
  token: string,
): Promise<{ readonly reachable?: string; readonly unauthorized?: string }> {
  let unauthorized: string | undefined;
  for (const candidate of candidates) {
    const probe = await probeMcpEndpoint(candidate, token);
    if (probe.status === 'reachable') return { reachable: candidate };
    if (probe.status === 'unauthorized') unauthorized ??= candidate;
  }
  return unauthorized ? { unauthorized } : {};
}

export async function runMcpCommand(commandLine: CommandLine, _json: boolean): Promise<void> {
  rejectUnknownFlags(commandLine, FLAGS);
  const explicitUrl = flagText(commandLine, 'url') ?? process.env[MCP_URL_ENV]?.trim() ?? undefined;
  if (explicitUrl) {
    try {
      normalizeMcpUrl(explicitUrl);
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  }
  const timeoutMs = parseTimeout(commandLine);
  const noLaunch = flagBoolean(commandLine, 'no-launch') || process.env.OPENCHATCUT_MCP_NO_LAUNCH === '1';
  const token = resolveToken(commandLine);
  const candidates = endpointCandidates(explicitUrl);

  const existing = await findEndpoint(candidates, token);
  if (existing.unauthorized) throw new CliError(authMessage(existing.unauthorized));
  let endpoint = existing.reachable ?? null;

  if (!endpoint) {
    if (noLaunch) {
      throw new CliError(
        `OpenChatCut is not reachable at ${candidates.join(', ')}. Start the app, or run occ mcp without --no-launch (or with --launch '<command>').`,
      );
    }
    const spec = resolveLaunchSpec(commandLine);
    if (!spec) {
      throw new CliError(
        `OpenChatCut is not reachable at ${candidates.join(', ')} and no OpenChatCut app or development checkout was found. `
        + 'Start the app first, pass --launch \'<command>\', set OPENCHATCUT_MCP_LAUNCH, or point --url/OPENCHATCUT_MCP_URL at a running instance.',
      );
    }
    writeStderr(`[occ mcp] OpenChatCut is not reachable at ${candidates.join(', ')}; starting ${spec.description}`);
    const launched = startLaunchSpec(spec);
    const waited = await waitForMcpEndpoint({
      candidates,
      token,
      timeoutMs,
      launchFailure: launched.failure,
    });
    if (waited.status === 'timeout') {
      launched.stop();
      throw new CliError(
        `OpenChatCut did not become ready at ${candidates.join(', ')} within ${timeoutMs}ms (${spec.description}). ${waited.detail}. `
        + 'Check that the app starts normally, or pass --launch \'<command>\' / OPENCHATCUT_MCP_LAUNCH with a working launch command.',
      );
    }
    if (waited.status === 'unauthorized') throw new CliError(authMessage(waited.url));
    endpoint = waited.url;
  }

  const bridge = startMcpStdioBridge({
    url: endpoint,
    token,
    log: (line) => writeStderr(line),
  });
  const stop = (): void => { void bridge.close(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await bridge.done;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
