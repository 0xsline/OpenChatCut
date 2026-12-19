import assert from 'node:assert/strict';
import { runTeam, type Clip, type Role, type Review } from './review';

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
