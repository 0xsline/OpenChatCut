import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createStorageRestartGuard, onAcceptedShutdown, relaunchAfterAcceptedQuit } from './storage-restart.ts';

class App extends EventEmitter {
  relaunches = 0;
  quit() { this.emit('before-quit', { defaultPrevented: false }); }
  relaunch() { this.relaunches++; }
}
const app = new App();
const window = Object.assign(new EventEmitter(), { webContents: new EventEmitter() });
const restart = createStorageRestartGuard();
let completed = false;
const pending = restart(() => relaunchAfterAcceptedQuit(app, [window])).then(() => { completed = true; });
await assert.rejects(restart(async () => {}), /STORAGE_RESTART_BUSY/);
// Exceed the former timeout: an unresolved beforeunload must not discard relaunch.
await new Promise(resolve => setTimeout(resolve, 3100));
assert.equal(completed, false);
assert.equal(app.relaunches, 0);
app.emit('will-quit');
await pending;
assert.equal(app.relaunches, 1);
assert.equal(window.listenerCount('close'), 0);

const cancelled = restart(() => relaunchAfterAcceptedQuit(app, [window]));
window.webContents.emit('will-prevent-unload', { defaultPrevented: false });
await assert.rejects(cancelled, /STORAGE_RESTART_CANCELLED/);
app.emit('will-quit');
assert.equal(app.relaunches, 1, 'a cancelled attempt cannot relaunch on a later unrelated quit');

const accepted = restart(() => relaunchAfterAcceptedQuit(app, [window]));
window.webContents.emit('will-prevent-unload', { defaultPrevented: true });
await Promise.resolve();
app.emit('will-quit');
await accepted;
assert.equal(app.relaunches, 2);

const closeCancelled = restart(() => relaunchAfterAcceptedQuit(app, [window]));
window.emit('close', { defaultPrevented: true });
await assert.rejects(closeCancelled, /STORAGE_RESTART_CANCELLED/);
assert.equal(app.listenerCount('will-quit'), 0);

const shutdown = new App();
let inferenceDisposed = false;
let failures = 0;
onAcceptedShutdown(shutdown, () => { throw new Error('close failed'); }, () => { failures++; });
onAcceptedShutdown(shutdown, () => { inferenceDisposed = true; }, () => { failures++; });
const rejectedQuit = relaunchAfterAcceptedQuit(shutdown, [window]);
window.webContents.emit('will-prevent-unload', { defaultPrevented: false });
await assert.rejects(rejectedQuit, /STORAGE_RESTART_CANCELLED/);
assert.equal(inferenceDisposed, false, 'cancelled quits retain inference IPC');
const actualQuit = relaunchAfterAcceptedQuit(shutdown, [window]);
shutdown.emit('will-quit');
await actualQuit;
assert.equal(inferenceDisposed, true);
assert.equal(failures, 1);
assert.equal(shutdown.relaunches, 1, 'cleanup exceptions cannot bypass relaunch');
console.log('storage-restart.verify: delayed quit, cancellation, reentry and cleanup passed');
