import assert from 'node:assert/strict';
import { createSlotLimiter } from './backgroundSlot.ts';

const withSlot = createSlotLimiter(2);
let running = 0;
let peak = 0;
const task = (ms: number) => async () => {
  running += 1;
  peak = Math.max(peak, running);
  await new Promise((resolve) => setTimeout(resolve, ms));
  running -= 1;
  return ms;
};

// Five tasks, never more than two at once, all finish in order of release.
const results = await Promise.all([5, 5, 5, 5, 5].map((ms) => withSlot(undefined, task(ms))));
assert.deepEqual(results, [5, 5, 5, 5, 5]);
assert.equal(peak, 2);

// A queued task that is aborted drops out and does not take a slot.
const busy = [withSlot(undefined, task(20)), withSlot(undefined, task(20))];
const controller = new AbortController();
let ran = false;
const dropped = withSlot(controller.signal, async () => { ran = true; });
controller.abort();
await assert.rejects(dropped);
await Promise.all(busy);
assert.equal(ran, false);

// A failing task still frees its slot.
await assert.rejects(withSlot(undefined, async () => { throw new Error('boom'); }), /boom/);
peak = 0;
await Promise.all([withSlot(undefined, task(1)), withSlot(undefined, task(1))]);
assert.equal(peak, 2);

console.log('backgroundSlot ok');
