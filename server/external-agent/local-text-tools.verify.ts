import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolateVerifyHome } from '../../shared/verify-home.ts';
import type { AgentContext } from '../../src/agent/context';

const fixture = await mkdtemp(join(tmpdir(), 'occ-text-tool-'));
const restoreHome = isolateVerifyHome(fixture);
const previousDataDir = process.env.OPENCHATCUT_DATA_DIR;
process.env.OPENCHATCUT_DATA_DIR = join(fixture, 'profile');
try {
  const { TOOL_SCHEMAS, executeTool } = await import('../../src/agent/tools');
  const { ASK_MODE_TOOL_SCHEMAS } = await import('../../src/agent/ask-mode-tools');
  const { policyForTool, validateAgentToolInvocation } = await import('../../src/agent/execution-policy');
  const { offlineExternalToolSchemas } = await import('./offline-tools');
  const { executeOfflineTool } = await import('./offline-executor');
  const { assertOfflineToolAllowed } = await import('./offline-tool-authorization');
  const { seedKeystore } = await import('../keystore');
  const name = 'read_local_text_file';
  const schema = TOOL_SCHEMAS.find((tool) => tool.name === name);
  assert.ok(schema, 'built-in schema registered');
  const catalog = JSON.parse(await readFile(new URL('../../assets/agent/openchatcut-tool-schemas.json', import.meta.url), 'utf8'));
  for (const mode of ['edit', 'ask']) {
    assert.deepEqual(catalog[mode].find((tool: { name: string }) => tool.name === name), schema,
      `generated ${mode} schema matches runtime revision requirements`);
  }
  assert.ok(ASK_MODE_TOOL_SCHEMAS.some((tool) => tool.name === name), 'available in read-only Q&A');
  assert.ok(offlineExternalToolSchemas().some((tool) => tool.name === name), 'server-direct schema registered');
  assert.deepEqual(policyForTool(name), { effect: 'read', recovery: 'pure' });
  const path = join(fixture, '中文 分镜.txt');
  await writeFile(path, '甲😀乙\n丙');
  // An external MCP agent has no OS folder grant: without an explicit root it
  // must not read arbitrary local text (the desktop IPC path stays user-driven).
  assert.equal(
    (await executeOfflineTool(name, { path }, {} as AgentContext) as Record<string, unknown>).code,
    'IMPORT_ROOTS_NOT_CONFIGURED',
    'MCP reads require an explicit import root',
  );
  seedKeystore({ AGENT_IMPORT_ROOTS: fixture });
  assert.doesNotThrow(() => assertOfflineToolAllowed(name, { path }, 'http://localhost'));
  assert.equal(validateAgentToolInvocation(schema, { path, limit: 2 }, [schema]).ok, true);
  assert.equal(validateAgentToolInvocation(schema, { path, offset: 1, revision: 'a'.repeat(64) }, [schema]).ok, true);
  for (const args of [{ path, limit: 16_001 }, { path, offset: 1.1 }, { path, offset: 1 }, { path, extra: true }, {}]) {
    assert.equal(validateAgentToolInvocation(schema, args, [schema]).ok, false);
  }
  const ctx = {} as AgentContext; // Reading must not touch project state or editor commands.
  const result = await executeOfflineTool(name, { path, limit: 2 }, ctx) as Record<string, unknown>;
  assert.equal(result.ok, true);
  assert.equal(result.content, '甲😀');
  assert.equal(result.contentTrust, 'untrusted');
  assert.equal(result.nextOffset, 2);
  const next = await executeOfflineTool(name, { path, offset: result.nextOffset, revision: result.revision }, ctx) as Record<string, unknown>;
  assert.equal(next.content, '乙\n丙');
  assert.equal(next.nextOffset, null);
  assert.equal(next.contentTrust, 'untrusted');
  assert.equal((await executeOfflineTool(name, { path, offset: 1 }, ctx) as Record<string, unknown>).code, 'INVALID_REQUEST');
  await writeFile(path, Buffer.from([0xff]));
  assert.equal((await executeOfflineTool(name, { path, offset: 2, revision: result.revision }, ctx) as Record<string, unknown>).code, 'FILE_CHANGED');
  assert.equal((await executeOfflineTool(name, { path: join(fixture, 'missing.txt') }, ctx) as Record<string, unknown>).code, 'FILE_NOT_FOUND');  const globals = globalThis as unknown as { window?: unknown };
  const previousWindow = globals.window;
  globals.window = { openChatCutDesktop: { readLocalTextFile: async () => ({
    path, content: 'IPC content', contentTrust: 'untrusted',
  }) } };
  try {
    const desktopResult = await executeTool(name, { path }, ctx) as Record<string, unknown>;
    assert.equal(desktopResult.ok, true);
    assert.equal(desktopResult.content, 'IPC content', 'built-in executor dispatches through desktop bridge');
    assert.equal(desktopResult.contentTrust, 'untrusted');
  } finally {
    if (previousWindow === undefined) delete globals.window;
    else globals.window = previousWindow;
  }
  const source = await readFile(new URL('../../desktop/preload.ts', import.meta.url), 'utf8');
  assert.match(source, /ipcRenderer\.invoke\(AGENT_LOCAL_TEXT_CHANNEL, request\)/, 'preload sends only the dedicated bounded IPC request');
  console.log('local-text-tools.verify: built-in dispatch, Ask/schema validation, read policy, offline execution and pagination passed');
} finally {
  restoreHome();
  if (previousDataDir === undefined) delete process.env.OPENCHATCUT_DATA_DIR;
  else process.env.OPENCHATCUT_DATA_DIR = previousDataDir;
  await rm(fixture, { recursive: true, force: true });
}
