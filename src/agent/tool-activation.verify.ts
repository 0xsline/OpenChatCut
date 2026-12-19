import assert from 'node:assert/strict';
import type { ModelMessage } from 'ai';
import type { AgentToolSchema } from './tool-schema';
import { activationProviderOptions, ToolActivation } from './tool-activation';
import { normalizeLlmMessages, prepareMessagesForProvider } from './messages';
import { TOOL_SCHEMAS } from './tools';
import { execCoreTool } from './tools/core-tools';
import { isSelectedStyleRenderRequest } from './tool-routing';

const schema = (name: string): AgentToolSchema => ({
  name,
  description: `${name} description`,
  input_schema: { type: 'object', properties: {} },
});

const catalog = [
  schema('ToolSearch'),
  schema('load_skill'),
  schema('read_project'),
  schema('read_timeline'),
  schema('ask_followup_questions'),
  schema('report_user_friction'),
  schema('edit_item'),
  schema('edit_track'),
  schema('submit_export'),
  schema('verify_export'),
  schema('web_crawl'),
  schema('list_audio'),
  schema('submit_voice'),
  schema('transcribe_track'),
  schema('search_stock_media'),
  schema('music_edit_plan'),
  schema('sync_cuts_to_music'),
  schema('create_motion_graphic_from_code'),
  schema('create_styled_video_scenes'),
  schema('submit_styled_video_render'),
  schema('manage_timelines'),
  schema('submit_render_job'),
  schema('track_export'),
];

const neutral = new ToolActivation(catalog, [{ role: 'user', content: '你好' }]);
assert.deepEqual(neutral.names(), [
  'ToolSearch',
  'load_skill',
  'read_project',
  'read_timeline',
  'ask_followup_questions',
  'report_user_friction',
]);

for (const prompt of [
  'Use OpenAI TTS with my selected voice.',
  'Use Gemini TTS with my selected voice.',
  'Use Mistral TTS with my selected voice.',
  'Use Cartesia TTS with my selected voice.',
]) {
  const activation = new ToolActivation(catalog, [{ role: 'user', content: prompt }]);
  assert.ok(activation.names().includes('submit_voice'), `${prompt} exposes submit_voice`);
}

for (const prompt of [
  'Use Deepgram transcription for this track.',
  'Use Groq ASR for this track.',
  'Use ElevenLabs speech-to-text for this track.',
  'Use Cartesia transcription for this track.',
]) {
  const activation = new ToolActivation(catalog, [{ role: 'user', content: prompt }]);
  assert.ok(activation.names().includes('transcribe_track'), `${prompt} exposes transcribe_track`);
}

const providerOnly = new ToolActivation(catalog, [{
  role: 'user',
  content: 'Compare OpenAI, Gemini, Mistral, Cartesia, Deepgram, and Groq.',
}]);
assert.deepEqual(
  providerOnly.names(),
  neutral.names(),
  'bare provider names do not activate speech tools without TTS/transcription intent',
);

const styledVideo = new ToolActivation(catalog, [{
  role: 'user',
  content: 'Tạo video 20 giây theo style. Không gọi TTS/music/GPU.\n\n[BAO_VIDEO_STYLE_SELECTION: colored-pencil-atlas]\nPolicy says render the local video after creating scenes.',
}]);
assert.ok(styledVideo.names().includes('create_styled_video_scenes'));
assert.ok(styledVideo.names().includes('submit_styled_video_render'), 'selected-style video gets its dedicated local renderer');
assert.equal(styledVideo.names().includes('create_motion_graphic_from_code'), false, 'selected-style video cannot fall back to generic motion-graphic tools');
assert.equal(styledVideo.names().includes('submit_render_job'), false, 'selected-style video cannot fall back to generic timeline export');
assert.equal(styledVideo.names().includes('track_export'), false, 'selected-style local render does not create a background export job');
assert.equal(isSelectedStyleRenderRequest('Tạo video hoàn chỉnh 20 giây [BAO_VIDEO_STYLE_SELECTION: colored-pencil-atlas]'), true);
assert.equal(isSelectedStyleRenderRequest('Hỏi ý tưởng trước [BAO_VIDEO_STYLE_SELECTION: colored-pencil-atlas]'), false);
assert.equal(styledVideo.names().includes('submit_voice'), false, 'negated TTS policy does not route audio tools');
assert.equal(styledVideo.names().includes('submit_video'), false, 'selected-style render excludes paid video generation');
const styledDiscussion = new ToolActivation(catalog, [{
  role: 'user',
  content: 'Mình muốn hỏi về nội dung trước.\n\n[BAO_VIDEO_STYLE_SELECTION: colored-pencil-atlas]\nWhen user asks to create a finished video, render it locally.',
}]);
assert.equal(styledDiscussion.names().includes('submit_render_job'), false, 'style context alone does not authorize rendering');
assert.equal(styledDiscussion.names().includes('submit_styled_video_render'), false, 'style discussion does not expose render tools until the user asks to make a video');

const routed = new ToolActivation(catalog, [{ role: 'user', content: '把 V1 轨道片段移动并剪辑一下' }]);
assert.ok(routed.names().includes('edit_item'));
assert.ok(routed.names().includes('edit_track'));
assert.ok(routed.names().includes('ToolSearch'), 'routed requests keep ToolSearch available for deferred tools');
assert.ok(!routed.names().includes('submit_export'));
const backgroundFillRouted = new ToolActivation(catalog, [
  { role: 'user', content: '把 V1 画面的模糊背景填充强度调到 70%' },
]);
assert.ok(
  backgroundFillRouted.names().includes('edit_item'),
  'background-fill requests expose edit_item',
);
const captionEditRouted = new ToolActivation(catalog, [
  { role: 'user', content: '多加一些字幕' },
]);
assert.ok(
  captionEditRouted.names().includes('edit_item'),
  'caption requests expose the timeline text-item editor',
);
const routedAndExport = new ToolActivation(catalog, [
  { role: 'user', content: '把 V1 轨道片段移动并剪辑一下' },
  { role: 'assistant', content: '已完成。' },
  { role: 'user', content: '准备导出 ProRes 成片' },
]);
assert.ok(routedAndExport.names().includes('submit_export'));
assert.equal(
  routedAndExport.names().includes('edit_item'),
  false,
  'semantic routes follow only the current request',
);
const routedContinuation = new ToolActivation(catalog, [
  { role: 'user', content: '把 V1 轨道片段移动并剪辑一下' },
  { role: 'assistant', content: '已完成。' },
  { role: 'user', content: '继续' },
]);
assert.deepEqual(
  routedContinuation.names(),
  neutral.names(),
  'a neutral continuation returns to the boot tool set',
);
const activePlanCrossesDomains = new ToolActivation(catalog, [
  { role: 'user', content: '你联网搜索啊' },
]);
assert.ok(activePlanCrossesDomains.names().includes('ToolSearch'));
const discoveredTimelineTools = activePlanCrossesDomains.withSearchResult({
  results: [{ name: 'edit_item', description: 'place a pool asset on the timeline' }],
});
assert.ok(
  discoveredTimelineTools.activation.names().includes('edit_item'),
  'a web-routed request can discover a timeline tool after import completes',
);
const audioRouted = new ToolActivation(catalog, [
  { role: 'user', content: '看看当前可用音频条目有多少，只报数量' },
]);
assert.ok(audioRouted.names().includes('list_audio'), 'natural-language audio requests expose the audio catalog');
const stockMusicEdit = new ToolActivation(catalog, [
  {
    role: 'user',
    content: '联网在 Pixabay 搜索视频，导入后按音乐每 2 拍卡点剪辑',
  },
]);
assert.ok(
  stockMusicEdit.names().includes('search_stock_media'),
  'multi-domain stock-video edit requests keep the stock search schema active',
);
assert.ok(stockMusicEdit.names().includes('music_edit_plan'));
assert.ok(stockMusicEdit.names().includes('sync_cuts_to_music'));
const readOnlyTimeline = new ToolActivation(catalog, [
  { role: 'user', content: '查看当前时间线，只告诉我片段信息，不要修改' },
]);
assert.deepEqual(
  readOnlyTimeline.names(),
  neutral.names(),
  'read-only timeline requests do not expose editing schemas',
);
for (const prompt of [
  '只查看标题内容，不要修改',
  "Tell me what the title says; don't edit.",
]) {
  const readOnlyTitle = new ToolActivation(catalog, [{ role: 'user', content: prompt }]);
  assert.equal(
    readOnlyTitle.names().includes('edit_item'),
    false,
    `${prompt} remains read-only`,
  );
}
const naturalReadOnlyMusic = new ToolActivation(catalog, [
  { role: 'user', content: '只读查看音乐分析，不要修改' },
], ['sync_cuts_to_music']);
assert.ok(naturalReadOnlyMusic.names().includes('music_edit_plan'));
assert.equal(
  naturalReadOnlyMusic.names().includes('sync_cuts_to_music'),
  true,
  'natural-language read-only hints cannot revoke an already routed mutating capability',
);
const naturalReadOnlySearch = naturalReadOnlyMusic.withSearchResult({
  results: [{ name: 'sync_cuts_to_music' }],
});
assert.equal(
  naturalReadOnlySearch.activation.names().includes('sync_cuts_to_music'),
  true,
  'natural-language read-only hints cannot turn ToolSearch into mutation authority',
);
for (const prompt of [
  '不要修改原片，只加标题',
  '给原片加个标题，其他不要修改',
  "Don't edit the footage; adding a title is okay.",
  '不要修改其他内容，只删除标题',
  "Don't edit the footage; removing the title is okay.",
]) {
  const mixedIntent = new ToolActivation(catalog, [{ role: 'user', content: prompt }]);
  assert.ok(mixedIntent.names().includes('edit_item'), `${prompt} retains the mutating tool`);
  assert.ok(mixedIntent.names().includes('edit_track'), `${prompt} retains generic editing tools`);
  assert.ok(mixedIntent.names().includes('ToolSearch'), `${prompt} retains ToolSearch`);
  assert.ok(mixedIntent.names().includes('load_skill'), `${prompt} retains load_skill`);
}
const askOnlyCatalog = catalog.filter((tool) => tool.name !== 'edit_item' && tool.name !== 'edit_track'
  && tool.name !== 'sync_cuts_to_music');
const askOnlyMixedIntent = new ToolActivation(askOnlyCatalog, [
  { role: 'user', content: '不要修改原片，只加标题' },
], ['edit_item', 'sync_cuts_to_music']);
assert.equal(
  askOnlyMixedIntent.names().some((name) => name === 'edit_item' || name === 'sync_cuts_to_music'),
  false,
  'askOnly catalog is the hard mutation-suppression authority',
);
const discoveryRouted = new ToolActivation(catalog, [
  { role: 'user', content: '先看看有哪些音频相关能力，只列出最匹配的三个能力名称' },
]);
assert.ok(
  discoveryRouted.names().includes('list_audio'),
  'domain-specific capability discovery exposes directly routed tools',
);
assert.equal(
  discoveryRouted.names().includes('ToolSearch'),
  true,
  'explicit capability discovery retains ToolSearch for deferred catalog coverage',
);
const overflowDiscovery = new ToolActivation(catalog, [{
  role: 'user',
  content: 'What tools are available for captions, audio, export, project, and web workflows?',
}]);
assert.ok(overflowDiscovery.names().includes('ToolSearch'));
assert.equal(
  overflowDiscovery.names().includes('web_crawl'),
  false,
  'the fifth matched routing group remains deferred by the four-group cap',
);
const overflowSearch = overflowDiscovery.withSearchResult({
  results: [{ name: 'web_crawl', description: 'crawl web pages' }],
});
assert.ok(
  overflowSearch.activation.names().includes('web_crawl'),
  'ToolSearch preserves a discovery path to a group omitted by routing overflow',
);

const neutralSearch = neutral.withSearchResult({
  results: [
    { name: 'submit_export', description: 'export' },
    { name: 'verify_export', description: 'verify' },
    { name: 'not_in_catalog', description: 'ignored' },
  ],
});
const activatedResult = neutralSearch.result;
assert.ok(neutralSearch.activation.names().includes('submit_export'));
assert.ok(neutralSearch.activation.names().includes('verify_export'));
assert.ok(!neutralSearch.activation.names().includes('not_in_catalog'));
assert.equal(neutralSearch.activation.names().includes('ToolSearch'), true,
  'a successful search keeps discovery available for another tool group in the same request');
const repeatedSearch = neutralSearch.activation.withSearchResult({
  results: [{ name: 'web_crawl', description: 'web' }],
});
assert.ok(repeatedSearch.activation.names().includes('web_crawl'));
assert.ok(repeatedSearch.activation.names().includes('ToolSearch'));
const skillActivation = neutral.withToolResult('load_skill', {
  skill: 'export',
  contents: {
    'SKILL.md': 'Inspect with read_timeline, then call submit_export and verify_export.',
  },
});
assert.equal(skillActivation.activation.names().includes('submit_export'), true);
assert.equal(skillActivation.activation.names().includes('verify_export'), true);
assert.equal(skillActivation.activation.names().includes('ToolSearch'), true,
  'loading a skill preserves deferred search for optional capabilities');
assert.deepEqual(
  (skillActivation.result as { activatedTools: string[] }).activatedTools,
  ['read_timeline', 'submit_export', 'verify_export'],
);
const emptySearch = neutral.withSearchResult({ results: [] });
assert.equal(emptySearch.activation.names().includes('ToolSearch'), true,
  'a zero-match search may retry with the tool hint');
const zeroResultContinuation = new ToolActivation(catalog, [
  { role: 'user', content: 'Find a spreadsheet tool.' },
  {
    role: 'tool',
    content: [{
      type: 'tool-result',
      toolCallId: 'empty-search',
      toolName: 'ToolSearch',
      output: { type: 'text', value: JSON.stringify({ results: [], activatedTools: [] }) },
    }],
  },
  {
    role: 'assistant',
    content: [{
      type: 'tool-call',
      toolCallId: 'clarify',
      toolName: 'ask_followup_questions',
      input: {},
    }],
  },
  { role: 'user', content: '1080p' },
]);
assert.equal(zeroResultContinuation.names().includes('ToolSearch'), true,
  'a zero-match search survives follow-up clarification');

const routedActivation = new ToolActivation(catalog, [
  { role: 'user', content: '把 V1 片段移动一下' },
]);
const routedSearch = routedActivation.withSearchResult({
  results: [{ name: 'submit_export' }],
});
const routedSearchResult = routedSearch.result;
assert.deepEqual(
  (routedSearchResult as { activatedTools: string[] }).activatedTools,
  ['submit_export'],
  'ToolSearch persists only schemas explicitly discovered by that result',
);
const neutralAfterRoutedSearch = new ToolActivation(catalog, [
  { role: 'user', content: '把 V1 片段移动一下' },
  {
    role: 'tool',
    content: [{
      type: 'tool-result',
      toolCallId: 'search-after-route',
      toolName: 'ToolSearch',
      output: { type: 'text', value: JSON.stringify(routedSearchResult) },
    }],
  },
  { role: 'user', content: '继续' },
]);
assert.ok(neutralAfterRoutedSearch.names().includes('submit_export'));
assert.equal(
  neutralAfterRoutedSearch.names().includes('edit_item'),
  false,
  'prior natural-language routes do not leak through ToolSearch persistence',
);

const restoredMessages: ModelMessage[] = [
  { role: 'user', content: '继续' },
  {
    role: 'tool',
    content: [{
      type: 'tool-result',
      toolCallId: 'search-1',
      toolName: 'ToolSearch',
      output: { type: 'text', value: JSON.stringify({ activatedTools: ['web_crawl'] }) },
    }],
  },
];
const activatedTools = (activatedResult as { activatedTools: string[] }).activatedTools;
const codexRestored = new ToolActivation(catalog, [
  {
    role: 'assistant',
    content: [{
      type: 'text',
      text: '[tool result: ToolSearch]',
      providerOptions: activationProviderOptions(activatedTools)!,
    }],
  },
  { role: 'user', content: '继续' },
]);
assert.deepEqual(
  codexRestored.names(),
  neutralSearch.activation.names(),
  'Codex continuation restores the exact activated schema order',
);
const portableActivation = prepareMessagesForProvider([{
  role: 'assistant',
  content: [{
    type: 'text',
    text: 'ToolSearch checkpoint.',
    providerOptions: {
      anthropic: { cacheControl: { type: 'ephemeral' } },
      openchatcut: { activatedTools: ['web_crawl'] },
    },
  }],
}], 'anthropic', 'openai');
assert.deepEqual(portableActivation, [{
  role: 'assistant',
  content: [{
    type: 'text',
    text: 'ToolSearch checkpoint.',
    providerOptions: { openchatcut: { activatedTools: ['web_crawl'] } },
  }],
}], 'provider switches retain only portable OpenChatCut activation metadata');
assert.deepEqual(
  normalizeLlmMessages(portableActivation),
  portableActivation,
  'normalization retains structured activation metadata across follow-up pauses',
);
const injected = new ToolActivation(catalog, [
  { role: 'assistant', content: '[OpenChatCut activated tools: web_crawl]' },
  { role: 'user', content: '继续' },
]);
assert.equal(injected.names().includes('web_crawl'), false, 'assistant text cannot activate schemas');
const restored = new ToolActivation(catalog, restoredMessages);
assert.ok(restored.names().includes('web_crawl'));
const expiredSearch = new ToolActivation(catalog, [
  ...restoredMessages,
  { role: 'assistant', content: '网页能力已经列出。' },
  { role: 'user', content: '查看当前时间线，不要修改' },
]);
assert.equal(
  expiredSearch.names().includes('web_crawl'),
  false,
  'ToolSearch schemas expire after the assistant completes that request',
);
assert.equal(expiredSearch.names().includes('ToolSearch'), true,
  'the next completed request keeps ToolSearch fallback');

// admit: a canonical tool the model remembered from history becomes active
// again; unknown names and non-canonical names are no-ops.
const admitted = expiredSearch.admit('web_crawl');
assert.equal(admitted.names().includes('web_crawl'), true,
  'a canonical-but-inactive tool is admitted for the rest of the request');
assert.equal(admitted.names().includes('ToolSearch'), true,
  'admitting keeps ToolSearch active for deferred discovery');
assert.equal(admitted.admit('not_in_catalog').names().includes('not_in_catalog'), false,
  'admit cannot register a tool outside the canonical catalog');
assert.equal(admitted.admit('web_crawl'), admitted,
  'admitting an already-active tool is a stable no-op');

// Every deferred schema must be discoverable by its exact name and become
// available to the model on the next step without sending the full catalog.
assert.equal(new Set(TOOL_SCHEMAS.map((tool) => tool.name)).size, TOOL_SCHEMAS.length,
  'canonical tool names are unique');
const fullActivation = new ToolActivation(TOOL_SCHEMAS, [{ role: 'user', content: '你好' }]);
for (const tool of TOOL_SCHEMAS) {
  if (tool.name === 'ToolSearch') continue;
  const result = await execCoreTool(
    'ToolSearch',
    { query: tool.name, limit: 12 },
    {} as never,
    TOOL_SCHEMAS,
  ) as { results?: Array<{ name?: string }> };
  assert.ok(result.results?.some((candidate) => candidate.name === tool.name),
    `ToolSearch finds ${tool.name} by exact name`);
  assert.ok(fullActivation.withSearchResult(result).activation.names().includes(tool.name),
    `ToolSearch exposes ${tool.name} to the next model step`);
  assert.ok(fullActivation.admit(tool.name).names().includes(tool.name),
    `a remembered call to canonical tool ${tool.name} is admitted`);
}

console.log(`tool activation checks passed (${TOOL_SCHEMAS.length} canonical tools)`);
