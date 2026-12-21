import { sampleTimes, sourceBounds, type Reader } from './evidence';
import { connectTeamPanel, reviewTimelineTeam, type TeamPlan } from './automatic';
import assert from 'node:assert/strict';
import { noSourceAudio, runTeam, type Ask, type Clip, type Role, type Review } from './review';

const clips: Clip[] = [
  { id: 'c1', kind: 'text', start: 0, duration: 4, fields: { text: 'Helo', fontSize: 100 } },
  { id: 'c2', kind: 'audio', start: 1, duration: 8, fields: { gainDb: 0 } },
];
const brief = 'Correct spelling, reduce music and review rhythm';
const roles: Role[] = ['copy', 'sound', 'layout', 'pace'];
const reviews: Review[] = [];
let inflight = 0, peak = 0;
const output = (edits: unknown[]) => JSON.stringify({ summary: 'Checked', edits });
const title = { id: 'c1', field: 'text', value: 'Hello' };
await runTeam({
  clips, roles, brief, signal: new AbortController().signal,
  onChange: r => { if (r.state !== 'running') reviews.push(r); },
  ask: async ({ role, prompt }) => {
    peak = Math.max(++inflight, peak);
    await new Promise(r => setTimeout(r, role === 'copy' ? 20 : 1));
    inflight--;
    if (role === 'sound') {
      assert(!prompt.includes('Helo'));
      return output([{ id: 'c2', field: 'gainDb', value: -12 }]);
    }
    if (role === 'layout') return output([title]); // wrong role
    if (role === 'pace') throw new Error('offline');
    return output([title]);
  },
});
assert.equal(peak, 2);
assert.deepEqual(reviews.filter(r => r.state === 'done').map(r => r.role).sort(), ['copy', 'sound']);
assert.equal(reviews.filter(r => r.state === 'failed').length, 2);
assert.deepEqual(reviews.find(r => r.role === 'copy')?.edits[0], { ...title, before: 'Helo' });

const { approvedEdits, parseReview } = await import('./review');
const selected = new Set(['c1:text']);
assert.deepEqual(approvedEdits(reviews, selected, clips), [{ ...title, before: 'Helo' }]);
for (const edits of [[title, title], [{ ...title, id: 'c3' }], [title, { ...title, field: 'run' }], [{ ...title, value: ' ' }]]) {
  assert.throws(() => parseReview(output(edits), clips, 'copy'));
}
assert.throws(() => parseReview(output([{ id: 'c2', field: 'gainDb', value: 9 }]), clips, 'sound'));
assert.throws(() => approvedEdits(reviews, new Set(['c1:gainDb']), clips));
assert.throws(() => approvedEdits(reviews, selected, [{ ...clips[0], fields: { text: 'changed' } }]));
assert.throws(() => approvedEdits([...reviews, ...reviews], selected, clips));
const stop = new AbortController();
const stopJobs: Review[] = [];
let starts = 0;
const run = runTeam({
  clips, roles, brief, signal: stop.signal,
  onChange: r => stopJobs.push(r),
  ask: async () => { starts++; return new Promise<string>(() => {}); },
});
stop.abort();
await run;
assert.equal(starts, 2);
assert.equal(stopJobs.filter(r => r.state === 'cancelled').length, 4);
const roleStop = new AbortController();
roleStop.abort();
const states: string[] = [];
const keepAlive = setTimeout(() => {}, 500);
await runTeam({
  clips, roles, brief, signal: new AbortController().signal, timeoutMs: 25,
  roleSignals: { sound: roleStop.signal },
  onChange: r => { if (r.state !== 'running') states.push(r.role + '-' + r.state); },
  ask: async ({ role }) => role === 'pace' ? new Promise<string>(() => {}) : output([]),
});
clearTimeout(keepAlive);
assert.deepEqual(states.sort(), ['copy-done', 'layout-done', 'pace-timeout', 'sound-cancelled']);
const timing: Clip[] = [{ ...clips[0], fps: 24, fields: { durationSec: 4 } }];
const trim = (value: number) => parseReview(output([{ id: 'c1', field: 'durationSec', value }]), timing, 'pace');
assert.equal(trim(2.01).edits[0].value, 2);
assert.throws(() => trim(5));
assert.throws(() => trim(0.01));
assert.throws(() => parseReview(output([title]), timing, 'pace'));

{
  const projectId = 'agent-auto-test';
  const rows: Clip[] = [
    { id: 'c1', kind: 'text', start: 0, duration: 3, fields: { text: 'Helo', fontSize: 30 } },
    { id: 'c2', kind: 'audio', start: 1, duration: 3, fields: { gainDb: 0 } },
  ];
  let current = true;
  let edits = 0;
  const plans: TeamPlan[] = [];
  const calls: Role[] = [];
  const args = { brief: 'Check text spelling and readability', roles: ['copy', 'layout'], onlySelected: true, proposal: true };
  const invoke = (extra = {}) => reviewTimelineTeam({ projectId, args: { ...args, ...extra } });
  const panel = {
    capture(selected: boolean) {
      return { clips: selected ? rows.slice(0, 1) : rows, current: () => current, apply: () => { edits++; return true; } };
    },
    model: (): Ask => async ({ role, prompt }) => {
      calls.push(role);
      const { clips } = JSON.parse(prompt);
      assert.equal(clips.length, 1);
      assert.deepEqual(Object.keys(clips[0].fields), [role === 'copy' ? 'text' : 'fontSize']);
      return JSON.stringify({ summary: 'Review only', edits: role === 'copy' ? [{ id: 'c1', field: 'text', value: 'Hello' }] : [] });
    },
    present(value: TeamPlan) { plans.push(value); },
  };
  const disconnect = connectTeamPanel(projectId, panel);
  try {
    assert.equal((await reviewTimelineTeam({ projectId: 'other', args })).ok, false);
    for (const roles of [['copy'], ['copy', 'sound'], ['copy', 'copy'], ['copy', 'bad']]) {
      assert.equal((await invoke({ roles })).ok, false);
    }
    assert.equal(calls.length, 0);
    const advice = await invoke({ proposal: false });
    assert.equal(advice.ok, true);
    assert.equal(plans.length, 0);
    const review = await invoke({ roles: ['copy', 'layout', 'sound'] });
    assert.equal(review.ok, true);
    assert.deepEqual(calls, ['copy', 'layout', 'copy', 'layout']);
    assert.equal(plans.length, 1);
    assert.equal(plans[0]!.reviews[0]!.edits[0]!.value, 'Hello');
    assert.equal(edits, 0);
    const inFlight = invoke();
    current = false;
    assert.equal((await inFlight).ok, false);
    assert.equal((await invoke()).ok, false);
    assert.equal(plans.length, 1);
  } finally { disconnect(); }
  current = true;
  for (const length of [0, 81]) {
    const outOfRange = { ...panel, capture: () => ({ ...panel.capture(false), clips: Array<Clip>(length).fill(rows[0]!) }) };
    const release = connectTeamPanel(projectId, outOfRange);
    const before: number = calls.length;
    assert.equal((await invoke()).ok, false);
    assert.equal(calls.length, before);
    release();
  }
  const waiting = { ...panel, model: (): Ask => () => new Promise<string>(() => {}) };
  const close = connectTeamPanel(projectId, waiting);
  const controller = new AbortController();
  const running = reviewTimelineTeam({ projectId, args, signal: controller.signal });
  assert.equal((await invoke()).ok, false);
  controller.abort();
  assert.equal((await running).ok, false);
  const late = invoke();
  close();
  assert.equal((await late).ok, false);
  assert.equal(plans.length, 1);
  assert.equal(edits, 0);
}

{
  const projectId = 'review-source-test';
  const rows: Clip[] = [
    { id: 'c1', kind: 'video', start: 0, duration: 10, fields: { gainDb: -3, scale: 2 } },
    { id: 'c2', kind: 'video', start: 10, duration: 4, fields: {} },
    { id: 'c3', kind: 'audio', start: 3, duration: 3, sourceAudio: false, fields: {} },
  ];
  const args = { brief: 'Check sound and picture', roles: ['vision', 'listen'], onlySelected: true, proposal: false, fromSeconds: 2, toSeconds: 10 };
  const calls: string[] = [];
  const reads: string[] = [];
  let empty = false;
  let stale = false;
  let malicious = false;
  const panel = {
    capture: (selected: boolean) => ({
      clips: selected ? rows : [],
      current: () => !stale,
      apply: () => { throw new Error('read-only'); },
      readMedia: (async (role, ids, signal, range) => {
        reads.push(role);
        assert.deepEqual(ids, ['c1']);
        assert.deepEqual(range, { from: 2, to: 10 });
        signal.throwIfAborted();
        return { samples: empty ? [] : [{ id: 'c1', at: 2, data: role + '-private-bytes' }], missing: [] };
      }) satisfies Reader,
    }),
    model: (): Ask => async ({ role, prompt, media }) => {
      calls.push(role);
      assert.deepEqual(JSON.parse(prompt).clips[0].fields, {});
      assert.equal(JSON.parse(prompt).samples[0].at, 2);
      assert(!prompt.includes('private-bytes'));
      assert.equal(media?.samples[0]?.data, role + '-private-bytes');
      return JSON.stringify({ summary: 'Reviewed', edits: malicious ? [{ id: 'c1', field: 'scale', value: 3 }] : [] });
    },
    present: () => { throw new Error('no checklist'); },
  };
  const closeMedia = connectTeamPanel(projectId, panel);
  const invoke = (extra = {}) => reviewTimelineTeam({ projectId, args: { ...args, ...extra } });
  try {
    assert.equal((await invoke({ fromSeconds: 10 })).ok, false);
    assert.equal((await invoke({ fromSeconds: -1 })).ok, false);
    assert.equal((await invoke({ fromSeconds: 20, toSeconds: 24 })).ok, false);
    assert.equal(reads.length, 0);
    const report = await invoke();
    assert.equal(report.ok, true);
    assert.deepEqual(calls.sort(), ['listen', 'vision']);
    assert.deepEqual(reads.sort(), calls);
    assert(!JSON.stringify(report).includes('private-bytes'));
    assert.equal(("findings" in report ? report.findings : undefined)?.filter(entry => entry.state === 'done').length, 2);
    assert.equal(("findings" in report ? report.findings : undefined)?.[0].coverage?.samples[0]?.at, 2);
    malicious = true;
    assert.equal((await invoke()).ok, false);
    empty = true;
    calls.length = 0;
    assert.equal((await invoke()).ok, false);
    assert.equal(calls.length, 0);
    empty = false;
    malicious = false;
    const flight = invoke();
    stale = true;
    assert.equal((await flight).ok, false);
  } finally { closeMedia(); }

  const placed = { start: 3, duration: 4 };
  const mapTime = (seconds: number) => 20 + seconds * 2;
  assert.deepEqual(sourceBounds(placed, { from: 4, to: 12 }, mapTime), { start: 22, end: 28 });
  assert.equal(sourceBounds(placed, { from: 1, to: 3 }, mapTime), undefined);
  assert.equal(sourceBounds(placed, { from: 7, to: 8 }, mapTime), undefined);
  const times = sampleTimes(2, 9, 9);
  assert.equal(times.length, 9);
  assert.equal(times[0], 2);
  assert(times[8]! < 9 && times[8]! > 9 - 1 / 60);
  assert.deepEqual(sampleTimes(0, 0, 9), []);
}

{
  const { frameSlots } = await import('./frame-grid');
  const pixels = [
    { id: 'c1', at: 4, data: 'shared' },
    { id: 'c2', at: 4, data: 'shared' },
    { id: 'c2', at: 4, data: 'changed' },
    { id: 'c2', at: 4.001, data: 'shared' },
  ];
  assert.deepEqual(frameSlots(pixels).slots, [1, 1, 2, 3]);

  const projectId = 'team-cache-scope';
  let revision = 0;
  let reads = 0;
  let calls = 0;
  let state = 'normal';
  let modelId = 'first';
  const delivered: string[] = [];
  const panel = {
    capture() {
      const version = revision;
      const clips: Clip[] = [{ id: 'c1', kind: 'video', start: 0, duration: 10, fields: {} }];
      const readMedia: Reader = async role => {
        reads++;
        return {
          samples: [{ id: 'c1', at: 1, data: role === 'vision' ? 'picture-private' : 'audio-private' }],
          missing: [],
        };
      };
      return { clips, readMedia, current: () => revision === version, apply: () => false };
    },
    model() {
      const ask: Ask = async ({ sound, role, prompt }) => {
        calls++;
        assert(!prompt.includes('private'));
        delivered.push(sound ? 'both' : role);
        if (state === 'network') throw new Error('network');
        if (state === 'unsupported' && sound) throw new Error(noSourceAudio);
        if (state === 'late') revision++;
        if (state === 'malicious') return JSON.stringify({ vision: 'ok', listen: 'ok', edits: [{ field: 'gainDb' }] });
        return JSON.stringify(sound ? { vision: 'scene', listen: 'voice' } : { summary: role, edits: [] });
      };
      ask.profile = { key: modelId, joint: true };
      return ask;
    },
    present() {
      throw new Error('analysis never presents edits');
    },
  };
  const close = connectTeamPanel(projectId, panel);
  const args = {
    brief: 'Check what is shown and said',
    roles: ['listen', 'vision'],
    onlySelected: false,
    proposal: false,
  };
  const run = (extra = {}) => reviewTimelineTeam({ projectId, args: { ...args, ...extra } });
  try {
    const first = await run();
    assert(first.ok && 'execution' in first && first.execution === 'combined');
    assert(!JSON.stringify(first).includes('private'));
    assert.deepEqual([calls, reads], [1, 2]);
    const hit = await run({ roles: ['vision', 'listen'] });
    assert('execution' in hit && hit.execution === 'reused');
    assert.deepEqual([calls, reads], [1, 2]);
    assert((await run({ brief: 'A distinct question' })).ok);
    assert.deepEqual([calls, reads], [2, 2]);
    assert((await run({ parallel: true })).ok);
    assert.deepEqual(delivered.slice(-2).sort(), ['listen', 'vision']);
    assert.deepEqual([calls, reads], [4, 2]);
    assert(!(await run({ parallel: 42 })).ok);
    assert((await run({ fromSeconds: 1 })).ok);
    assert.deepEqual([calls, reads], [5, 4]);
    assert((await run({ fromSeconds: 1, onlySelected: true })).ok);
    assert.deepEqual([calls, reads], [6, 6]);
    modelId = 'other';
    assert((await run({ fromSeconds: 1, onlySelected: true })).ok);
    assert.deepEqual([calls, reads], [7, 8]);
    revision++;
    assert((await run({ fromSeconds: 1, onlySelected: true })).ok);
    assert.deepEqual([calls, reads], [8, 10]);
    state = 'network';
    assert(!(await run()).ok);
    assert.equal(calls, 9);
    state = 'unsupported';
    const fallback = await run();
    assert('findings' in fallback && fallback.findings?.some(f => f.role === 'listen' && f.state === 'failed'));
    assert.deepEqual(delivered.slice(-2), ['both', 'vision']);
    state = 'malicious';
    assert(!(await run()).ok);
    state = 'late';
    assert(!(await run()).ok);
    state = 'normal';
    assert((await run()).ok);
    assert.equal(calls, 14);
  } finally {
    close();
  }
}
