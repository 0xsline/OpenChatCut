import assert from 'node:assert/strict';
import { createWaitScheduler, WAIT_FAST_CHECKS, WAIT_SLOW_MS, type WaitTimers } from './waitScheduler';

function fakeTimers() {
  const pending = new Map<number, { kind: 'frame' | 'timer'; ms: number; callback: () => void }>();
  let next = 1;
  const timers: WaitTimers = {
    requestFrame: (callback) => { const id = next++; pending.set(id, { kind: 'frame', ms: 0, callback }); return id; },
    cancelFrame: (id) => { pending.delete(id); },
    setTimer: (callback, ms) => { const id = next++; pending.set(id, { kind: 'timer', ms, callback }); return id; },
    clearTimer: (id) => { pending.delete(id as number); },
  };
  const runNext = () => {
    const [id, entry] = [...pending][0]!;
    pending.delete(id);
    entry.callback();
    return entry;
  };
  return { timers, pending, runNext };
}

// A preview waiting on media re-checks every frame at first, then backs off instead of spinning at 60 fps.
{
  const { timers, pending, runNext } = fakeTimers();
  const wait = createWaitScheduler(false, timers);
  const kinds: string[] = [];
  let checks = 0;
  const tick = () => { checks += 1; if (checks < WAIT_FAST_CHECKS + 5) wait.schedule(tick); };
  wait.schedule(tick);
  while (pending.size) {
    const entry = runNext();
    kinds.push(entry.kind === 'timer' ? `timer:${entry.ms}` : 'frame');
  }
  assert.deepEqual(kinds.slice(0, WAIT_FAST_CHECKS), Array(WAIT_FAST_CHECKS).fill('frame'), 'normal loading still checks every frame');
  assert.ok(kinds.slice(WAIT_FAST_CHECKS).every((kind) => kind === `timer:${WAIT_SLOW_MS}`), 'a long wait backs off');
  assert.ok(kinds.length > WAIT_FAST_CHECKS);
}

// An export render keeps checking every frame: it holds the render until the media is ready.
{
  const { timers, pending, runNext } = fakeTimers();
  const wait = createWaitScheduler(true, timers);
  let checks = 0;
  const tick = () => { checks += 1; if (checks < WAIT_FAST_CHECKS * 2) wait.schedule(tick); };
  wait.schedule(tick);
  while (pending.size) assert.equal(runNext().kind, 'frame', 'export never backs off');
}

// Cancel clears whichever re-check is pending, and only one is ever pending.
{
  const { timers, pending } = fakeTimers();
  const wait = createWaitScheduler(false, timers);
  let ran = 0;
  for (let i = 0; i < WAIT_FAST_CHECKS + 3; i += 1) wait.schedule(() => { ran += 1; });
  assert.equal(pending.size, 1, 'scheduling again replaces the pending re-check');
  wait.cancel();
  assert.equal(pending.size, 0);
  assert.equal(ran, 0);
}

console.log('waitScheduler.verify: ok');
