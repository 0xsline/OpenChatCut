import assert from 'node:assert/strict';
import { parseJevInput, scoreWithJev } from '../../server/decision/jev.ts';
import { applyLiveKeyStatus, applyLiveModels } from '../agent/capabilities';
import type { AgentContext } from '../agent/context';
import type { MediaAsset } from '../editor/types';
import { execSearchMedia } from '../agent/tools/media-search';
import { execStockTool } from '../agent/tools/stock-tools';
import { execPublishTool } from '../agent/tools/publish-tools';
import { rankAssets, reviewPublishCopy, reviewTranslations, reviewVariant } from './editor';

const original = globalThis.fetch;
const prefs = { DECISION_SEARCH: '1', DECISION_TRANSLATION: '1', DECISION_PUBLISH: '1' };
let calls = 0;
let reply = [0.1, 0.9];
let onScore = () => {};
let sent = '';
const candidate = (name: string) => ({ importUrl: 'https://private.example/raw', description: name });
const rows = [candidate('雪山'), candidate('落日')];
const run = () => rankAssets('夕阳', rows, row => row.description);
const item = {
  id: 'a', kind: 'video', name: 'private', src: '/private-folder/video.mp4', sourceRevision: 'rev1',
  transcript: [
    { text: '海边的风。', start: 0, end: 400 },
    { text: '打出牛奶泡沫。', start: 700, end: 1630 },
  ],
} as MediaAsset;
let assets = [item];
const ctx = { getDoc: () => ({ assets }) } as unknown as AgentContext;
const find = async (query: string) => await execSearchMedia({ query, modalities: ['spoken'] }, ctx) as {
  hits: { text: string; sourceStartMs: number; sourceEndMs: number }[]; speechSearch?: { evaluated: number };
};

globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('/api/stock-search?')) return Response.json({ configured: true, results: rows });
  if (url === '/api/upload-post/publish') return Response.json({ phase: 'preview', requestId: 'test' });
  assert.equal(url, '/api/decision/jev');
  calls++;
  sent = String(init?.body);
  const input = parseJevInput(JSON.parse(sent));
  onScore();
  const scores = await scoreWithJev(input, new AbortController().signal, {
    readKey: k => k === 'TYPESAFE_API_KEY' ? 'fixture' : prefs[k as keyof typeof prefs] ?? '',
    fetch: async (_addr, options) => {
      const { questions } = JSON.parse(String(options?.body));
      const answers = Object.fromEntries(Object.keys(questions).slice(0, reply.length).map((key, i) =>
        [key, { type: 'noul', noul: reply[i] }]));
      return Response.json({ answers });
    },
  }).catch(() => []);
  return Response.json({ scores });
};

try {
  for (const body of [{ task: 'constructor', candidates: ['x'] }, { task: 'spoken', candidates: ['x'] },
    { task: 'publish', candidates: ['x', 'y'] }, { task: 'catalog', request: 'q', candidates: Array(25).fill('x') }]) {
    assert.throws(() => parseJevInput(body));
  }
  applyLiveModels(prefs);
  applyLiveKeyStatus({});
  assert.equal(await run(), rows);
  assert.equal(await reviewTranslations(['abc'], ['a'], 'es'), undefined);
  assert.equal((await find('制作奶泡')).hits.length, 0);
  applyLiveKeyStatus({ TYPESAFE_API_KEY: { configured: true } });
  applyLiveModels({ JEV_ROUTING: '1' });
  assert.equal(await run(), rows);
  assert.equal(await reviewPublishCopy('Title', ''), undefined);
  assert.equal(calls, 0);

  applyLiveModels(prefs);
  assert.equal((await find('牛奶')).hits.length, 1);
  assert.equal((await find('风打出')).hits.length, 1);
  assert.equal(calls, 0, 'exact matches remain local');
  const found = await find('制作奶泡');
  assert.equal(found.speechSearch?.evaluated, 2);
  assert.deepEqual(found.hits.map(h => [h.sourceStartMs, h.sourceEndMs]), [[700, 1630]]);
  assert.doesNotMatch(sent, /private|rev1/);
  onScore = () => { assets = [{ ...item, transcriptStale: true }]; };
  assert.equal((await find('制作奶泡')).hits.length, 0);
  onScore = () => {};
  assets = [item];
  const stocked = await execStockTool('search_stock_media', { query: '海边日落' }, ctx) as { results: typeof rows };
  assert.deepEqual(stocked.results, [rows[1], rows[0]]);
  assert.doesNotMatch(sent, /https|private/);
  assert.deepEqual(await reviewTranslations(['一', '二'], ['one', 'three'], 'English'), [2]);
  reply = [0.98];
  assert.deepEqual(await reviewVariant(item.transcript!, ['The wind.', 'Never froth milk.'], 'en'),
    [{ sourceStartMs: 0, sourceEndMs: 1630, wordRanges: [[0, 2]] }]);
  assert.doesNotMatch(sent, /private|rev1/);
  assert.equal(await run(), rows, 'partial result must not reorder');
  assert.equal(await reviewTranslations(['一', '二'], ['one', 'two'], 'en'), undefined);
  const args = { title: '书单', description: '待补充', source: '/private/export.mp4' };
  const preview = await execPublishTool('publish_to_social', args) as { copyReview?: string };
  assert.ok(preview.copyReview);
  assert.doesNotMatch(sent, /private|export.mp4/);
  const count = calls;
  await execPublishTool('publish_to_social', { ...args, confirm: true, previewId: 'test' });
  assert.equal(calls, count);
  reply = [0.35, 0.52];
  assert.equal(await run(), rows, 'uncertain answers preserve original order');
  reply = [0.01, 0.99];
  onScore = () => applyLiveModels({ ...prefs, DECISION_PROVIDER: 'off' });
  assert.equal(await run(), rows, 'ignore late scores after disable');
  const aborted = AbortSignal.abort();
  await assert.rejects(rankAssets('日落', rows, r => r.description, aborted), { name: 'AbortError' });
  console.log('Editor decision paths verified: opt-in, bounded input, semantic hit times, stale sources, ranking, review, privacy, confirmation, cancellation.');
} finally {
  globalThis.fetch = original;
  applyLiveKeyStatus({});
  applyLiveModels({});
}
