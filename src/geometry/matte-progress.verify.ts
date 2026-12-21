import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { watchMatteProgress } from './matte-progress.ts';

async function main() {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let frames = 0, cancelled = 0;
    let finish!: () => void;
    const conversion = {
      execute: () => new Promise<void>(resolve => { finish = resolve; }),
      async cancel() { ++cancelled; },
    };
    const run = (signal?: AbortSignal) => watchMatteProgress(conversion, () => frames, signal, 100);
    const healthy = run();
    for (let i = 0; i < 8; i++) {
      ++frames;
      mock.timers.tick(100);
    }
    finish();
    await healthy;
    mock.timers.tick(200);
    assert.equal(cancelled, 0);
    const stalled = run();
    mock.timers.tick(100);
    await assert.rejects(stalled, /stalled/);
    assert.equal(cancelled, 1);
    const controller = new AbortController();
    const abort = run(controller.signal);
    controller.abort();
    await assert.rejects(abort, { name: 'AbortError' });
    await assert.rejects(run(controller.signal), { name: 'AbortError' });
    mock.timers.tick(500);
    assert.equal(cancelled, 2);
  } finally {
    mock.timers.reset();
  }
}
void main();
