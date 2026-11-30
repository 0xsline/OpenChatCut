import type { App, BrowserWindow } from 'electron';
import type { DirectoryWatchController } from './directory-watch-controller.ts';
import { createStorageRestartGuard, relaunchAfterAcceptedQuit } from './storage-restart.ts';
import { readPendingRelocation } from '../server/storage-relocation.ts';
import { pauseMediaProcessesForRestart } from '../server/media-process.ts';
import { pausePublishing } from '../server/plugins/upload-post.ts';
import { flushServerRunPersistence } from '../server/agent-runs/store.ts';

const guard = createStorageRestartGuard();
export function restartStorage(
  app: App, windows: BrowserWindow[], directoryWatch?: DirectoryWatchController,
): Promise<void> {
  return guard(async () => {
    if ((await readPendingRelocation())?.state !== 'queued') throw new Error('STORAGE_RESTART_NOT_QUEUED');
    const resume = pauseMediaProcessesForRestart();
    try {
      await pausePublishing(async () => {
        await flushServerRunPersistence();
        await directoryWatch?.stopAll();
        await relaunchAfterAcceptedQuit(app, windows);
      });
    } catch (error) {
      resume();
      await directoryWatch?.resetAfterCancelledRestart();
      throw error;
    }
  });
}
