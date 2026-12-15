// End-to-end verify for `occ`: every assertion drives the installed entry point
// in a child process against a throwaway library, so argv parsing, profile
// resolution, the store, the offline edit session and the commit path are all
// exercised the way a user exercises them.
//
// What it pins down (each one is a behavior a plausible bug would break):
//   * a fresh library reports no projects, and `project new` makes one;
//   * reads never mutate: an edit tool without --apply leaves the project identical;
//   * --apply commits, and the canvas really changes;
//   * a committed edit snapshots a pre-edit version, so the app can undo it;
//   * browser-only tools are refused, with a non-zero exit code;
//   * unknown flags and unknown projects fail loudly instead of silently no-oping.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ffmpegBin } from '../server/media-binaries.ts';
import { CURRENT_PROJECT_VERSION } from '../shared/project-version.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAIN = join(ROOT, 'cli', 'main.ts');
const HOME = mkdtempSync(join(tmpdir(), 'occ-cli-'));
const LIBRARY = join(HOME, 'library');
const ENV: NodeJS.ProcessEnv = {
  ...process.env,
  HOME,
  USERPROFILE: HOME,
  OPENCHATCUT_DATA_DIR: LIBRARY,
};
// An empty-string profile id is rejected by runtime-profile (it validates the
// value when the variable is present), so remove it instead of blanking it.
delete ENV.OPENCHATCUT_DEV_PROFILE_ID;
// The verifier's own process must read the throwaway library as well: the store
// resolves its paths when runtime-profile.ts is first imported (further down), and
// without this the in-process store would read — and could create — the real one.
Object.assign(process.env, ENV);
delete process.env.OPENCHATCUT_DEV_PROFILE_ID;

/** Half a second of silence at 8 kHz, as a valid 16-bit PCM WAV. */
function toneWav(): Buffer {
  const sampleRate = 8000;
  const samples = sampleRate / 2;
  const data = Buffer.alloc(samples * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

interface RunResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

function occ(args: readonly string[], extraEnv: NodeJS.ProcessEnv = {}): RunResult {
  const result = spawnSync(process.execPath, ['--import', 'tsx', MAIN, ...args], {
    cwd: ROOT,
    env: { ...ENV, ...extraEnv },
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function occOk(args: readonly string[], extraEnv: NodeJS.ProcessEnv = {}): string {
  const result = occ(args, extraEnv);
  assert.equal(result.status, 0, `occ ${args.join(' ')} exited ${result.status}:\n${result.stderr}`);
  return result.stdout;
}

function occJson<T>(args: readonly string[], extraEnv: NodeJS.ProcessEnv = {}): T {
  const stdout = occOk(args, extraEnv);
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new Error(`occ ${args.join(' ')} did not print JSON:\n${stdout}`);
  }
}

interface ProjectJson {
  readonly id: string;
  readonly name: string;
}

interface TimelineJson {
  readonly activeTimelineId: string;
  readonly timelines: readonly { id: string; width: number; height: number; fps: number; itemCount: number }[];
}

interface ToolJson {
  readonly name: string;
  readonly headless: boolean;
}

interface CallJson {
  readonly applied: boolean;
  readonly ops: readonly { readonly tool: string; readonly result: unknown }[];
}

function activeTimelineSize(projectId: string): { width: number; height: number; fps: number } {
  const view = occJson<TimelineJson>(['timeline', 'show', projectId, '--json']);
  const timeline = view.timelines.find((candidate) => candidate.id === view.activeTimelineId);
  assert.ok(timeline, 'the active timeline must be listed');
  return { width: timeline.width, height: timeline.height, fps: timeline.fps };
}

async function freeLoopbackPort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('could not reserve a loopback port'));
        return;
      }
      const port = address.port;
      server.close(() => resolvePort(port));
    });
  });
}

interface FakeMcpServer {
  readonly url: string;
  readonly observations: {
    initializeHeaders: Record<string, string | string[] | undefined>;
    toolsHeaders: Record<string, string | string[] | undefined>;
    deletedSession: string | null;
  };
  close(): Promise<void>;
}

async function startFakeMcpServer(expectedToken: string): Promise<FakeMcpServer> {
  const observations = {
    initializeHeaders: {} as Record<string, string | string[] | undefined>,
    toolsHeaders: {} as Record<string, string | string[] | undefined>,
    deletedSession: null as string | null,
  };
  const server = createServer((req, res) => {
    if (req.headers.authorization !== `Bearer ${expectedToken}`) {
      res.statusCode = 401;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'invalid OpenChatCut MCP token' }, id: null }));
      return;
    }
    if (req.method === 'GET') {
      // The CLI bridge opens a GET SSE stream for server notifications; a 405
      // tells it this fake server has none.
      res.statusCode = req.headers['mcp-session-id'] ? 405 : 400;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message: 'MCP session id is required' }, id: null }));
      return;
    }
    if (req.method === 'DELETE') {
      observations.deletedSession = String(req.headers['mcp-session-id'] ?? '');
      res.statusCode = 200;
      res.end('{}');
      return;
    }
    let body = '';
    req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8'); });
    req.on('end', () => {
      const message = JSON.parse(body) as { id?: number; method?: string };
      if (message.method === 'initialize') {
        observations.initializeHeaders = { ...req.headers };
        res.writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': 'cli-bridge-session',
        });
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: { tools: {} },
            serverInfo: { name: 'fake-openchatcut', version: '1.0.0' },
          },
        }));
        return;
      }
      if (message.method === 'notifications/initialized') {
        res.statusCode = 202;
        res.end();
        return;
      }
      if (message.method === 'tools/list') {
        observations.toolsHeaders = { ...req.headers };
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: { tools: [{ name: 'read_project', inputSchema: { type: 'object' } }] },
        }));
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } }));
    });
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return {
    url: `http://127.0.0.1:${address.port}/api/external-mcp/mcp`,
    observations,
    close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  };
}

interface McpChild {
  readonly child: ReturnType<typeof spawn>;
  write(message: unknown): void;
  nextJsonLine(): Promise<Record<string, unknown>>;
  stderr(): string;
  exit(): Promise<number | null>;
}

function spawnMcpChild(args: readonly string[], extraEnv: NodeJS.ProcessEnv = {}): McpChild {
  const child = spawn(process.execPath, ['--import', 'tsx', MAIN, 'mcp', ...args], {
    cwd: ROOT,
    env: { ...ENV, ...extraEnv },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdoutBuffer = '';
  let stderrText = '';
  const lines: string[] = [];
  const waiters: Array<{ resolve: (line: string) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }> = [];
  child.stdout?.on('data', (chunk: Buffer) => {
    stdoutBuffer += chunk.toString('utf8');
    let newline = stdoutBuffer.indexOf('\n');
    while (newline >= 0) {
      const line = stdoutBuffer.slice(0, newline);
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      const waiter = waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(line);
      } else {
        lines.push(line);
      }
      newline = stdoutBuffer.indexOf('\n');
    }
  });
  child.stderr?.on('data', (chunk: Buffer) => { stderrText += chunk.toString('utf8'); });
  const exited = new Promise<number | null>((resolveExit) => {
    child.once('exit', (code) => resolveExit(code));
  });
  return {
    child,
    write: (message) => { child.stdin?.write(`${JSON.stringify(message)}\n`); },
    stderr: () => stderrText,
    exit: () => exited,
    nextJsonLine: () => {
      const line = lines.shift();
      if (line !== undefined) return Promise.resolve(JSON.parse(line) as Record<string, unknown>);
      return new Promise((resolveLine, rejectLine) => {
        const timer = setTimeout(() => {
          rejectLine(new Error(`timed out waiting for occ mcp output; stderr=${stderrText}`));
        }, 10_000);
        waiters.push({
          resolve: (value) => resolveLine(JSON.parse(value) as Record<string, unknown>),
          reject: rejectLine,
          timer,
        });
      });
    },
  };
}

try {
  // The literal in cli/profile.ts mirrors the server's env name; drift here would
  // silently point --data-dir at nothing. Both imports below are dynamic on purpose:
  // static ones would resolve the store's paths (and the active profile) before the
  // throwaway HOME/DATA_DIR above could take effect.
  const runtimeProfile = await import('../server/runtime-profile.ts');
  assert.equal(runtimeProfile.DATA_DIR_ENV, 'OPENCHATCUT_DATA_DIR');
  await import('./mcp-launch.check.ts');

  // 1. empty library
  assert.deepEqual(occJson<ProjectJson[]>(['project', 'list', '--json']), []);

  // 2. create
  const created = occJson<ProjectJson>(['project', 'new', 'CLI Verify', '--size', '1920x1080', '--json']);
  assert.equal(created.name, 'CLI Verify');
  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(occJson<ProjectJson[]>(['project', 'list', '--json']).length, 1);

  // 3. the new project renders as an empty 16:9 timeline
  assert.deepEqual(activeTimelineSize(created.id), { width: 1920, height: 1080, fps: 30 });

  // 4. the tool list tells the truth about what is headless
  const headless = occJson<ToolJson[]>(['tools', 'ls', '--json']);
  assert.ok(headless.some((tool) => tool.name === 'read_project'), 'read_project must be headless');
  assert.ok(headless.some((tool) => tool.name === 'set_aspect_ratio'), 'set_aspect_ratio must be headless');
  assert.ok(!headless.some((tool) => tool.name === 'import_media'), 'import_media is browser-backed');
  const all = occJson<ToolJson[]>(['tools', 'ls', '--all', '--json']);
  const importMedia = all.find((tool) => tool.name === 'import_media');
  assert.ok(importMedia && importMedia.headless === false, '--all must list browser-backed tools as such');
  assert.ok(all.length > headless.length, '--all must be a superset');

  // 5. a read tool runs without committing
  const read = occJson<CallJson>(['tools', 'call', 'read_project', '--project', created.id, '--json']);
  assert.equal(read.applied, false);
  assert.ok(read.ops[0]?.result, 'read_project must return a payload');

  // 6. an edit without --apply is discarded: the draft ran, the project did not move
  const drafted = occJson<CallJson>([
    'tools', 'call', 'set_aspect_ratio', '--args', '{"ratio":"9:16"}', '--project', created.id, '--json',
  ]);
  assert.equal(drafted.applied, false);
  assert.deepEqual(activeTimelineSize(created.id), { width: 1920, height: 1080, fps: 30 });

  // 7. --apply commits the same edit
  const applied = occJson<CallJson>([
    'tools', 'call', 'set_aspect_ratio', '--args', '{"ratio":"9:16"}', '--project', created.id,
    '--apply', '--summary', 'occ verify', '--json',
  ]);
  assert.equal(applied.applied, true);
  assert.deepEqual(activeTimelineSize(created.id), { width: 1080, height: 1920, fps: 30 });

  // 8. the commit snapshots a pre-edit version, so the app can undo it
  // (dynamic import for the same profile-resolution reason as above)
  const store = await import('../server/plugins/project-store.ts');
  const versions = await store.getStoredEntry(`versions:${created.id}`);
  assert.equal(versions.found, true);
  const automatic = (Array.isArray(versions.value) ? versions.value : [])
    .filter((entry): entry is { automatic?: boolean; doc?: { timelines?: { width?: number }[] } } => (
      !!entry && typeof entry === 'object'
    ))
    .filter((entry) => entry.automatic === true);
  assert.ok(automatic.length >= 1, 'a committed offline edit must snapshot a pre-edit version');
  assert.equal(automatic[0]?.doc?.timelines?.[0]?.width, 1920, 'the snapshot must hold the pre-edit canvas');

  // 9. several ops in one commit: the batch lands atomically, both effects visible
  const batch = occJson<CallJson>(['edit',
    '--ops', '[{"tool":"set_aspect_ratio","args":{"ratio":"16:9"}},'
      + '{"tool":"update_watermark","args":{"enabled":true,"text":"occ","position":"br"}}]',
    '--project', created.id, '--apply', '--json',
  ]);
  assert.equal(batch.applied, true);
  assert.deepEqual(activeTimelineSize(created.id), { width: 1920, height: 1080, fps: 30 });
  const docView = occJson<{ doc: { timelines: { watermark?: { enabled?: boolean; text?: string } }[] } }>(
    ['project', 'show', created.id, '--doc', '--json'],
  );
  assert.equal(docView.doc.timelines[0]?.watermark?.text, 'occ', 'both ops must land in the same commit');

  // 10. clip edits: the item sugar commands map onto allowlisted tools
  const fixtureTimelineId = 'tl_cli_verify';
  await store.setStoredEntry(`project:${created.id}`, {
    version: CURRENT_PROJECT_VERSION,
    assets: [],
    mediaFolders: [],
    activeTimelineId: fixtureTimelineId,
    timelines: [{
      id: fixtureTimelineId,
      name: 'Verify',
      order: 0,
      fps: 30,
      width: 1920,
      height: 1080,
      items: [{
        id: 'clip-fixture',
        track: 'track_v1',
        startFrame: 0,
        durationInFrames: 90,
        name: 'Fixture',
        kind: 'solid',
      }],
      selectedId: null,
      trackOrder: ['track_v1'],
      tracks: { track_v1: { kind: 'video' } },
    }],
  });
  const items = (): { id: string; startFrame: number; durationFrames: number }[] => (
    occJson<{ items: { id: string; startFrame: number; durationFrames: number }[] }>(
      ['timeline', 'items', created.id, '--json'],
    ).items
  );
  const fixture = (): { id: string; startFrame: number; durationFrames: number } | undefined => (
    items().find((item) => item.id === 'clip-fixture')
  );
  assert.equal(fixture()?.durationFrames, 90, 'fixture clip must be readable through the CLI');

  // preview: without --apply the draft is discarded and the clip does not move
  const preview = occJson<CallJson>(['item', 'move', 'clip-fixture', '--start', '90', '--json']);
  assert.equal(preview.applied, false);
  assert.equal(fixture()?.startFrame, 0);

  occOk(['item', 'trim', 'clip-fixture', '--start', '15', '--duration', '2s', '--apply']);
  assert.equal(fixture()?.startFrame, 15);
  assert.equal(fixture()?.durationFrames, 60, '2s at 30fps is 60 frames');

  occOk(['item', 'dup', 'clip-fixture', '--apply']);
  assert.equal(items().length, 2, 'duplicate_item appends a copy under a new id');

  occOk(['item', 'split', 'clip-fixture', '--at', '45', '--apply']);
  assert.equal(items().length, 3, 'split_item replaces one clip with two');

  occOk(['item', 'rm', 'clip-fixture', '--apply']);
  assert.equal(items().length, 2, 'remove_item drops exactly one clip');

  // 11. GL-backed tools: edit_item and manage_effects run headless
  const catalogTools = occJson<ToolJson[]>(['tools', 'ls', '--json']);
  assert.ok(catalogTools.some((tool) => tool.name === 'edit_item'), 'edit_item must be headless');
  assert.ok(catalogTools.some((tool) => tool.name === 'manage_effects'), 'manage_effects must be headless');
  const effects = occJson<CallJson>([
    'tools', 'call', 'manage_effects', '--args', '{"action":"list"}', '--project', created.id, '--json',
  ]);
  const effectResult = effects.ops[0]?.result as
    | { effects?: unknown[]; archived?: boolean }
    | undefined;
  assert.ok(
    effectResult?.archived === true || (effectResult?.effects?.length ?? 0) > 10,
    'the GL effect catalog must load in this process (large results come back archived)',
  );
  const target = items()[0]?.id;
  assert.ok(target, 'a clip must survive the remove step');
  occOk([
    'tools', 'call', 'edit_item',
    '--args', `{"updates":[{"type":"solid","itemId":"${target}","transform":{"opacity":0.42}}]}`,
    '--project', created.id, '--apply',
  ]);
  const edited = occJson<{ doc: { timelines: { items: { id: string; transform?: { opacity?: number } }[] }[] } }>(
    ['project', 'show', created.id, '--doc', '--json'],
  );
  const editedClip = edited.doc.timelines[0]?.items.find((item) => item.id === target);
  assert.equal(editedClip?.transform?.opacity, 0.42, 'edit_item must write through the offline session');

  // 12. catalog tools read the bundled registries, not empty arrays
  const templateList = occJson<CallJson>(['tools', 'call', 'list_templates', '--args', '{}', '--project', created.id, '--json']);
  const templateResult: unknown = templateList.ops[0]?.result;
  const templateTotal = templateResult !== null && typeof templateResult === 'object'
    && 'total' in templateResult && typeof templateResult.total === 'number'
    ? templateResult.total
    : 0;
  assert.ok(templateTotal > 100, `the bundled template catalog must reach the offline context (got ${templateTotal})`);

  const audioList = occJson<CallJson>(['tools', 'call', 'list_audio', '--args', '{}', '--project', created.id, '--json']);
  const audioResult: unknown = audioList.ops[0]?.result;
  const builtinAudio = Array.isArray(audioResult)
    ? audioResult.filter((entry) => (
      entry !== null && typeof entry === 'object' && 'source' in entry && entry.source === 'builtin'
    ))
    : [];
  assert.ok(builtinAudio.length > 0, 'the built-in audio library must reach the offline context');

  const searchResult: unknown = occJson<CallJson>([
    'tools', 'call', 'search_templates', '--args', '{"query":"title"}', '--project', created.id, '--json',
  ]).ops[0]?.result;
  const hits = Array.isArray(searchResult)
    ? searchResult.filter((entry): entry is { name: string } => (
      entry !== null && typeof entry === 'object' && 'name' in entry && typeof entry.name === 'string'
    ))
    : [];
  assert.ok(hits.length > 0, 'search_templates must find bundled templates');

  const beforeAdd = items().length;
  occOk([
    'tools', 'call', 'add_motion_graphic',
    '--args', JSON.stringify({ templateName: hits[0]?.name, track: 'V1' }),
    '--project', created.id, '--apply',
  ]);
  assert.equal(items().length, beforeAdd + 1, 'add_motion_graphic must place a bundled template headlessly');

  // 13. media ls reads the pool without touching it
  const media = occJson<{ assets: unknown[] }>(['media', 'ls', created.id, '--json']);
  assert.deepEqual(media.assets, []);

  // 14. browser-backed tools are refused, and the failure is observable
  const refused = occ(['tools', 'call', 'import_media', '--args', '{}', '--project', created.id]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /headless tool subset/);

  // 15. bad references and bad flags fail loudly
  const missingProject = occ(['timeline', 'show', 'no-such-project']);
  assert.equal(missingProject.status, 1);
  assert.match(missingProject.stderr, /No project matches/);
  const unknownFlag = occ(['project', 'list', '--wat']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /unknown flag --wat/);

  // 16. an installed plugin pack reaches the headless catalog too
  const packId = 'occ-fixture-pack';
  const packVersion = '1.0.0';
  const packRoot = join(HOME, '.openchatcut', 'plugins');
  const packDir = join(packRoot, packId, Buffer.from(packVersion, 'utf8').toString('base64url'));
  mkdirSync(packDir, { recursive: true });
  const installedAt = Date.now();
  writeFileSync(
    join(packRoot, 'index.json'),
    JSON.stringify([{ id: packId, version: packVersion, enabled: true, installedAt }]),
  );
  writeFileSync(join(packDir, 'manifest.json'), JSON.stringify({
    format: 'openchatcut-plugin@1',
    id: packId,
    name: 'Occ fixture pack',
    version: packVersion,
    installedAt,
    enabled: true,
    items: [{
      id: 'fixture-card',
      type: 'mg-template',
      name: 'Occ Fixture Card',
      code: 'const Card = () => null;',
      props: {},
      durationInFrames: 90,
    }],
  }));
  const packHits = occJson<CallJson>([
    'tools', 'call', 'search_templates', '--args', '{"query":"Occ Fixture"}', '--project', created.id, '--json',
  ]).ops[0]?.result;
  const packTemplates = Array.isArray(packHits)
    ? packHits.filter((entry): entry is { name: string } => (
      entry !== null && typeof entry === 'object' && 'name' in entry && typeof entry.name === 'string'
    ))
    : [];
  assert.deepEqual(
    packTemplates.map((entry) => entry.name),
    ['Occ Fixture Card'],
    'installed packs must feed the headless template catalog, not just the renderer',
  );

  // 17. local-path media import: the same core the desktop main process runs
  const importDir = join(HOME, 'imports');
  mkdirSync(importDir, { recursive: true });
  const wavPath = join(importDir, 'occ-tone.wav');
  writeFileSync(wavPath, toneWav());
  const imported = occJson<CallJson>([
    'tools', 'call', 'import_assets', '--args', JSON.stringify({ paths: [wavPath] }),
    '--project', created.id, '--apply', '--json',
  ]);
  const importResult: unknown = imported.ops[0]?.result;
  assert.equal(imported.applied, true);
  assert.ok(
    importResult !== null && typeof importResult === 'object' && 'ok' in importResult && importResult.ok === true,
    `import_assets must succeed: ${JSON.stringify(importResult)}`,
  );
  const poolAfterImport = occJson<{ assets: { id: string; kind: string; src: string }[] }>(
    ['media', 'ls', created.id, '--json'],
  ).assets;
  assert.equal(poolAfterImport.length, 1, 'the imported file must land in the pool');
  assert.equal(poolAfterImport[0]?.kind, 'audio');
  assert.match(poolAfterImport[0]?.src ?? '', /^\/media\/uploads\//, 'asserts stay same-origin under /media/uploads');

  // ... and the fingerprint chain is real: importing the same bytes again dedupes.
  // Nothing is staged, so the CLI reports the no-op instead of failing review.
  const again = occJson<CallJson>([
    'tools', 'call', 'import_assets', '--args', JSON.stringify({ paths: [wavPath] }),
    '--project', created.id, '--apply', '--json',
  ]);
  const againResult: unknown = again.ops[0]?.result;
  const duplicateCount = againResult !== null && typeof againResult === 'object' && 'duplicateCount' in againResult
    && typeof againResult.duplicateCount === 'number'
    ? againResult.duplicateCount
    : 0;
  assert.equal(duplicateCount, 1, 'a second import of identical bytes must be reported as a duplicate');
  assert.equal(again.applied, false, 'an all-duplicate import stages nothing and must not fail review');
  assert.equal(occJson<{ assets: unknown[] }>(['media', 'ls', created.id, '--json']).assets.length, 1);

  // 18. render builds a real export plan (the render itself needs Chrome; CI has
  // none, so the suite pins the plan, the frame math and the refusals)
  const plan = occJson<{
    codec: string;
    extension: string;
    totalFrames: number;
    frameRange: number[] | null;
  }>(['render', created.id, '--out', join(HOME, 'out.mp4'), '--dry-run', '--json']);
  assert.equal(plan.codec, 'h264');
  assert.equal(plan.extension, 'mp4');
  const spanFrames = items().reduce((end, item) => Math.max(end, item.startFrame + item.durationFrames), 0);
  assert.equal(plan.totalFrames, spanFrames, 'an unrestricted export renders the whole timeline');
  const ranged = occJson<{ frameRange: number[] | null; totalFrames: number }>(
    ['render', created.id, '--out', join(HOME, 'range.mp4'), '--from', '15', '--to', '45', '--dry-run', '--json'],
  );
  // The CLI takes a half-open --from/--to; the plan carries Remotion's inclusive range.
  assert.deepEqual(ranged.frameRange, [15, 44]);
  assert.equal(ranged.totalFrames, 30, 'an explicit range limits the render');
  const missingOut = occ(['render', created.id, '--dry-run']);
  assert.equal(missingOut.status, 2);
  assert.match(missingOut.stderr, /--out/);
  const badTimeline = occ(['render', created.id, '--out', join(HOME, 'x.mp4'), '--timeline', 'nope', '--dry-run']);
  assert.equal(badTimeline.status, 1);
  assert.match(badTimeline.stderr, /no timeline nope/);

  // The render command must serve media from the selected library, just as the
  // export planner does. A disposable prebuilt directory exercises the real
  // media link/copy without needing webpack or Chrome in CI.
  const { uploadDir } = await import('../server/media-dir.ts');
  const { parseCommandLine } = await import('./args.ts');
  const { runRenderCommand } = await import('./commands/render.ts');
  // @ts-expect-error — the plain .mjs serve pipeline has no .d.ts
  const { getServeUrl } = await import('../remotion/serve-bundle.mjs');
  const mediaMarker = 'cli-render-library-marker.txt';
  mkdirSync(uploadDir(), { recursive: true });
  writeFileSync(join(uploadDir(), mediaMarker), 'selected library');
  const previousBundle = process.env.CC_REMOTION_BUNDLE;
  process.env.CC_REMOTION_BUNDLE = join(HOME, 'render-bundle');
  mkdirSync(join(process.env.CC_REMOTION_BUNDLE, 'media'), { recursive: true });
  try {
    await runRenderCommand(parseCommandLine([
      created.id, '--out', join(HOME, 'media-root.mp4'), '--dry-run',
    ]), true);
    assert.equal(
      readFileSync(join(await getServeUrl(), 'media', 'uploads', mediaMarker), 'utf8'),
      'selected library',
      'the renderer must read the same library as the CLI export planner',
    );
  } finally {
    if (previousBundle === undefined) delete process.env.CC_REMOTION_BUNDLE;
    else process.env.CC_REMOTION_BUNDLE = previousBundle;
  }

  // 19. browse_local_media lists the directories the importer reads
  const browsed = occJson<CallJson>([
    'tools', 'call', 'browse_local_media', '--args', JSON.stringify({ path: importDir }),
    '--project', created.id, '--json',
  ]);
  const browseResult: unknown = browsed.ops[0]?.result;
  const entries = browseResult !== null && typeof browseResult === 'object' && 'entries' in browseResult
    && Array.isArray(browseResult.entries)
    ? browseResult.entries
    : [];
  assert.ok(
    entries.some((entry) => entry !== null && typeof entry === 'object' && 'name' in entry && entry.name === 'occ-tone.wav'),
    'browse_local_media must list the importer-visible files',
  );

  // 20. jianying draft export: image clip → capcut-cli stub → draft path
  const pngPath = join(importDir, 'occ-frame.png');
  execFileSync(ffmpegBin(), ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=8x8', '-frames:v', '1', pngPath]);
  const imageImport = occJson<CallJson>([
    'tools', 'call', 'import_assets', '--args', JSON.stringify({ paths: [pngPath] }),
    '--project', created.id, '--apply', '--json',
  ]);
  const importedImage = imageImport.ops[0]?.result;
  const imageAssetId = importedImage !== null && typeof importedImage === 'object' && 'imported' in importedImage
    && Array.isArray(importedImage.imported) && importedImage.imported.length > 0
    && importedImage.imported[0] !== null && typeof importedImage.imported[0] === 'object'
    && 'id' in importedImage.imported[0]
    ? importedImage.imported[0].id
    : undefined;
  assert.equal(typeof imageAssetId, 'string', 'the image must land in the pool');
  occOk([
    'tools', 'call', 'edit_item',
    '--args', JSON.stringify({ adds: [{ type: 'image', assetId: imageAssetId }] }),
    '--project', created.id, '--apply',
  ]);
  const stubPath = join(HOME, 'capcut-stub.mjs');
  const stubDraftPath = join(HOME, 'stubbed-draft');
  writeFileSync(stubPath, [
    '#!/usr/bin/env node',
    'const args = process.argv.slice(2);',
    `const draftPath = ${JSON.stringify(stubDraftPath)};`,
    "process.stdout.write(JSON.stringify(args[0] === 'init' ? { ok: true, draft_path: draftPath } : { ok: true }) + '\\n');",
    '',
  ].join('\n'));
  chmodSync(stubPath, 0o755);
  const draft = occJson<CallJson>(
    ['export', 'jianying', '--draft-name', 'occ-verify', '--project', created.id, '--json'],
    { CAPCUT_CLI: stubPath },
  );
  const draftResult: unknown = draft.ops[0]?.result;
  const draftPath = draftResult !== null && typeof draftResult === 'object' && 'draftPath' in draftResult
    ? draftResult.draftPath
    : undefined;
  assert.equal(draftPath, stubDraftPath, 'export jianying must drive the exporter and report its draft');
  assert.equal(draft.applied, false, 'a draft export stages nothing in the project');

  // 21. `occ mcp --no-launch` fails clearly when nothing is listening, with
  // protocol stdout left untouched.
  const unusedPort = await freeLoopbackPort();
  const unreachable = occ([
    'mcp',
    '--url', `http://127.0.0.1:${unusedPort}`,
    '--token', 'unused-token',
    '--no-launch',
  ]);
  assert.equal(unreachable.status, 1);
  assert.equal(unreachable.stdout, '', 'mcp startup errors never pollute protocol stdout');
  assert.match(unreachable.stderr, /not reachable/);

  // 22. stdio MCP bridge: JSON-RPC lines are forwarded to the HTTP endpoint
  // with the bearer token/session headers and responses come back on stdout.
  const fakeMcp = await startFakeMcpServer('cli-token');
  try {
    const mcp = spawnMcpChild(['--url', fakeMcp.url, '--token', 'cli-token', '--no-launch']);
    try {
      mcp.write({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'occ-verify', version: '1' } },
      });
      const initialized = await mcp.nextJsonLine();
      assert.equal(initialized.id, 1);
      const initializeResult = initialized.result as { serverInfo?: { name?: string } };
      assert.equal(initializeResult.serverInfo?.name, 'fake-openchatcut');
      assert.equal(fakeMcp.observations.initializeHeaders.authorization, 'Bearer cli-token');
      assert.equal(fakeMcp.observations.initializeHeaders['mcp-session-id'], undefined);
      mcp.write({ jsonrpc: '2.0', method: 'notifications/initialized' });
      mcp.write({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      const listed = await mcp.nextJsonLine();
      assert.equal(listed.id, 2);
      const listResult = listed.result as { tools?: Array<{ name?: string }> };
      assert.equal(listResult.tools?.[0]?.name, 'read_project');
      assert.equal(fakeMcp.observations.toolsHeaders['mcp-session-id'], 'cli-bridge-session');
      assert.equal(fakeMcp.observations.toolsHeaders['mcp-protocol-version'], '2025-03-26');
      assert.equal(fakeMcp.observations.toolsHeaders['x-openchatcut-mcp-client'], 'occ-cli');
      mcp.child.stdin?.end();
      const exitCode = await mcp.exit();
      assert.equal(exitCode, 0, `occ mcp should exit cleanly; stderr=${mcp.stderr()}`);
      assert.equal(fakeMcp.observations.deletedSession, 'cli-bridge-session',
        'closing stdin releases the remote MCP session');
    } finally {
      if (mcp.child.exitCode === null) mcp.child.kill('SIGKILL');
    }
  } finally {
    await fakeMcp.close();
  }

  // 23. A wrong token is reported clearly on stderr, with no stdout noise.
  const rejectedServer = await startFakeMcpServer('the-real-token');
  try {
    const rejectedChild = spawnMcpChild([
      '--url', rejectedServer.url, '--token', 'wrong-token', '--no-launch',
    ]);
    const rejectedCode = await rejectedChild.exit();
    assert.equal(rejectedCode, 1);
    assert.match(rejectedChild.stderr(), /rejected the MCP token/);
  } finally {
    await rejectedServer.close();
  }

  // 24. When the endpoint is down, `--launch <command>` starts it, occ waits
  // for readiness, then bridges the protocol.
  const launchPort = await freeLoopbackPort();
  const launchScript = join(HOME, 'mcp-launch-fixture.mjs');
  const launchPid = join(HOME, 'mcp-launch-fixture.pid');
  writeFileSync(launchScript, [
    "import { createServer } from 'node:http';",
    "import { writeFileSync } from 'node:fs';",
    'const port = Number(process.argv[2]);',
    'const pidPath = process.argv[3];',
    'setTimeout(() => {',
    '  const server = createServer((req, res) => {',
    "    if (req.method === 'GET') { res.statusCode = req.headers['mcp-session-id'] ? 405 : 400; res.end('{}'); return; }",
    "    if (req.method === 'DELETE') { res.statusCode = 200; res.end('{}'); return; }",
    "    let body = ''; req.on('data', (chunk) => { body += chunk; });",
    "    req.on('end', () => {",
    '      const message = JSON.parse(body || "{}");',
    "      if (message.method === 'initialize') {",
    "        res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'launched-session' });",
    "        res.end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'launched-openchatcut', version: '1' } } }));",
    '        return;',
    '      }',
    '      res.statusCode = 202; res.end();',
    '    });',
    '  });',
    "  server.listen(port, '127.0.0.1');",
    '  writeFileSync(pidPath, String(process.pid));',
    '}, 250);',
    '',
  ].join('\n'));
  const shellPath = (path: string): string => JSON.stringify(path.replace(/\\/g, '/'));
  const launchCommand = [
    shellPath(process.execPath),
    shellPath(launchScript),
    String(launchPort),
    shellPath(launchPid),
  ].join(' ');
  try {
    const launched = spawnMcpChild([
      '--url', `http://127.0.0.1:${launchPort}`,
      '--token', 'launch-token',
      '--launch', launchCommand,
      '--timeout', '15000',
    ]);
    try {
      launched.write({
        jsonrpc: '2.0',
        id: 10,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'occ-verify', version: '1' } },
      });
      const launchedInit = await launched.nextJsonLine();
      assert.equal(launchedInit.id, 10);
      const launchedResult = launchedInit.result as { serverInfo?: { name?: string } };
      assert.equal(launchedResult.serverInfo?.name, 'launched-openchatcut');
      assert.match(launched.stderr(), /starting --launch command/);
      launched.child.stdin?.end();
      assert.equal(await launched.exit(), 0);
    } finally {
      if (launched.child.exitCode === null) launched.child.kill('SIGKILL');
    }
  } finally {
    try {
      const pid = Number(readFileSync(launchPid, 'utf8'));
      if (Number.isInteger(pid) && pid > 0) process.kill(pid, 'SIGTERM');
    } catch {
      // The launch fixture may never have reached its listen callback.
    }
  }

  process.stdout.write('occ cli verify: ok\n');
} finally {
  // This process holds the store's SQLite connections open (it writes fixtures
  // and reads versions in-process); on Windows an open handle makes the
  // recursive delete below fail with EPERM, so close them first.
  const { resetSqliteStoreForTests } = await import('../server/storage/sqlite-store.ts');
  resetSqliteStoreForTests();
  rmSync(HOME, { recursive: true, force: true });
}
