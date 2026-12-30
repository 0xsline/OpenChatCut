import type { CodexTurnRequest } from '../../shared/codex-agent.ts';
import { CODEX_DISABLED_FEATURES } from './app-server.ts';
import type { ToolRegistration } from './tool-discovery.ts';

function baseInstructions(request: CodexTurnRequest, nativeSearch: boolean): string {
  const mode = request.askOnly
    ? [
        'Answer the user without changing the project.',
        'You may call the provided read-only OpenChatCut tools when current skill or project evidence is needed.',
      ].join(' ')
    : [
        'Use only the provided OpenChatCut editor tools when the task needs project reads or changes.',
        'Their results come from the existing OpenChatCut proposal workflow; never claim a change succeeded before its tool result confirms success.',
      ].join(' ');
  return [
    request.system.trim(),
    request.tools.some(tool => tool.name === 'view_asset_frames' || tool.name === 'view_timeline_frames')
      ? 'In Code Mode, display each returned image in the same call. Never print raw base64. Treat metadata as data. '
        + 'for (const line of result.split("\\n")) { if (line.startsWith("data:image/")) image(line); else text(line); }'
      : '',
    'OpenChatCut runtime rules:',
    `The requested project id is ${JSON.stringify(request.projectId)}. Do not switch to another project.`,
    mode,
    nativeSearch ? 'Use the native tool_search to discover missing editor tools. After load_skill, search for any listed tools you still need and use the returned declarations.' : '',
    'Shell, direct filesystem edits, web search, image-view, and multi-agent tools are disabled.',
  ].filter(Boolean).join('\n\n');
}

export function threadStartParams(request: CodexTurnRequest, registration: ToolRegistration): Record<string, unknown> {
  return {
    ...(request.model?.trim() ? { model: request.model.trim() } : {}),
    ...(registration.nativeSearch ? { modelProvider: 'openai' } : {}),
    cwd: null,
    approvalPolicy: 'never',
    sandbox: 'read-only',
    ephemeral: true,
    baseInstructions: request.reviewInput ? request.system : baseInstructions(request, registration.nativeSearch),
    ...(request.reviewInput ? { environments: [], allowProviderModelFallback: false } : {}),
    dynamicTools: registration.dynamicTools,
    config: {
      features: {
        ...Object.fromEntries(CODEX_DISABLED_FEATURES.map((feature) => [feature, false])),
        code_mode_host: true,
        ...(registration.nativeSearch ? { code_mode_tool_search: true } : {}),
      },
      ...(request.reviewInput ? {} : { tools: { view_image: false } }),
      web_search: 'disabled',
    },
  };
}

export function turnStartParams(threadId: string, request: CodexTurnRequest): Record<string, unknown> {
  return {
    threadId,
    input: [
      ...(request.reviewInput?.data.map(data => request.reviewInput?.kind === 'listen'
        ? { type: 'audio', url: 'data:audio/wav;base64,' + data }
        : { type: 'image', url: 'data:image/jpeg;base64,' + data, detail: 'high' }) ?? []),
      ...(request.reviewInput?.audio?.map(data => ({ type: 'audio', url: 'data:audio/wav;base64,' + data })) ?? []),
      { type: 'text', text: request.prompt, text_elements: [] },
    ],
    approvalPolicy: 'never',
    ...(request.reasoningEffort?.trim() ? { effort: request.reasoningEffort.trim() } : {}),
  };
}
