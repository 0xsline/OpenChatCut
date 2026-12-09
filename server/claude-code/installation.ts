import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { unpackedPath } from '../media-binaries.ts';
import { claudeCodeCommand } from './command.ts';

const VERSION_TIMEOUT_MS = 10_000;
const VERSION_OUTPUT_LIMIT = 16 * 1024;
/**
 * Floor required by `@anthropic-ai/claude-agent-sdk` (`--await-initialize` /
 * `mcpServersDelivery: 'initialize'` requires Claude Code 2.1.326 or newer).
 */
export const MINIMUM_CLAUDE_CODE_VERSION = '2.1.326';

export interface ClaudeCodeInstallation {
  readonly installed: boolean;
  readonly supported: boolean;
  readonly path: string | null;
  readonly version: string | null;
}

function executableNames(name = 'claude'): string[] {
  if (process.platform !== 'win32') return [name];
  if (/\.exe$/i.test(name)) return [name];
  if (/\.(?:cmd|bat)$/i.test(name)) return [];
  return [`${name}.exe`];
}

function pathCandidates(name: string): string[] {
  const entries = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  return entries.flatMap((entry) => executableNames(name).map((file) => join(entry, file)));
}

function configuredCandidates(): string[] {
  const configured = process.env.OPENCHATCUT_CLAUDE_CODE_PATH?.trim();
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
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'claude', 'claude.exe') : '',
      process.env.USERPROFILE ? join(process.env.USERPROFILE, '.local', 'bin', 'claude.exe') : '',
    ].filter(Boolean);
  }
  return [
    join(home, '.local', 'bin', 'claude'),
    join(home, '.npm-global', 'bin', 'claude'),
    join(home, '.bun', 'bin', 'claude'),
    join(home, '.volta', 'bin', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    '/usr/bin/claude',
  ];
}

async function executable(candidate: string): Promise<boolean> {
  // `@anthropic-ai/claude-agent-sdk` spawns `pathToClaudeCodeExecutable` directly
  // without `shell: true`, which fails with EINVAL for `.cmd`/`.bat` shims on Windows.
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(candidate)) return false;
  try {
    const info = await stat(candidate);
    if (!info.isFile()) return false;
    if (process.platform !== 'win32') await access(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function bundledSdkPackageNames(): string[] {
  const { platform, arch } = process;
  const base = `@anthropic-ai/claude-agent-sdk-${platform}-${arch}`;
  return platform === 'linux' ? [base, `${base}-musl`] : [base];
}

function bundledCandidates(): string[] {
  const require = createRequire(import.meta.url);
  const binaryName = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const candidates: string[] = [];
  for (const pkg of bundledSdkPackageNames()) {
    try {
      const pkgJson = require.resolve(`${pkg}/package.json`);
      candidates.push(unpackedPath(join(dirname(pkgJson), binaryName)));
    } catch {
      // Optional native package is absent for this platform/arch.
    }
  }
  return candidates;
}

async function readBundledSdkVersion(): Promise<string | null> {
  try {
    const require = createRequire(import.meta.url);
    const pkgPath = require.resolve('@anthropic-ai/claude-agent-sdk/package.json');
    const raw = JSON.parse(await readFile(pkgPath, 'utf8')) as { claudeCodeVersion?: unknown };
    return typeof raw.claudeCodeVersion === 'string' ? parseVersion(raw.claudeCodeVersion) : null;
  } catch {
    return null;
  }
}

export async function resolveClaudeCodeCli(): Promise<string | null> {
  const candidates = [
    ...configuredCandidates(),
    ...bundledCandidates(),
    ...pathCandidates('claude'),
    ...commonCandidates(),
  ];
  const unique = [...new Set(candidates)];
  const checks = await Promise.all(unique.map(async (candidate) => ({
    candidate,
    executable: await executable(candidate),
  })));
  return checks.find((check) => check.executable)?.candidate ?? null;
}

function parseVersion(output: string): string | null {
  const match = output.match(/\b(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/);
  return match?.[1] ?? null;
}

function versionParts(version: string): readonly number[] {
  return version.split(/[.+-]/, 3).map((part) => Number.parseInt(part, 10));
}

export function isSupportedClaudeCodeVersion(version: string | null): boolean {
  if (!version) return false;
  const actual = versionParts(version);
  const minimum = versionParts(MINIMUM_CLAUDE_CODE_VERSION);
  for (let index = 0; index < minimum.length; index += 1) {
    if (actual[index] !== minimum[index]) return (actual[index] ?? 0) > (minimum[index] ?? 0);
  }
  return true;
}

async function readVersion(path: string): Promise<string | null> {
  const command = claudeCodeCommand(path, ['--version']);
  const { promise, resolve } = Promise.withResolvers<string | null>();
  execFile(command.executable, command.args, {
    encoding: 'utf8',
    timeout: VERSION_TIMEOUT_MS,
    maxBuffer: VERSION_OUTPUT_LIMIT,
    windowsHide: true,
    windowsVerbatimArguments: command.windowsVerbatimArguments,
  }, (error, stdout, stderr) => {
    resolve(error ? null : parseVersion(`${stdout}\n${stderr}`));
  });
  return promise;
}

export async function inspectClaudeCodeInstallation(): Promise<ClaudeCodeInstallation> {
  const path = await resolveClaudeCodeCli();
  if (!path) return { installed: false, supported: false, path: null, version: null };
  const isBundled = bundledCandidates().includes(path);
  const version = (isBundled ? await readBundledSdkVersion() : null) ?? await readVersion(path);
  return { installed: true, supported: isSupportedClaudeCodeVersion(version), path, version };
}
