import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, resolve, sep } from 'node:path';

const VERSION_TIMEOUT_MS = 10_000;
const VERSION_OUTPUT_LIMIT = 16 * 1024;
const CMD_META_PATTERN = /([()\][%!^"`<>&|;, *?])/g;
const NODE_CMD_SHIM_PATTERN = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i;

const CHILD_ENV_NAMES = [
  'PATH', 'Path', 'PATHEXT',
  'HOME', 'USER', 'LOGNAME', 'USERPROFILE', 'USERNAME',
  'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
  'SystemRoot', 'WINDIR', 'COMSPEC', 'ComSpec',
  'TMPDIR', 'TMP', 'TEMP',
  'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_ENV_PROXY',
  'NO_COLOR', 'FORCE_COLOR',
] as const;

const CHILD_ENV_PREFIXES = ['ANTIGRAVITY_', 'AGY_', 'XDG_'] as const;

/**
 * Allowlisted environment for `agy` subprocesses (`--version` and `acp --stdio --sandbox`).
 * Never leaks unrelated provider API keys (OpenAI, Anthropic, Gemini, LLM_*, etc.).
 */
export function antigravityChildEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const name of CHILD_ENV_NAMES) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (CHILD_ENV_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      environment[name] = value;
    }
  }
  return environment;
}

export interface AntigravityCommand {
  readonly executable: string;
  readonly args: readonly string[];
  readonly windowsVerbatimArguments?: boolean;
}

export interface AntigravityInstallation {
  readonly installed: boolean;
  readonly path: string | null;
  readonly version: string | null;
}

function escapeCmdCommand(value: string): string {
  return value.replace(CMD_META_PATTERN, '^$1');
}

function escapeCmdArgument(value: string, doubleEscapeMeta: boolean): string {
  let escaped = value
    .replace(/(?=(\\+?)?)\1"/g, '$1$1\\"')
    .replace(/(?=(\\+?)?)\1$/, '$1$1');
  escaped = `"${escaped}"`.replace(CMD_META_PATTERN, '^$1');
  return doubleEscapeMeta ? escaped.replace(CMD_META_PATTERN, '^$1') : escaped;
}

/** Windows-safe spawn command builder for .cmd/.bat shims. */
export function antigravityCommand(
  executable: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): AntigravityCommand {
  if (platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(executable)) {
    return { executable, args };
  }
  const commandPrompt = process.env.ComSpec
    || `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\cmd.exe`;
  const doubleEscapeMeta = NODE_CMD_SHIM_PATTERN.test(executable);
  const shellCommand = [
    escapeCmdCommand(executable),
    ...args.map((arg) => escapeCmdArgument(arg, doubleEscapeMeta)),
  ].join(' ');
  return {
    executable: commandPrompt,
    args: ['/d', '/s', '/c', `"${shellCommand}"`],
    windowsVerbatimArguments: true,
  };
}

function executableNames(name = 'agy'): string[] {
  if (process.platform !== 'win32' || /\.(?:exe|cmd|bat)$/i.test(name)) return [name];
  return [`${name}.exe`, `${name}.cmd`, `${name}.bat`];
}

function pathCandidates(name: string): string[] {
  const entries = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  return entries.flatMap((entry) => executableNames(name).map((file) => join(entry, file)));
}

function configuredCandidates(): string[] {
  const configured = process.env.OPENCHATCUT_AGY_PATH?.trim();
  if (!configured) return [];
  if (isAbsolute(configured) || configured.includes(sep) || configured.includes('/')) {
    return [resolve(configured)];
  }
  return pathCandidates(configured);
}

function commonCandidates(): string[] {
  const home = homedir();
  if (process.platform === 'win32') {
    return [
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : '',
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'agy', 'agy.exe') : '',
      process.env.USERPROFILE ? join(process.env.USERPROFILE, '.local', 'bin', 'agy.exe') : '',
      process.env.APPDATA ? join(process.env.APPDATA, 'npm', 'agy.cmd') : '',
    ].filter(Boolean);
  }
  return [
    join(home, '.local', 'bin', 'agy'),
    '/usr/local/bin/agy',
    '/opt/homebrew/bin/agy',
    '/usr/bin/agy',
  ];
}

async function isExecutableFile(candidate: string): Promise<boolean> {
  try {
    const info = await stat(candidate);
    if (!info.isFile()) return false;
    if (process.platform !== 'win32') await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function resolveAntigravityCli(): Promise<string | null> {
  const candidates = [
    ...configuredCandidates(),
    ...pathCandidates('agy'),
    ...commonCandidates(),
  ];
  const unique = [...new Set(candidates)];
  const checks = await Promise.all(unique.map(async (candidate) => ({
    candidate,
    executable: await isExecutableFile(candidate),
  })));
  return checks.find((check) => check.executable)?.candidate ?? null;
}

function parseVersion(output: string): string | null {
  const match = output.match(/\b(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/);
  return match?.[1] ?? null;
}

async function readVersion(path: string): Promise<string | null> {
  const command = antigravityCommand(path, ['--version']);
  const { promise, resolve: done } = Promise.withResolvers<string | null>();
  execFile(command.executable, command.args, {
    env: antigravityChildEnvironment(),
    encoding: 'utf8',
    timeout: VERSION_TIMEOUT_MS,
    maxBuffer: VERSION_OUTPUT_LIMIT,
    windowsHide: true,
    windowsVerbatimArguments: command.windowsVerbatimArguments,
  }, (error, stdout, stderr) => {
    done(error ? null : parseVersion(`${stdout}\n${stderr}`));
  });
  return promise;
}

export async function inspectAntigravityInstallation(): Promise<AntigravityInstallation> {
  const path = await resolveAntigravityCli();
  if (!path) return { installed: false, path: null, version: null };
  const version = await readVersion(path);
  return { installed: true, path, version };
}
