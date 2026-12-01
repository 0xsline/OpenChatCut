import { flushAllChatWritesChecked } from './chat-persist';
import { flushProjectSaves } from './projectStore';

// The editor registers its debounce-aware save barrier while mounted.
const saveBarriers = new Set<() => Promise<boolean>>();
export function registerStorageSaveBarrier(save: () => Promise<boolean>): () => void {
  saveBarriers.add(save);
  return () => { saveBarriers.delete(save); };
}
export async function flushBeforeStorageRelocation(): Promise<void> {
  for (const save of saveBarriers) if (!await save()) throw new Error('STORAGE_SAVE_FAILED');
  // Settings are also reachable from Home, where no editor barrier is mounted.
  if (!(await flushProjectSaves('all')).ok) throw new Error('STORAGE_SAVE_FAILED');
  await flushAllChatWritesChecked();
}
