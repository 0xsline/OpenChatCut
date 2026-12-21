// A skill script runs with the user's OS privileges. Constrain the entry point
// and require independent, per-invocation desktop approval before starting it.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { constants } from 'node:fs';
import { access, lstat, realpath } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { projectStoreHttpAuthorized } from '../project-store-http-auth.ts';
import { validateSkillPath } from './skill-install-files.ts';
import { installedSkillDir, skillDirFor, skillFilesRoot } from '../skills-files.ts';

const execFileAsync = promisify(execFile);

export type ConfirmSkillExecution = (request: {
  slug: string;
  dir: string;
  executable: string;
  args: readonly string[];
}) => Promise<boolean>;

// ffmpeg and ffprobe run as the bundled builds the rest of the app uses (an
// OPENCHATCUT_FFMPEG / OPENCHATCUT_FFPROBE override still wins inside the resolvers).
// Packaged installs rarely have them on PATH: a macOS app opened from Finder or the
// Dock inherits only /usr/bin:/bin:/usr/sbin:/sbin.
const BUNDLED_BINARIES = new Map<string, () => string>([['ffmpeg', ffmpegBin], ['ffprobe', ffprobeBin]]);

/**
 * PATH for skill processes: the bundled ffmpeg/ffprobe directories first, so a script
 * that calls them by name gets the same builds as a direct command. The user's entries
 * follow in their own order. A bare-name fallback has no directory and adds nothing,
 * which keeps a relative entry off the PATH.
 */
export function skillProcessPath(basePath = process.env.PATH ?? ''): string {
  const bundled = [ffmpegBin(), ffprobeBin()].filter((bin) => isAbsolute(bin)).map((bin) => dirname(bin));
  return [...new Set([...bundled, ...basePath.split(delimiter).filter(isAbsolute)])].join(delimiter);
}

const SCRIPT_TYPES = new Map([
  ['bash', /\.(?:sh|bash)$/i], ['sh', /\.sh$/i],
  ['node', /\.(?:cjs|mjs|js)$/i], ['python', /\.py$/i], ['python3', /\.py$/i],
]);

function scriptIndex(binary: string, args: string[]): number {
  const first = (binary === 'bash' || binary === 'sh') && args[0] === '-e' ? 1 : 0;
  return args[first] === '--' ? first + 1 : first;
}

/** Parse a small positive grammar. Script arguments never become interpreter options. */
export function interpreterGuardError(dir: string, binary: string, args: string[]): string | null {
  if (BUNDLED_BINARIES.has(binary)) {
    return args.length === 1 && args[0] === '-version' ? null : 'Only media tool version checks are allowed directly';
  }
  const extension = SCRIPT_TYPES.get(binary);
  if (!extension) return 'Command not allowed';
  const script = args[scriptIndex(binary, args)];
  if (!script || script.startsWith('-') || !extension.test(script)) return 'Expected a matching skill script file';
  try {
    validateSkillPath(script.replace(/^\.\//, ''));
  } catch {
    return 'Invalid skill script path';
  }
  if (!resolve(dir, script).startsWith(dir + sep)) return 'Script must stay inside its skill directory';
  return null;
}

// Resolve before changing cwd. Never look up a bare executable in a downloaded skill.
async function resolveExecutable(binary: string, dir: string): Promise<string> {
  const configured = BUNDLED_BINARIES.get(binary)?.() ?? binary;
  const name = process.platform === 'win32' ? binary + '.exe' : binary;
  const candidates = isAbsolute(configured) ? [configured]
    : skillProcessPath().split(delimiter).filter(isAbsolute).map((folder) => join(folder, name));
  for (const file of candidates) {
    try {
      const path = await realpath(file);
      if (path.startsWith(dir + sep) || !(await lstat(path)).isFile()) continue;
      await access(path, constants.X_OK);
      return path;
    } catch { /* Try the next absolute PATH entry. */ }
  }
  throw new Error('Local skill runtime is unavailable');
}

async function prepareInvocation(slug: string, binary: string, args: string[]) {
  const folder = skillDirFor(skillFilesRoot(), slug);
  if (!folder) throw new Error('Invalid skill name');
  const dir = await installedSkillDir(folder);
  const executable = await resolveExecutable(binary, dir);
  const argv = [...args];
  let revision = '';
  if (SCRIPT_TYPES.has(binary)) {
    const index = scriptIndex(binary, args);
    const script = resolve(dir, args[index]!);
    // Canonicalize the parent first, including macOS /var aliases. A link
    // anywhere below the skill root must not redirect the interpreter.
    if ((await realpath(script)) !== script) throw new Error('Linked skill scripts are not allowed');
    const file = await lstat(script, { bigint: true });
    if (!file.isFile() || file.nlink !== 1n) throw new Error('Expected a regular skill script');
    revision = [file.dev, file.ino, file.ctimeNs, file.mtimeNs, file.size].join(':');
    argv[index] = script;
  }
  return { dir, executable, argv, revision };
}

const MAX_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_BYTES = 512 * 1024;

interface ExecRequest {
  command: string;
  args: string[];
  timeout?: number;
}

function readJson(req: IncomingMessage): Promise<ExecRequest> {
  return new Promise((resolvePromise, rejectPromise) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) { rejectPromise(new Error('request too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Partial<ExecRequest>;
        if (typeof parsed.command !== 'string' || !parsed.command.trim()) {
          rejectPromise(new Error('command is required'));
          return;
        }
        const args = parsed.args === undefined ? [] : parsed.args;
        if (!Array.isArray(args) || !args.every(a => typeof a === 'string')
          || [parsed.command, ...args].some(a => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(a))) {
          rejectPromise(new Error('Invalid command arguments'));
          return;
        }
        resolvePromise({
          command: parsed.command.trim(),
          args,
          timeout: typeof parsed.timeout === 'number' ? parsed.timeout : 60_000,
        });
      } catch { rejectPromise(new Error('invalid JSON')); }
    });
    req.on('error', rejectPromise);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function truncateOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_BYTES) return text;
  return `${text.slice(0, MAX_OUTPUT_BYTES)}\n…[truncated]`;
}

async function runInSkillDir(slug: string, body: ExecRequest, confirm: ConfirmSkillExecution, res: ServerResponse): Promise<unknown> {
  const [binary = '', ...args] = body.command.split(/\s+/);
  args.push(...body.args);
  const dir = skillDirFor(skillFilesRoot(), slug);
  if (!dir) return { error: 'Invalid skill name' };
  const guardError = interpreterGuardError(dir, binary, args);
  if (guardError) return { error: guardError };
  const target = await prepareInvocation(slug, binary, args);
  if (res.destroyed || !await confirm({ slug, dir: target.dir, executable: target.executable, args: [...target.argv] })) {
    return { error: 'Skill execution was not approved' };
  }
  // Never carry approval over to a file replaced while the prompt was open.
  const current = await prepareInvocation(slug, binary, args);
  if (res.destroyed || current.dir !== target.dir || current.executable !== target.executable || current.revision !== target.revision) {
    return { error: 'Skill changed or request cancelled. Run again to confirm.' };
  }
  const timeout = Math.min(Math.max(body.timeout ?? 60_000, 1_000), MAX_TIMEOUT_MS);
  try {
    const result = await execFileAsync(current.executable, current.argv, {
      cwd: current.dir,
      timeout,
      maxBuffer: MAX_OUTPUT_BYTES,
      env: { PATH: skillProcessPath(), HOME: process.env.HOME ?? '' },
    });
    return {
      ok: true,
      exitCode: 0,
      stdout: truncateOutput(result.stdout),
      stderr: truncateOutput(result.stderr),
      cwd: current.dir,
    };
  } catch (error) {
    const err = error as { code?: number | string; stdout?: string; stderr?: string; killed?: boolean; message?: string };
    return {
      ok: false,
      exitCode: typeof err.code === 'number' ? err.code : (err.killed ? -9 : -1),
      killed: err.killed === true,
      stdout: truncateOutput(err.stdout ?? ''),
      stderr: truncateOutput(err.stderr ?? ''),
      error: err.message ?? String(error),
    };
  }
}

export function skillExecPlugin(confirm?: ConfirmSkillExecution): Plugin {
  let busy = false;
  return {
    name: 'openchatcut-skill-exec',
    configureServer(server) {
      server.middlewares.use('/api/skills', (req, res, next) => {
        // /api/skills/install and /api/skills/<slug>/exec are owned by their own plugins.
        if (req.url?.startsWith('/install')) { next(); return; }
        const execMatch = req.url?.match(/^\/([A-Za-z0-9_-]{1,120})\/exec$/);
        if (execMatch && req.method === 'POST') {
          if (!projectStoreHttpAuthorized(req) || !confirm) {
            req.resume();
            sendJson(res, 403, { error: 'A trusted desktop session and local confirmation are required' });
            return;
          }
          void (async () => {
            try {
              const body = await readJson(req);
              if (busy) {
                sendJson(res, 409, { error: 'Another skill request is in progress' });
                return;
              }
              busy = true;
              try {
                const result = await runInSkillDir(execMatch[1]!, body, confirm, res);
                sendJson(res, 200, result);
              } finally {
                busy = false;
              }
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              server.config.logger.error(`[api/skills/exec] ${message}`);
              if (!res.headersSent) sendJson(res, 400, { error: message });
            }
          })();
          return;
        }
        next();
      });
    },
  };
}
