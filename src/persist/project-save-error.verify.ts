import assert from 'node:assert/strict';
import { configureSharedKvBackend } from './sharedKv';
import type { SharedKvBackend } from './sharedKv';
import { saveProject, resetProjectStoreMemory } from './projectStore';
import type { ProjectDoc } from '../editor/types';

resetProjectStoreMemory();
const failure = Object.assign(new Error('工程编辑权尚未注册，工程未保存'), { code: 'ownership-unavailable' });
const backend: SharedKvBackend = {
  get: async () => undefined,
  set: async () => { throw failure; },
  delete: async () => undefined,
  keys: async () => [],
  writeAgentRuntime: async () => ({ accepted: false, found: false }),
  updateAgentRunLease: async () => ({ accepted: false, found: false }),
};
configureSharedKvBackend(backend);
try {
  const result = await saveProject('save-error-diagnostic', {
    version: 3, assets: [], mediaFolders: [], timelines: [], activeTimelineId: '',
  } satisfies ProjectDoc);
  assert.equal(result.saved, false);
  assert.equal(result.error, failure, 'the real storage error reaches the Agent, with its message and code intact');
} finally {
  resetProjectStoreMemory();
}
console.log('project save error propagation verification passed');
