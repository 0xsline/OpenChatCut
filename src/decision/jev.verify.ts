// Exercise production browser paths against a deterministic, in-process Jev endpoint.
import assert from 'node:assert/strict';
import type { JevRequest } from '../../shared/jev';
import { applyLiveKeyStatus, applyLiveModels } from '../agent/capabilities';
import type { AgentContext } from '../agent/context';
import { ASK_MODE_TOOL_SCHEMAS } from '../agent/ask-mode-tools';
import { buildServerRunPayload } from '../agent/serverRunProtocol';
import { supplementTools } from '../agent/serverRunToolRouting';
import { executeTool, TOOL_SCHEMAS } from '../agent/tools';
import { execHighlightTool, setHighlightSelector } from '../agent/tools/highlight-tool';
import { makeDraft } from '../editor/store';
import { historyReduce } from '../editor/reducerHistory';
import type { TimelineItem, TimelineState } from '../editor/types';
import { docFromTimeline } from '../persist/projectStore';
import { reviewSpeech, cleanupActions } from './cleanup';
import { requestScores } from './client';
import { suggestTools } from './routing';
import { utterances } from './transcript';

const signal = new AbortController().signal;
const flags = { JEV_CLEANUP: '1', JEV_HIGHLIGHTS: '1', JEV_ROUTING: '1' };
const requests: JevRequest[] = [];
const original = globalThis.fetch;
let probability: (candidate: string) => number = candidate => candidate.includes('正文') ? 0.99 : 0.01;
let beforeResponse = () => {};
globalThis.fetch = async (url, init) => {
  assert.equal(url, '/api/decision/jev');
  const input = JSON.parse(String(init?.body)) as JevRequest;
  requests.push(input);
  beforeResponse();
  return Response.json({ scores: input.candidates.map(c => ({
    match: probability(c), complete: 0.9, engaging: 0.8,
  })) });
};

function fixture(patch: Partial<TimelineItem> = {}) {
  const state: TimelineState = {
    fps: 30, width: 1920, height: 1080, selectedId: null, items: [{
      id: 'talk', track: 'V1', startFrame: 30, durationInFrames: 240,
      kind: 'video', src: '/synthetic.mp4', name: 'private name',
      transcript: ['开场。', '重说。', '正文。', '收尾。'].map((text, i) => ({
        text, start: i * 2000, end: (i + 1) * 2000, speaker: 'private speaker',
      })), ...patch,
    } as TimelineItem],
  };
  const draft = makeDraft(docFromTimeline(state));
  const ctx: AgentContext = { ...draft, getCreativeMode: () => null, templates: [], audio: [] };
  return { draft, ctx, item: draft.getState().items[0] };
}

const highlight = async (ctx: AgentContext, args: Record<string, unknown> = { topic: '正文' }) =>
  await execHighlightTool('find_highlights', args, ctx) as {
    status: string; count: number; code?: string; selector: string; source?: string;
    shorts: { startFrame: number; endFrame: number; title: string }[]; error?: string;
  };
try {
  applyLiveModels(flags);
  applyLiveKeyStatus({});
  await assert.rejects(requestScores({ task: 'cleanup', candidates: ['test'] }), /disabled/);
  applyLiveKeyStatus({ TYPESAFE_API_KEY: { configured: true } });
  applyLiveModels({});
  assert.deepEqual(await suggestTools('test', TOOL_SCHEMAS), []);
  setHighlightSelector(async () => []);
  const off = fixture();
  assert.equal((await highlight(off.ctx)).status, 'no_match');
  setHighlightSelector(async () => { throw new Error('provider failed'); });
  assert.equal((await highlight(off.ctx)).code, 'unavailable');
  assert.equal(off.draft.getDoc().timelines.length, 1);
  assert.ok((await highlight(off.ctx, { count: 1 })).count > 0, 'untargeted offline fallback');
  assert.equal(requests.length, 0);

  applyLiveModels(flags);
  for (const service of ['liquid', 'cloudflare', 'openrouter', 'off']) {
    applyLiveModels({ ...flags, DECISION_PROVIDER: service });
    assert.deepEqual(await suggestTools('test', TOOL_SCHEMAS), [], 'never borrow TypeSafe credentials');
  }
  assert.equal(requests.length, 0);
  applyLiveKeyStatus({ OPENROUTER_DECISION_API_KEY: { configured: true } });
  applyLiveModels({ ...flags, DECISION_PROVIDER: 'openrouter', DECISION_OPENROUTER_MODEL: 'google/gemini-decision-2' });
  beforeResponse = () => applyLiveModels({ ...flags, DECISION_PROVIDER: 'openrouter', DECISION_OPENROUTER_MODEL: 'cloudflare/clef-2' });
  await assert.rejects(requestScores({ task: 'cleanup', candidates: ['test'] }), /disabled/);
  beforeResponse = () => {};
  assert.equal((await highlight(fixture().ctx)).selector, 'cloudflare/clef-2');
  applyLiveKeyStatus({ TYPESAFE_API_KEY: { configured: true } });
  applyLiveModels(flags);
  const video = fixture({ playbackRate: 2, srcInFrame: 60, durationInFrames: 90 });
  const base = video.draft.getDoc();
  const selected = await highlight(video.ctx);
  assert.equal(selected.status, 'selected');
  assert.equal(selected.count, 1);
  assert.deepEqual(requests.at(-1)?.candidates, ['重说。', '正文。', '收尾。']);
  assert.deepEqual([selected.shorts[0].startFrame, selected.shorts[0].endFrame], [60, 90]);
  const copy = video.draft.getDoc().timelines[1].items[0];
  assert.deepEqual([copy.startFrame, copy.srcInFrame, copy.durationInFrames], [0, 120, 30]);
  assert.equal(video.draft.getDoc().activeTimelineId, base.activeTimelineId);
  assert.deepEqual(video.draft.getDoc().timelines[0], base.timelines[0]);
  const visible = fixture({ deletedWordIdx: [1] });
  assert.deepEqual(utterances(visible.item, 30).map(p => p.indices), [[0], [2], [3]]);
  const audio = fixture({ kind: 'audio', track: 'A1', srcInFrame: 60, durationInFrames: 120 });
  assert.equal((await highlight(audio.ctx)).count, 1);
  assert.deepEqual(requests.at(-1)?.candidates, ['重说。', '正文。']);
  const copiedAudio = audio.draft.getDoc().timelines[1].items[0];
  assert.deepEqual(utterances(copiedAudio, 30).map(p => p.text), ['正文。']);

  const skip = fixture();
  probability = () => 0.1;
  assert.equal((await highlight(skip.ctx)).status, 'no_match');
  probability = () => 0.5;
  assert.equal((await highlight(skip.ctx)).status, 'review');
  assert.equal((await highlight(skip.ctx, { minSeconds: 10 })).status, 'no_candidates');
  probability = () => 0.99;
  beforeResponse = () => { skip.ctx.commands.deleteWords('talk', [1]); };
  assert.ok((await highlight(skip.ctx)).error);
  beforeResponse = () => { applyLiveModels({}); };
  assert.equal((await highlight(skip.ctx)).code, 'disabled');
  beforeResponse = () => {};
  applyLiveModels(flags);
  probability = () => 1.5;
  assert.equal((await highlight(skip.ctx)).code, 'invalid_response');
  assert.equal(skip.draft.getDoc().timelines.length, 1);

  probability = c => /重说|收尾/.test(c) ? 0.9 : 0.1;
  const speech = fixture();
  const current = speech.draft.getState();
  const originalDoc = speech.draft.getDoc();
  const review = await reviewSpeech(speech.item, 30, signal);
  assert.equal(review.suggestions.length, 2);
  assert.equal(JSON.stringify(requests.at(-1)).includes('private'), false);
  assert.deepEqual(cleanupActions(current, review, []), []);
  assert.deepEqual(cleanupActions(current, review, [4]), []);
  assert.deepEqual(cleanupActions({ ...current, items: [{ ...speech.item }] }, review, [0]), []);
  assert.deepEqual(cleanupActions({ ...current, fps: 60 }, review, [0]), []);
  assert.deepEqual(cleanupActions({ ...current, tracks: { [speech.item.track]: { locked: true } } } as TimelineState, review, [0]), []);
  assert.deepEqual(cleanupActions(current, { ...review, suggestions: utterances(speech.item, 30) }, [0, 1, 2, 3]), []);
  assert.equal(speech.draft.getDoc(), originalDoc);
  const actions = cleanupActions(current, review, [0]);
  speech.draft.commands.batch(actions, 'review');
  assert.deepEqual(speech.draft.getState().items.flatMap(i => utterances(i, 30).map(p => p.text)), ['开场。', '正文。', '收尾。']);
  const pending = speech.draft.takeActions();
  assert.equal(pending.length, 1);
  const history = historyReduce({ present: originalDoc, past: [], future: [] }, pending[0]);
  assert.equal(history.past.length, 1);
  assert.equal(historyReduce(history, { type: 'undo' }).present, originalDoc);

  const sound = fixture({ kind: 'audio', track: 'A1' });
  const check = await reviewSpeech(sound.item, 30, signal);
  assert.deepEqual(cleanupActions(sound.draft.getState(), check, [0]), [{ type: 'deleteWords', id: 'talk', idxs: [1] }]);
  const windowReview = await reviewSpeech(audio.item, 30, signal);
  const split = cleanupActions(audio.draft.getState(), windowReview, [0]);
  assert.equal(split[0]?.type, 'split');
  audio.draft.commands.batch(split);
  assert.deepEqual(audio.draft.getState().items.flatMap(i => utterances(i, 30).map(p => p.text)), ['正文。']);

  const transport = { cacheMode: 'short' as const, maxOutputTokens: 4096, systemPrompt: 'private prompt' };
  const text = '从这期播客里只挑聊定价的部分，拆成三条';
  const payload = buildServerRunPayload('test', text + ' private attachment', {}, transport);
  probability = c => c.startsWith('find_highlights') ? 0.95 : 0.05;
  const routed = await supplementTools(payload, text, signal);
  assert.ok(!payload.tools.some(t => t.name === 'find_highlights'));
  assert.ok(routed.tools.some(t => t.name === 'find_highlights'));
  assert.equal(requests.at(-1)?.request, text);
  assert.equal(JSON.stringify(requests.at(-1)).includes('private'), false);
  probability = () => 0.9;
  const ask = buildServerRunPayload('test', text, { askOnly: true }, transport);
  const read = await supplementTools(ask, text, signal);
  assert.ok(read.tools.every(t => ASK_MODE_TOOL_SCHEMAS.some(s => s.name === t.name)));
  assert.ok(read.tools.length <= ask.tools.length + 4);
  assert.equal(await supplementTools({ ...payload, systemPrompt: 'x'.repeat(1_000_000) }, text, signal)
    .then(p => p.tools), payload.tools);
  const prior = requests.length;
  await executeTool('ToolSearch', { query: 'find_highlights' }, skip.ctx);
  assert.equal(requests.length, prior, 'keyword search first');
  probability = c => c.startsWith('find_highlights') ? 0.95 : 0.05;
  const result = await executeTool('ToolSearch', { query: text }, skip.ctx) as { activatedTools: string[] };
  assert.deepEqual(result.activatedTools, ['find_highlights']);
  beforeResponse = () => { throw new Error('offline'); };
  assert.equal(await supplementTools(payload, text, signal), payload);
  const cancel = new AbortController();
  cancel.abort();
  await assert.rejects(suggestTools(text, TOOL_SCHEMAS, cancel.signal), { name: 'AbortError' });
  console.log('Jev browser logic verified: opt-in, scoped routing, highlights, edits, approval, undo and rejected stale results.');
} finally {
  globalThis.fetch = original;
  setHighlightSelector(null);
  applyLiveModels({});
  applyLiveKeyStatus({});
}
