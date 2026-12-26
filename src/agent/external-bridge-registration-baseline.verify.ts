import assert from 'node:assert/strict';
import { createProject, loadProjectForEditing, resetProjectStoreMemory } from '../persist/projectStore';
import { browserProjectOwnership, advanceBrowserProjectOwnership, waitForBrowserProjectOwnership } from '../persist/projectStoreTransport';
import { revisionOf } from '../../shared/project-revision';
import { runBridgeAttempt } from './useExternalAgentBridge';
import type { ExternalBridgeRuntime } from './external-bridge-runtime';
import type { ProjectDoc } from '../editor/types';

const stored: ProjectDoc = { version: 3, assets: [], mediaFolders: [], activeTimelineId: 'tl', timelines: [
  { id: 'tl', name: 'Stored', order: 0, fps: 30, width: 1920, height: 1080, items: [], selectedId: null },
] };
resetProjectStoreMemory();
const project = await createProject('registration race', stored);
const loaded = await loadProjectForEditing(project.id);
assert.equal(loaded.status, 'ok');
if (loaded.status !== 'ok') throw new Error('fixture did not load');
let savedRevision = revisionOf(loaded.doc);
let draftRevision = savedRevision + '-unsaved-local-edit';
const originalFetch = globalThis.fetch;
const attempted: string[] = [];
let controller: AbortController;
let advanceAfterRegistration = false;
const runtime = { binding: () => ({ projectId: project.id, editorInstanceId: 'browser-editor', baseRevision: draftRevision }) } as unknown as ExternalBridgeRuntime;
try {
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/register')) {
      const body = JSON.parse(String(init?.body));
      attempted.push(body.baseRevision);
      if (body.baseRevision !== savedRevision) return Response.json({ reloadRequired: true }, { status: 409 });
      return Response.json({ ok: true, ownershipEpoch: 1, registrationCapability: 'a'.repeat(43) });
    }
    if (String(url).endsWith('/unregister')) return Response.json({ ok: true });
    throw new DOMException('test poll cancelled', 'AbortError');
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    controller = new AbortController();
    const waitingSave = waitForBrowserProjectOwnership(project.id, 100);
    const errors: string[] = [];
    await runBridgeAttempt(project.id, 'browser-editor', runtime, controller.signal, (message) => {
      if (message) errors.push(message);
      else {
        const ownership = browserProjectOwnership(project.id)!;
        assert.ok(ownership);
        if (!advanceAfterRegistration) {
          advanceAfterRegistration = true;
          savedRevision = savedRevision + '-confirmed-save';
          advanceBrowserProjectOwnership(ownership, savedRevision);
        }
        controller.abort();
      }
    });
    assert.ok(await waitingSave, 'pending project saves receive ownership despite unsaved live edits');
    assert.deepEqual(errors, []);
    assert.equal(browserProjectOwnership(project.id), undefined, 'disconnection releases only the active ownership');
    draftRevision += '-another-unsaved-edit';
  }
  assert.equal(attempted.length, 2);
  assert.notEqual(attempted[0], attempted[1], 'reconnect uses the latest confirmed save, not the live unsaved revision');
} finally {
  globalThis.fetch = originalFetch;
  resetProjectStoreMemory();
}
console.log('editor registration baseline: unsaved edit admission, waiting saves and reconnect after confirmed save passed');
