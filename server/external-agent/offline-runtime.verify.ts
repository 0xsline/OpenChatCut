import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isolateVerifyHome } from '../../shared/verify-home.ts';

const root = await mkdtemp(join(tmpdir(), 'occ-offline-runtime-'));
const restoreHome = isolateVerifyHome(root);

// The offline run ledger's project store captures the profile home at module
// evaluation; delay these known modules so this verification can never touch
// the user's real project data.
const { isExternalServerDirectCall } = await import('../../src/agent/external-tool-policy.ts');
const { ExternalEditorCallError } = await import('./broker.ts');
const { OfflineExternalEditRuntime } = await import('./offline-runtime.ts');
const { offlineExternalToolSchemas } = await import('./offline-tools.ts');
const { executeOfflineTool } = await import('./offline-executor.ts');
const {
  editorUrl,
  editSessionId,
  MemoryPersistence,
  projectDoc,
  projectId,
} = await import('./offline-runtime.verify-fixtures.ts');
const { verifyOfflineCommitAndProjectionScenarios } =
  await import('./offline-runtime-safety.verify-scenarios.ts');


const toolNames = new Set(offlineExternalToolSchemas().map((schema) => schema.name));

for (const allowed of ['begin_edit_session', 'read_timeline', 'read_project', 'read_transcript', 'read_captions', 'read_agent_artifact', 'set_aspect_ratio', 'edit_captions', 'update_watermark', 'import_timeline', 'edit_item', 'manage_effects', 'list_templates', 'search_templates', 'list_audio', 'browse_library', 'add_motion_graphic', 'add_audio', 'import_asset', 'import_assets', 'import_folder', 'browse_local_media', 'export_jianying_draft', 'export_video']) {
  assert.equal(toolNames.has(allowed), true, `${allowed} is server-direct`);
}
// edit_item / manage_effects / the catalog tools moved into the server-direct set
// once their GL catalogs became loadable outside Vite (the generated *.frag.ts
// twins) and the offline editor context started carrying the bundled template and
// audio catalogs. The tools below remain browser-bound.
for (const excluded of [
  'list_edit_sessions',
  'recover_edit_session',
  'view_timeline_frames',
  'view_asset_frames',
  'place_graphics_in_safe_zone',
  'auto_reframe',
  'create_motion_graphic_from_code',
  'submit_image',
  'import_media',
  'download_media',
  'manage_versions',
  'submit_render_job',
]) {
  assert.equal(toolNames.has(excluded), false, `${excluded} requires the browser editor`);
}
for (const action of ['template', 'style', 'layout', 'display_text', 'source_set', 'language_mode']) {
  assert.equal(isExternalServerDirectCall('edit_captions', { action }), true, `${action} stays server-direct`);
}

const persistence = new MemoryPersistence(projectDoc());
const runtime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence,
  isBrowserConnected: () => false,
});
assert.equal(runtime.binding().mode, 'offline');
await assert.rejects(
  () => runtime.execute('begin_edit_session', { approvalMode: 'manual' }),
  (error) => error instanceof ExternalEditorCallError
    && error.outcome === 'rejected'
    && error.message.includes(editorUrl),
);
await assert.rejects(
  () => runtime.execute('begin_edit_session', { approvalMode: 'automatic' }),
  (error) => error instanceof ExternalEditorCallError
    && error.outcome === 'rejected'
    && error.message.includes('approvalMode'),
  'offline lifecycle arguments are validated against the active external schema',
);
assert.equal(persistence.commitCount, 0);


const begun = await runtime.execute('begin_edit_session', { approvalMode: 'auto', clientName: 'External editor' });
const sessionId = editSessionId(begun);
await assert.rejects(
  () => runtime.execute('begin_edit_session', { approvalMode: 'auto' }),
  /Resolve or discard active edit session/,
  'offline active conflict rejects when reuseExisting is not set',
);
const adoptedOffline = await runtime.execute('begin_edit_session', { approvalMode: 'auto', reuseExisting: true });
assert.equal(editSessionId(adoptedOffline), sessionId, 'offline begin_edit_session with reuseExisting: true adopts active session');
for (const action of ['preset_apply', 'preset_delete', 'preset_list', 'preset_rename', 'preset_save']) {
  await assert.rejects(
    () => runtime.execute('edit_captions', { editSessionId: sessionId, action }),
    (error) => error instanceof ExternalEditorCallError
      && error.outcome === 'rejected'
      && error.message.includes('browser-backed'),
  );
}
const untouchedSession = await runtime.execute('get_edit_session', { editSessionId: sessionId });
assert(untouchedSession && typeof untouchedSession === 'object' && 'operationCount' in untouchedSession);
assert.equal(untouchedSession.operationCount, 0);
assert.deepEqual(persistence.current, projectDoc());
assert.equal(persistence.commitCount, 0);
await assert.rejects(
  () => runtime.execute('set_aspect_ratio', {
    editSessionId: sessionId,
    ratio: 'cinemascope',
  }),
  (error) => error instanceof ExternalEditorCallError
    && error.outcome === 'rejected'
    && error.message.includes('set_aspect_ratio'),
  'invalid offline tool arguments fail before draft execution',
);
await assert.rejects(
  () => runtime.execute('hidden_internal_tool', { editSessionId: sessionId }),
  (error) => error instanceof ExternalEditorCallError
    && error.outcome === 'rejected'
    && error.message.includes('not active'),
  'tools outside the registered offline catalog fail closed',
);
assert.equal(persistence.checkpoint, null);
assert.equal(persistence.commitCount, 0);
const read = await runtime.execute('read_timeline', { editSessionId: sessionId });
assert(read && typeof read === 'object');
await assert.rejects(
  () => runtime.execute('submit_render_job', { editSessionId: sessionId }),
  (error) => error instanceof ExternalEditorCallError && error.outcome === 'rejected',
);
await runtime.execute('set_aspect_ratio', { editSessionId: sessionId, ratio: '9:16', fit: 'contain' });
assert(persistence.checkpoint, 'each successful offline mutation persists a draft checkpoint');
const applied = await runtime.execute('review_edit_session', { editSessionId: sessionId, summary: 'Vertical cut' });
assert(applied && typeof applied === 'object' && 'status' in applied);
assert.equal(applied.status, 'applied');
assert.equal(persistence.current.timelines[0].width, 1080);
assert.equal(persistence.current.timelines[0].height, 1920);
assert.equal(persistence.versions.length, 1);
assert.deepEqual(persistence.versions[0], projectDoc());
assert.equal(persistence.checkpoint, null, 'applied sessions remove their draft checkpoint');

const importDoc = projectDoc();
importDoc.assets.push({
  id: 'clip-asset',
  name: 'clip.mp4',
  kind: 'video',
  src: '/media/uploads/clip.mp4',
  durationInFrames: 900,
});
const importStore = new MemoryPersistence(importDoc);
const importRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: importStore,
  isBrowserConnected: () => false,
});
const importSessionId = editSessionId(
  await importRuntime.execute('begin_edit_session', { approvalMode: 'auto' }),
);
const imported = await importRuntime.execute('import_timeline', {
  editSessionId: importSessionId,
  format: 'edl',
  content: [
    'TITLE: MCP Import',
    'FCM: NON-DROP FRAME',
    '001 CLIP V C 00:00:01:00 00:00:03:00 00:00:10:00 00:00:12:00',
    '* FROM CLIP NAME: clip.mp4',
  ].join('\n'),
});
assert(imported && typeof imported === 'object' && 'timelineId' in imported);
await importRuntime.execute('review_edit_session', { editSessionId: importSessionId });
assert.equal(importStore.current.timelines.length, 2, 'offline MCP commits the imported editable timeline');
assert.equal(importStore.current.timelines[1]!.items[0]!.sourceAssetId, 'clip-asset');

const resumeStore = new MemoryPersistence(projectDoc());
const interruptedRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: resumeStore,
  isBrowserConnected: () => false,
});
const interruptedId = editSessionId(
  await interruptedRuntime.execute('begin_edit_session', { approvalMode: 'auto' }),
);
await interruptedRuntime.execute('set_aspect_ratio', {
  editSessionId: interruptedId,
  ratio: '9:16',
});
interruptedRuntime.dispose();
assert.deepEqual(resumeStore.current, projectDoc(), 'checkpointing does not publish an unreviewed draft');
const resumedRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: resumeStore,
  isBrowserConnected: () => false,
});
const resumed = await resumedRuntime.execute('begin_edit_session', {
  approvalMode: 'auto',
  clientName: 'replacement transport',
});
assert.equal(editSessionId(resumed), interruptedId);
assert(resumed && typeof resumed === 'object' && 'resumed' in resumed);
assert.equal(resumed.resumed, true);
await resumedRuntime.execute('review_edit_session', { editSessionId: interruptedId });
assert.equal(resumeStore.current.timelines[0].width, 1080);
assert.equal(resumeStore.current.timelines[0].height, 1920);
assert.equal(resumeStore.checkpoint, null);

const concurrentStore = new MemoryPersistence(projectDoc());
const concurrentRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: concurrentStore,
  isBrowserConnected: () => false,
});
const concurrentId = editSessionId(
  await concurrentRuntime.execute('begin_edit_session', { approvalMode: 'auto' }),
);
const concurrentAspect = concurrentRuntime.execute('set_aspect_ratio', {
  editSessionId: concurrentId,
  ratio: '1:1',
  fit: 'contain',
});
const concurrentWatermark = concurrentRuntime.execute('update_watermark', {
  editSessionId: concurrentId,
  enabled: true,
  text: 'queued second',
  position: 'br',
});
await Promise.all([concurrentAspect, concurrentWatermark]);
const concurrentDraft = await concurrentRuntime.execute('get_edit_session', {
  editSessionId: concurrentId,
});
assert(concurrentDraft && typeof concurrentDraft === 'object' && 'operationCount' in concurrentDraft);
assert.equal(concurrentDraft.operationCount, 2, 'both queued mutations are captured');
await concurrentRuntime.execute('review_edit_session', { editSessionId: concurrentId });
assert.equal(concurrentStore.current.timelines[0].width, 1080);
assert.equal(concurrentStore.current.timelines[0].height, 1080);
assert.equal(concurrentStore.current.timelines[0].watermark?.text, 'queued second');
assert.equal(concurrentStore.current.timelines[0].watermark?.position, 'br');

const staleStore = new MemoryPersistence(projectDoc());
const staleRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: staleStore,
  isBrowserConnected: () => false,
});
const staleId = editSessionId(await staleRuntime.execute('begin_edit_session', { approvalMode: 'auto' }));
await staleRuntime.execute('set_aspect_ratio', { editSessionId: staleId, ratio: '9:16' });
staleStore.current = projectDoc(1280, 720);
await assert.rejects(
  () => staleRuntime.execute('review_edit_session', { editSessionId: staleId }),
  (error) => error instanceof ExternalEditorCallError && error.outcome === 'stale',
);
assert.equal(staleStore.commitCount, 0);
assert.equal(staleStore.current.timelines[0].width, 1280);

// A pure view-state change (a human clicking a clip / switching timeline tab)
// and a non-overlapping human edit must not kill the offline session: the
// draft rebases onto the stored project and both edits survive the commit.
const coeditStore = new MemoryPersistence(projectDoc());
const coeditRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: coeditStore,
  isBrowserConnected: () => false,
});
const coeditId = editSessionId(await coeditRuntime.execute('begin_edit_session', { approvalMode: 'auto' }));
await coeditRuntime.execute('set_aspect_ratio', { editSessionId: coeditId, ratio: '9:16' });
{
  const live = structuredClone(coeditStore.current);
  live.timelines[0]!.name = 'Manual rename';
  live.timelines[0]!.selectedId = 'clip-clicked-by-human';
  coeditStore.current = live;
}
const coeditInfo = await coeditRuntime.execute('get_edit_session', { editSessionId: coeditId });
assert(coeditInfo && typeof coeditInfo === 'object' && 'status' in coeditInfo);
assert.equal(coeditInfo.status, 'drafting', 'a view-only stored change keeps the session alive');
await coeditRuntime.execute('set_aspect_ratio', { editSessionId: coeditId, ratio: '1:1', fit: 'contain' });
await coeditRuntime.execute('set_aspect_ratio', { editSessionId: coeditId, ratio: '9:16', fit: 'contain' });
await coeditRuntime.execute('review_edit_session', { editSessionId: coeditId });
assert.equal(coeditStore.current.timelines[0]!.width, 1080);
assert.equal(coeditStore.current.timelines[0]!.height, 1920);
assert.equal(coeditStore.current.timelines[0]!.name, 'Manual rename', 'human edit is kept');
assert.equal(coeditStore.current.timelines[0]!.selectedId, 'clip-clicked-by-human', 'human selection is kept');

class CommitRacePersistence extends MemoryPersistence {
  override async commitProject(input: Parameters<MemoryPersistence['commitProject']>[0]) {
    const live = structuredClone(this.current);
    live.timelines[0]!.name = 'Changed at commit time';
    live.timelines[0]!.selectedId = 'selected-at-commit';
    this.current = live;
    return super.commitProject(input);
  }
}
const commitRaceStore = new CommitRacePersistence(projectDoc());
const commitRaceRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: commitRaceStore,
  isBrowserConnected: () => false,
});
const commitRaceId = editSessionId(
  await commitRaceRuntime.execute('begin_edit_session', { approvalMode: 'auto' }),
);
await commitRaceRuntime.execute('set_aspect_ratio', { editSessionId: commitRaceId, ratio: '9:16' });
const commitRaceApplied = await commitRaceRuntime.execute('review_edit_session', {
  editSessionId: commitRaceId,
});
assert(commitRaceApplied && typeof commitRaceApplied === 'object' && 'status' in commitRaceApplied);
assert.equal(commitRaceApplied.status, 'applied', 'commit reconciles a concurrent safe change under the lock');
assert.equal(commitRaceStore.current.timelines[0]!.width, 1080);
assert.equal(commitRaceStore.current.timelines[0]!.height, 1920);
assert.equal(commitRaceStore.current.timelines[0]!.name, 'Changed at commit time');
assert.equal(commitRaceStore.current.timelines[0]!.selectedId, 'selected-at-commit');

class ConflictingCommitPersistence extends MemoryPersistence {
  override async commitProject(input: Parameters<MemoryPersistence['commitProject']>[0]) {
    const live = structuredClone(this.current);
    live.timelines[0]!.width = 1280;
    live.timelines[0]!.height = 720;
    this.current = live;
    return super.commitProject(input);
  }
}
const commitConflictStore = new ConflictingCommitPersistence(projectDoc());
const commitConflictRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: commitConflictStore,
  isBrowserConnected: () => false,
});
const commitConflictId = editSessionId(
  await commitConflictRuntime.execute('begin_edit_session', { approvalMode: 'auto' }),
);
await commitConflictRuntime.execute('set_aspect_ratio', { editSessionId: commitConflictId, ratio: '9:16' });
await assert.rejects(
  () => commitConflictRuntime.execute('review_edit_session', { editSessionId: commitConflictId }),
  (error) => error instanceof ExternalEditorCallError && error.outcome === 'stale',
  'a conflicting edit landing during commit is refused rather than overwritten',
);
assert.equal(commitConflictStore.commitCount, 0);
assert.equal(commitConflictStore.current.timelines[0]!.width, 1280);
assert.equal(commitConflictStore.current.timelines[0]!.height, 720);

let browserConnected = false;
const takeoverStore = new MemoryPersistence(projectDoc());
const takeoverRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: takeoverStore,
  isBrowserConnected: () => browserConnected,
});
const takeoverId = editSessionId(await takeoverRuntime.execute('begin_edit_session', { approvalMode: 'auto' }));
await takeoverRuntime.execute('set_aspect_ratio', { editSessionId: takeoverId, ratio: '9:16' });
browserConnected = true;
await assert.rejects(
  () => takeoverRuntime.execute('review_edit_session', { editSessionId: takeoverId }),
  (error) => error instanceof ExternalEditorCallError && error.outcome === 'stale',
);
assert.equal(takeoverStore.commitCount, 0);
assert.deepEqual(takeoverStore.current, projectDoc());

let candidateBrowserConnected = false;
let signalCandidateStarted!: () => void;
let releaseCandidate!: () => void;
const candidateStarted = new Promise<void>((resolve) => { signalCandidateStarted = resolve; });
const candidateGate = new Promise<void>((resolve) => { releaseCandidate = resolve; });
const candidateStore = new MemoryPersistence(projectDoc());
const candidateRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: candidateStore,
  isBrowserConnected: () => candidateBrowserConnected,
  executeTool: async (name, args, context) => {
    signalCandidateStarted();
    await candidateGate;
    return executeOfflineTool(name, args, context);
  },
});
const candidateId = editSessionId(
  await candidateRuntime.execute('begin_edit_session', { approvalMode: 'auto' }),
);
const staleCandidate = candidateRuntime.execute('set_aspect_ratio', {
  editSessionId: candidateId,
  ratio: '9:16',
});
await candidateStarted;
candidateBrowserConnected = true;
releaseCandidate();
await assert.rejects(
  staleCandidate,
  (error) => error instanceof ExternalEditorCallError && error.outcome === 'stale',
);
candidateBrowserConnected = false;
const staleCandidateSession = await candidateRuntime.execute('get_edit_session', {
  editSessionId: candidateId,
});
assert(
  staleCandidateSession
    && typeof staleCandidateSession === 'object'
    && 'status' in staleCandidateSession
    && 'operationCount' in staleCandidateSession,
);
assert.equal(staleCandidateSession.status, 'stale');
assert.equal(staleCandidateSession.operationCount, 0, 'stale async candidate never replaces the newer terminal generation');
assert.deepEqual(candidateStore.current, projectDoc());

const cancelledStore = new MemoryPersistence(projectDoc());
const cancelledRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: cancelledStore,
  isBrowserConnected: () => false,
});
const cancelledId = editSessionId(await cancelledRuntime.execute('begin_edit_session', { approvalMode: 'auto' }));
await cancelledRuntime.execute('set_aspect_ratio', { editSessionId: cancelledId, ratio: '9:16' });
cancelledRuntime.dispose();
assert.equal(cancelledStore.commitCount, 0);
assert.deepEqual(cancelledStore.current, projectDoc(), 'transport expiry/cancellation never writes the draft');

const raceStore = new MemoryPersistence(projectDoc());
const raceRuntime = await OfflineExternalEditRuntime.create(projectId, editorUrl, {
  persistence: raceStore,
  isBrowserConnected: () => false,
});
const raceId = editSessionId(await raceRuntime.execute('begin_edit_session', { approvalMode: 'auto' }));
await raceRuntime.execute('set_aspect_ratio', { editSessionId: raceId, ratio: '9:16' });
const racingDiscard = raceRuntime.execute('discard_edit_session', { editSessionId: raceId });
const racingReview = raceRuntime.execute('review_edit_session', { editSessionId: raceId });
const [discardOutcome, reviewOutcome] = await Promise.allSettled([racingDiscard, racingReview]);
assert.equal(discardOutcome.status, 'fulfilled');
assert(
  discardOutcome.status === 'fulfilled'
    && discardOutcome.value
    && typeof discardOutcome.value === 'object'
    && 'status' in discardOutcome.value,
);
assert.equal(discardOutcome.value.status, 'cancelled');
assert.equal(reviewOutcome.status, 'rejected', 'review cannot apply after cancellation wins the queue');
const raceSession = await raceRuntime.execute('get_edit_session', { editSessionId: raceId });
assert(raceSession && typeof raceSession === 'object' && 'status' in raceSession);
assert.equal(raceSession.status, 'cancelled');
assert.equal(raceStore.commitCount, 0);
assert.deepEqual(raceStore.current, projectDoc());

await verifyOfflineCommitAndProjectionScenarios();
await import('./mcp-bridge.check.ts');

await Promise.all([
  runtime, interruptedRuntime, resumedRuntime, concurrentRuntime, staleRuntime,
  coeditRuntime, commitRaceRuntime, commitConflictRuntime,
  takeoverRuntime, candidateRuntime, cancelledRuntime, raceRuntime,
].map((instance) => instance.dispose()));
// dispose() also fires the per-run lease releases without awaiting them; let
// those store writes settle before the close below so it is final.
await new Promise((resolve) => setTimeout(resolve, 0));

const { resetSqliteStoreForTests } = await import('../storage/sqlite-store.ts');
const { resetSearchForTests } = await import('../storage/fulltext-search.ts');
// The store and its search index each keep the SQLite fixture files open;
// Windows cannot remove the directory until both close.
resetSqliteStoreForTests();
resetSearchForTests();
restoreHome();
await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 10 });

console.log('offline-runtime.verify: ok');
