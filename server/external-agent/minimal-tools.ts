import type { Tool } from '@modelcontextprotocol/sdk/types.js';

const shortcuts = ['openchatcut_status', 'list_projects', 'target_project(projectId)', 'begin_edit_session', 'read_timeline(editSessionId)', 'read_project(editSessionId)', 'review_edit_session(editSessionId)'];

export function minimalTools(tools: readonly Tool[]): Tool[] {
  if (!tools.length) return [];
  const quick = shortcuts.filter((entry) => tools.some(t => entry.split('(')[0] === t.name));
  return [
    {
      name: 'describe_tools',
      description: 'Search available OpenChatCut tools by short keywords (query), or fetch complete schemas by exact names (up to 4). Use call_tool to run one.',
      inputSchema: { type: 'object', properties: {
        query: { type: 'string', maxLength: 128 },
        names: { type: 'array', items: { type: 'string' }, maxItems: 4 },
      } },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'call_tool',
      description: 'Run an OpenChatCut tool with its arguments object. Quick calls: ' + quick.join(', ') + '. Use describe_tools for other tools and options.',
      inputSchema: { type: 'object', properties: {
        name: { type: 'string' }, arguments: { type: 'object', additionalProperties: true },
      }, required: ['name'] },
      annotations: { readOnlyHint: false },
    },
  ];
}

// Only search the live, permission-filtered catalog. Never reflect unknown names.
export function searchTools(args: unknown, tools: readonly Tool[]) {
  const { names, query } = (args ?? {}) as { names?: unknown; query?: unknown };
  const exact = Array.isArray(names) && names.length > 0;
  const terms = typeof query === 'string' ? query.slice(0,128).toLowerCase().split(/[\s,，、]+/u).filter(Boolean) : [];
  if (exact && (names.length > 4 || names.some(n => typeof n !== 'string'))) {
    return { text: 'Supply up to four exact tool names.', isError: true };
  }
  if (!exact && !terms.length) return { text: 'Supply short keywords or exact names.', isError: true };
  const results = tools.map(tool => {
    const name = tool.name.toLowerCase();
    const title = (tool.title ?? '').toLowerCase();
    const body = (tool.description ?? '').toLowerCase();
    const score = exact ? Number(names.includes(tool.name)) : terms.reduce((n, word) =>
      n + (name === word ? 50 : name.includes(word) ? 10 : title.includes(word) ? 6 : body.includes(word) ? 1 : 0), 0);
    return { tool, score };
  }).filter(row => row.score).sort((a,b) => b.score - a.score).slice(0, 10);
  if (!results.length) return { text: 'No available match. Try a shorter keyword.', isError: true };
  const text = results.map(({tool}, i) => {
    if (exact || (i === 0 && JSON.stringify(tool.inputSchema).length <= 900)) {
      return JSON.stringify({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema });
    }
    return tool.name + ' — ' + (tool.title || tool.description || '').slice(0, 90);
  }).join('\n');
  return { text, isError: false };
}

export function resolveMinimalCall(args: unknown, catalog: readonly Tool[]) {
  const { name, arguments: input = {} } = (args ?? {}) as { name?: unknown; arguments?: unknown };
  if (typeof name !== 'string' || name === 'describe_tools' || name === 'call_tool'
    || !catalog.some(t => t.name === name) || !input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Unavailable tool or invalid arguments. Check describe_tools.');
  }
  return { name, input };
}

export function routeMinimalTool(name: string, args: unknown, tools: readonly Tool[]) {
  if (name === 'call_tool') return resolveMinimalCall(args, tools);
  if (name !== 'describe_tools') throw new Error('Unknown entry point.');
  const { text, isError } = searchTools(args, tools);
  return { content: [{ type: 'text' as const, text }], isError };
}
