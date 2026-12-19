import { connectTeamPanel, reviewTimelineTeam, type TeamPlan } from './automatic';
import assert from 'node:assert/strict';
import { runTeam, type Ask, type Clip, type Role, type Review } from './review';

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
