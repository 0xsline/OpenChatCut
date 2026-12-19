import assert from 'node:assert/strict';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import {
  activatedMcpToolNames,
  activateMcpToolExposure,
  initialMcpToolExposure,
  projectMcpToolExposure,
  requestedMcpToolExposure,
} from './mcp-tool-exposure.ts';
import { mcpServerInstructions } from './mcp-instructions.ts';
import { fullMcpTools, mcpToolInputSchema } from './mcp-tool-catalog.ts';
import { DEFAULT_MCP_SSE_KEEP_ALIVE_MS, resolveMcpSseKeepAliveMs } from './mcp-keepalive.ts';
import { UPLOAD_TOOL_SCHEMAS } from '../../src/agent/tools/schemas/upload-tools.ts';
const controls = { openchatcut_status: true } as const;

assert.equal(requestedMcpToolExposure({
  url: '/api/external-mcp/mcp',
  headers: {},
} as never), 'full');
assert.equal(requestedMcpToolExposure({
  url: '/api/external-mcp/mcp?toolExposure=progressive',
  headers: {},
} as never), 'progressive');
for (const request of [
  { url: '/mcp', headers: { 'x-openchatcut-tool-exposure': 'claude-code' } },
  { url: '/mcp?toolExposure=claude-code', headers: {} },
]) assert.equal(requestedMcpToolExposure(request as never), 'claude-code');
assert.equal(requestedMcpToolExposure({ url: '/mcp', headers: {
  'x-openchatcut-tool-exposure': 'unknown',
} } as never), 'full');
assert.equal(requestedMcpToolExposure({
  url: '/api/external-mcp/mcp',
  headers: { 'x-openchatcut-tool-exposure': 'progressive' },
} as never), 'progressive');
const catalog: Tool[] = [
  { name: 'openchatcut_status', inputSchema: { type: 'object' } },
  { name: 'ToolSearch', inputSchema: { type: 'object' } },
  { name: 'load_skill', inputSchema: { type: 'object' } },
  { name: 'read_project', inputSchema: { type: 'object' } },
  { name: 'submit_export', inputSchema: { type: 'object' } },
  { name: 'edit_captions', inputSchema: { type: 'object' } },
];

const full = initialMcpToolExposure('full');
assert.deepEqual(projectMcpToolExposure(full, catalog, controls), catalog);

// Native discovery receives all permitted definitions, including tools that
// have never been activated by the app. Only the duplicate search is omitted.
const native = initialMcpToolExposure('claude-code');
const annotated = catalog.map((tool) => ({ ...tool, _meta: { existing: 'retained' } }));
const nativeTools = projectMcpToolExposure(native, annotated, controls);
assert.deepEqual(nativeTools.map((tool) => tool.name), catalog
  .filter((tool) => tool.name !== 'ToolSearch').map((tool) => tool.name));
for (const tool of nativeTools) {
  assert.equal(tool._meta?.existing, 'retained');
  assert.equal(tool._meta?.['anthropic/alwaysLoad'],
    ['openchatcut_status', 'load_skill', 'read_project'].includes(tool.name));
  assert.deepEqual(tool.inputSchema, catalog.find((entry) => entry.name === tool.name)?.inputSchema);
}
assert.equal(annotated[0]._meta.existing, 'retained');
assert.equal('anthropic/alwaysLoad' in annotated[0]._meta, false, 'projection never mutates a shared catalog');
assert.equal(activateMcpToolExposure(native, 'load_skill', {
  contents: { 'SKILL.md': 'Use edit_captions.' },
}, catalog), native, 'native discovery does not change the MCP list on Skill activation');
assert.equal(projectMcpToolExposure(native, catalog.filter((tool) => tool.name !== 'edit_captions'), controls)
  .some((tool) => tool.name === 'edit_captions'), false, 'loading hints never expand the permitted catalog');
assert.match(mcpServerInstructions('test', 'claude-code'), /native ToolSearch/);

const first = initialMcpToolExposure('progressive');
assert.deepEqual(
  projectMcpToolExposure(first, catalog, controls).map((tool) => tool.name),
  ['openchatcut_status', 'ToolSearch', 'load_skill', 'read_project'],
);
const searched = activateMcpToolExposure(first, 'ToolSearch', {
  results: [{ name: 'submit_export' }, { name: 'not_a_tool' }],
}, catalog, 10);
assert.equal(searched.revision, first.revision + 1);
assert.deepEqual(searched.lastActivation, {
  source: 'tool_search', names: ['submit_export'], at: 10,
});
assert.equal(
  projectMcpToolExposure(searched, catalog, controls)
    .some((tool) => tool.name === 'submit_export'),
  true,
);

const loaded = activateMcpToolExposure(first, 'load_skill', {
  skill: 'export',
  contents: {
    'SKILL.md': 'Read captions with read_project, then call edit_captions. Do not call submit_export.',
  },
}, catalog, 20);
assert.deepEqual(loaded.lastActivation, {
  source: 'load_skill', names: ['submit_export', 'edit_captions'], at: 20,
});
assert.deepEqual(
  activatedMcpToolNames('load_skill', {
    contents: { 'SKILL.md': 'Use edit_captions and submit_export.' },
  }, catalog),
  ['submit_export', 'edit_captions'],
);
assert.equal(first.names.includes('edit_captions'), false, 'session exposure is immutable');

const unchanged = activateMcpToolExposure(loaded, 'load_skill', {
  contents: { 'SKILL.md': 'No catalog names here.' },
}, catalog, 30);
assert.equal(unchanged, loaded, 'empty activation does not cause list_changed churn');

// Top-level schema combinators (allOf/anyOf/oneOf/not/if/then/else) break Claude Code
// MCP schema registration; MCP projection must flatten them while preserving fields.
const finalizeSource = UPLOAD_TOOL_SCHEMAS.find((tool) => tool.name === 'finalize_uploaded_asset');
assert(finalizeSource, 'finalize_uploaded_asset schema exists');
assert.ok('allOf' in finalizeSource.input_schema, 'internal schema keeps conditional allOf for Ajv');
const finalizeMcpSchema = mcpToolInputSchema(finalizeSource.input_schema);
for (const forbidden of ['allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else']) {
  assert.equal(forbidden in finalizeMcpSchema, false, `MCP inputSchema must omit top-level ${forbidden}`);
}
assert.equal(finalizeMcpSchema.type, 'object');
assert.deepEqual(finalizeMcpSchema.required, ['receipt', 'assetType']);
assert.ok(finalizeMcpSchema.properties && 'editorProjectId' in finalizeMcpSchema.properties);
for (const tool of fullMcpTools()) {
  for (const forbidden of ['allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else']) {
    assert.equal(
      forbidden in tool.inputSchema,
      false,
      `MCP tool ${tool.name} must not expose top-level ${forbidden}`,
    );
  }
}

assert.equal(resolveMcpSseKeepAliveMs(undefined), DEFAULT_MCP_SSE_KEEP_ALIVE_MS);
assert.equal(resolveMcpSseKeepAliveMs('25000'), 25_000);
assert.equal(resolveMcpSseKeepAliveMs('0'), 0);
assert.equal(resolveMcpSseKeepAliveMs('not-a-number'), DEFAULT_MCP_SSE_KEEP_ALIVE_MS);

console.log('MCP progressive tool exposure verification passed');
