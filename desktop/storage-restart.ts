import type { EventEmitter } from 'node:events';

interface QuitEvent { defaultPrevented: boolean }
interface QuitApp extends EventEmitter { quit(): void; relaunch(): void }
interface QuitWindow extends EventEmitter { webContents: EventEmitter }

/** before-quit can be cancelled. Cleanup must neither disable a live app nor
 * prevent later will-quit listeners (including relaunch) from running. */
export function onAcceptedShutdown(app: EventEmitter, cleanup: () => void, report: (error: unknown) => void): void {
  app.once('will-quit', () => {
    try { cleanup(); } catch (error) { report(error); }
  });
}

/** Wait for Electron's decision, not a timeout: beforeunload may take any length of time. */
export function relaunchAfterAcceptedQuit(app: QuitApp, windows: QuitWindow[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const removers: (() => void)[] = [];
    let settled = false;
    const cleanup = () => { settled = true; for (const remove of removers) remove(); };
    const fail = () => {
      if (settled) return;
      cleanup(); reject(new Error('STORAGE_RESTART_CANCELLED'));
    };
    const listen = (target: EventEmitter, name: string, fn: (...args: any[]) => void) => {
      target.on(name, fn); removers.push(() => target.removeListener(name, fn));
    };
    const prevented = (event: QuitEvent) => {
      queueMicrotask(() => { if (event.defaultPrevented) fail(); });
    };
    listen(app, 'before-quit', prevented);
    for (const window of windows) {
      listen(window, 'close', prevented);
      // Unlike close, preventing this Electron event explicitly permits unload.
      listen(window.webContents, 'will-prevent-unload', (event: QuitEvent) => {
        queueMicrotask(() => { if (!event.defaultPrevented) fail(); });
      });
    }
    listen(app, 'will-quit', () => {
      if (settled) return;
      cleanup();
      try { app.relaunch(); resolve(); } catch (error) { reject(error); }
    });
    try { app.quit(); } catch (error) { cleanup(); reject(error); }
  });
}

/** A second renderer must not resume work owned by the first restart request. */
export function createStorageRestartGuard() {
  let restarting = false;
  return async (restart: () => Promise<void>): Promise<void> => {
    if (restarting) throw new Error('STORAGE_RESTART_BUSY');
    restarting = true;
    try { await restart(); } finally { restarting = false; }
  };
}
