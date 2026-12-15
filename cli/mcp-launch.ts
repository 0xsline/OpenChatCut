// Discovering, launching and waiting for the local OpenChatCut MCP endpoint.
// Kept separate from the command so endpoint/launch behavior can be exercised
// without spawning the CLI or touching the real desktop app.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, win32 } from 'node:path';
import { probeMcpEndpoint } from '../server/external-agent/mcp-bridge.ts';

export const MCP_URL_ENV = 'OPENCHATCUT_MCP_URL';
export const MCP_LAUNCH_ENV = 'OPENCHATCUT_MCP_LAUNCH';
export const MCP_LAUNCH_TIMEOUT_ENV = 'OPENCHATCUT_MCP_LAUNCH_TIMEOUT';
export const CANONICAL_MCP_PORT = 5199;
export const DEFAULT_MCP_URL = `http://127.0.0.1:${CANONICAL_MCP_PORT}/api/external-mcp/mcp`;
export const DEFAULT_LAUNCH_TIMEOUT_MS = 60_000;

/** Normalize an explicit endpoint: an origin gets the MCP route appended. */
export function normalizeMcpUrl(input: string): string {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`invalid MCP URL "${input}" (expected http://host:port/api/external-mcp/mcp)`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`invalid MCP URL "${input}" (expected http or https)`);
  }
  if (url.pathname === '/' || url.pathname === '') url.pathname = '/api/external-mcp/mcp';
  return url.toString();
}

export function mcpEndpointCandidates(input: {
  explicitUrl?: string;
  rememberedPort?: number | null;
  canonicalPort?: number;
}): string[] {
  if (input.explicitUrl?.trim()) return [normalizeMcpUrl(input.explicitUrl)];
  const canonical = input.canonicalPort ?? CANONICAL_MCP_PORT;
  const ports = [input.rememberedPort, canonical]
    .filter((port): port is number => typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535);
  return [...new Set(ports)].map((port) => `http://127.0.0.1:${port}/api/external-mcp/mcp`);
}

export interface McpLaunchSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly shell?: boolean;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly description: string;
}

export interface DetectLaunchOptions {
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
  readonly repoRoot?: string | null;
  readonly exists?: (path: string) => boolean;
  readonly readFile?: (path: string) => string;
  readonly nodePath?: string;
}

function packageScripts(root: string, readFile: (path: string) => string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFile(join(root, 'package.json')));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const scripts = (parsed as Record<string, unknown>).scripts;
    return scripts && typeof scripts === 'object' && !Array.isArray(scripts)
      ? scripts as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

/**
 * Find a way to start the app on this machine:
 *  1. installed desktop app for the platform (OpenChatCut.app / OpenChatCut.exe / PATH)
 *  2. development checkout: already-built electron main, else `desktop:dev:shared`
 *     via npm, else the Vite dev server (`dev:shared` equivalent) which serves
 *     the same external-MCP endpoint without needing a built renderer.
 * Explicit `--launch` / OPENCHATCUT_MCP_LAUNCH always wins over detection.
 */
export function detectLaunchSpec(options: DetectLaunchOptions = {}): McpLaunchSpec | null {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();
  const exists = options.exists ?? existsSync;
  const readFile = options.readFile ?? ((path: string) => readFileSync(path, 'utf8'));
  const node = options.nodePath ?? process.execPath;

  const desktopExecutable = (candidates: readonly string[]): string | null => {
    for (const candidate of candidates) {
      if (exists(candidate)) return candidate;
    }
    return null;
  };

  if (platform === 'darwin') {
    const app = desktopExecutable([
      '/Applications/OpenChatCut.app/Contents/MacOS/OpenChatCut',
      join(home, 'Applications', 'OpenChatCut.app', 'Contents', 'MacOS', 'OpenChatCut'),
    ]);
    if (app) return { command: app, args: [], description: `OpenChatCut desktop app (${app})` };
  } else if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA ?? win32.join(home, 'AppData', 'Local');
    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    const app = desktopExecutable([
      win32.join(localAppData, 'Programs', 'OpenChatCut', 'OpenChatCut.exe'),
      win32.join(programFiles, 'OpenChatCut', 'OpenChatCut.exe'),
    ]);
    if (app) return { command: app, args: [], description: `OpenChatCut desktop app (${app})` };
  } else {
    const pathDirs = (env.PATH ?? '').split(':').filter(Boolean);
    const app = desktopExecutable([
      join(home, '.local', 'bin', 'openchatcut'),
      '/usr/bin/openchatcut',
      '/usr/local/bin/openchatcut',
      '/opt/OpenChatCut/openchatcut',
      ...pathDirs.map((dir) => join(dir, 'openchatcut')),
    ]);
    if (app) return { command: app, args: [], description: `OpenChatCut desktop app (${app})` };
  }

  const repoRoot = options.repoRoot;
  if (repoRoot) {
    const scripts = packageScripts(repoRoot, readFile);
    if (scripts) {
      const electronCli = join(repoRoot, 'node_modules', 'electron', 'cli.js');
      const mainBundle = join(repoRoot, 'desktop-dist', 'main.mjs');
      const renderer = join(repoRoot, 'dist', 'index.html');
      const hasScript = (name: string): boolean => typeof scripts[name] === 'string';
      if (exists(electronCli) && exists(mainBundle) && exists(renderer)) {
        return {
          command: node,
          args: [electronCli, resolve(repoRoot, 'desktop-dist', 'main.mjs')],
          cwd: repoRoot,
          env,
          description: 'OpenChatCut development electron app',
        };
      }
      const viteCli = join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js');
      const viteConfig = join(repoRoot, 'config', 'vite.config.ts');
      if (exists(viteCli) && exists(viteConfig)) {
        return {
          command: node,
          args: [viteCli, '--config', 'config/vite.config.ts'],
          cwd: repoRoot,
          env,
          description: 'OpenChatCut development server',
        };
      }
      const npm = platform === 'win32' ? 'npm.cmd' : 'npm';
      if (hasScript('desktop:dev:shared') && exists(renderer)) {
        return {
          command: npm,
          args: ['run', 'desktop:dev:shared'],
          shell: platform === 'win32',
          cwd: repoRoot,
          env,
          description: 'OpenChatCut development electron app (npm run desktop:dev:shared)',
        };
      }
      if (hasScript('dev:shared')) {
        return {
          command: npm,
          args: ['run', 'dev:shared'],
          shell: platform === 'win32',
          cwd: repoRoot,
          env,
          description: 'OpenChatCut development server (npm run dev:shared)',
        };
      }
    }
  }
  return null;
}

export interface LaunchedApp {
  readonly child: ChildProcess;
  /** A spawn error or non-zero early exit, if one has happened. */
  failure(): string | null;
  stop(): void;
}

export function startLaunchSpec(spec: McpLaunchSpec, env: NodeJS.ProcessEnv = process.env): LaunchedApp {
  let failure: string | null = null;
  const child = spawn(spec.command, [...spec.args], {
    cwd: spec.cwd,
    env: spec.env ?? env,
    shell: spec.shell === true,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.once('error', (error) => {
    failure = error.message;
  });
  child.once('exit', (code, signal) => {
    if (code !== 0 && failure === null) {
      failure = signal
        ? `launch process was terminated by ${signal}`
        : `launch process exited with code ${code ?? 'unknown'}`;
    }
  });
  child.unref();
  return {
    child,
    failure: () => failure,
    stop: () => {
      try {
        if (child.exitCode === null && !child.killed) child.kill('SIGTERM');
      } catch {
        // already gone
      }
    },
  };
}

export interface WaitForEndpointInput {
  readonly candidates: readonly string[];
  readonly token: string;
  readonly timeoutMs: number;
  readonly pollMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly launchFailure?: () => string | null;
  readonly onProbe?: (url: string, status: 'reachable' | 'unauthorized' | 'unreachable', detail?: string) => void;
}

export type WaitForEndpointResult =
  | { readonly status: 'reachable' | 'unauthorized'; readonly url: string }
  | { readonly status: 'timeout'; readonly detail: string };

function sleep(ms: number): Promise<void> {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

export async function waitForMcpEndpoint(input: WaitForEndpointInput): Promise<WaitForEndpointResult> {
  const deadline = Date.now() + Math.max(1, input.timeoutMs);
  const pollMs = input.pollMs ?? 250;
  let lastDetail = '';
  let unauthorizedUrl: string | null = null;
  while (Date.now() < deadline) {
    const launchFailure = input.launchFailure?.();
    if (launchFailure) return { status: 'timeout', detail: `launch failed: ${launchFailure}` };
    for (const candidate of input.candidates) {
      const probe = await probeMcpEndpoint(candidate, input.token, {
        timeoutMs: Math.min(1_500, Math.max(200, deadline - Date.now())),
        fetchImpl: input.fetchImpl,
      });
      input.onProbe?.(candidate, probe.status, probe.detail);
      if (probe.status === 'reachable') return { status: 'reachable', url: candidate };
      if (probe.status === 'unauthorized') {
        unauthorizedUrl ??= candidate;
        if (input.candidates.length === 1) return { status: 'unauthorized', url: candidate };
      }
      if (probe.detail) lastDetail = probe.detail;
    }
    if (Date.now() >= deadline) break;
    await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
  if (unauthorizedUrl) return { status: 'unauthorized', url: unauthorizedUrl };
  return {
    status: 'timeout',
    detail: lastDetail ? `last probe: ${lastDetail.slice(0, 240)}` : 'no HTTP response',
  };
}
