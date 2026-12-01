// Runnable check: `npx tsx --tsconfig tsconfig.app.json src/persist/chat-persist.verify.ts`.
// Round-trip chat persistence through a minimal in-memory
// IndexedDB shim, and asserts the boundary validator rejects corrupt data.
import assert from 'node:assert';

// ── tiny in-memory IndexedDB shim (enough for the kv store's get/put/delete) ──
const mem = new Map<string, unknown>();
const fire = (req: { onsuccess?: () => void; onerror?: () => void }) => setTimeout(() => req.onsuccess?.(), 0);
function makeStore() {
  return {
    get: (k: string) => { const r: any = {}; r.result = mem.get(k); fire(r); return r; },
    put: (v: unknown, k: string) => { mem.set(k, v); const r: any = {}; fire(r); return r; },
    delete: (k: string) => { mem.delete(k); const r: any = {}; fire(r); return r; },
  };
}
(globalThis as any).indexedDB = {
  open: () => {
    const req: any = { result: { transaction: () => { const tx: any = { objectStore: makeStore }; setTimeout(() => tx.oncomplete?.(), 0); return tx; } } };
    setTimeout(() => req.onsuccess?.(), 0);
    return req;
  },
};

const { loadChat, loadChatResult, saveChat, clearChat, isPersistedChat, migrateProjectDoc, docFromTimeline } = await import('./projectStore');
const { configureSharedKvBackend, resetSharedKvMemory } = await import('./sharedKv');
const { flushChatWrites, flushChatWritesChecked, resetChatWriteQueues } = await import('./chat-persist');
const { registerStorageSaveBarrier, flushBeforeStorageRelocation } = await import('./storageRelocation');

// regression: migrateProjectDoc must PRESERVE designStyle (it rebuilds the doc
// field-by-field, so an omitted field is silently dropped on every load).
const withStyle = {
  ...docFromTimeline({ fps: 30, width: 1920, height: 1080, selectedId: null, items: [] } as any),
  designStyle: { colors: [{ role: 'primary', value: '#FF2D78' }], fonts: [{ family: 'Sora', role: 'heading' }], styleGuide: 'x' },
};
const migrated = migrateProjectDoc(withStyle);
assert.strictEqual(migrated?.designStyle?.colors?.[0]?.value, '#FF2D78', 'migration preserves designStyle');
// a corrupt designStyle shape is dropped, not trusted
const bad = migrateProjectDoc({ ...withStyle, designStyle: { colors: 'nope' } });
assert.strictEqual(bad?.designStyle, undefined, 'corrupt designStyle dropped');

// validator: rejects corrupt / partial shapes, accepts the real shape
assert.ok(!isPersistedChat(null));
assert.ok(!isPersistedChat({ messages: [] }), 'missing llm rejected');
assert.ok(!isPersistedChat({ messages: 'x', llm: [] }), 'non-array messages rejected');
assert.ok(isPersistedChat({ messages: [], llm: [] }));

// empty before any save
assert.strictEqual(await loadChat('p1'), null);

// round-trip: save → load returns the same rows + llm history (+ stamped session generation)
const chat = { messages: [{ role: 'user', text: 'hi' }], llm: [{ role: 'user', content: 'hi' }] };
await saveChat('p1', chat);
const back = await loadChat('p1');
assert.deepStrictEqual(back?.messages, chat.messages);
assert.deepStrictEqual(back?.llm, chat.llm);
assert.ok(typeof back?.sessionGeneration === 'string', 'session generation is stamped on write');

// per-project isolation: another project is still empty
assert.strictEqual(await loadChat('p2'), null);

// clear removes it
await clearChat('p1');
assert.strictEqual(await loadChat('p1'), null);

configureSharedKvBackend({
  get: async () => undefined,
  set: async () => { throw new Error('forced chat write failure'); },
  delete: async () => undefined,
  keys: async () => [],
  writeAgentRuntime: async () => { throw new Error('unused'); },
  updateAgentRunLease: async () => { throw new Error('unused'); },
});
await assert.rejects(saveChat('p-fail', chat), /forced chat write failure/,
  'saveChat exposes persistence failures to awaited callers');
resetSharedKvMemory();
resetChatWriteQueues();

// Storage restart must retry the actual latest failed write, not just drain a
// queue whose ordering promise intentionally swallows errors for legacy callers.
const stored = new Map<string, unknown>();
let failWrites = true;
let failReads = false;
let writeAttempts = 0;
configureSharedKvBackend({
  get: async <T,>(key: string) => {
    if (failReads) throw new Error('restart chat read failure');
    return stored.get(key) as T | undefined;
  },
  set: async (key, value) => {
    writeAttempts++;
    if (failWrites) throw new Error('restart chat write failure');
    stored.set(key, value);
  },
  delete: async (key) => { stored.delete(key); },
  keys: async () => [...stored.keys()],
  writeAgentRuntime: async () => { throw new Error('unused'); },
  updateAgentRunLease: async () => { throw new Error('unused'); },
});
const unregister = registerStorageSaveBarrier(async () => {
  await flushChatWritesChecked('p-restart');
  return true;
});
try {
  await assert.rejects(saveChat('p-restart', chat), /restart chat write failure/);
  await flushChatWrites('p-restart'); // Preserve the existing non-throwing drain.
  await assert.rejects(flushBeforeStorageRelocation(), /restart chat write failure/,
    'a failed retry blocks the storage restart');
  assert.strictEqual(writeAttempts, 2, 'a checked flush makes one retry before rejecting');

  const latestChat = { messages: [{ role: 'user', text: 'latest unsaved chat' }], llm: [] };
  await assert.rejects(saveChat('p-restart', latestChat), /restart chat write failure/);
  failWrites = false;
  await flushBeforeStorageRelocation();
  assert.deepStrictEqual((await loadChat('p-restart'))?.messages, latestChat.messages,
    'successful restart retry persists the newest snapshot rather than an older failed one');
  assert.strictEqual(writeAttempts, 4);
  await flushBeforeStorageRelocation();
  assert.strictEqual(writeAttempts, 4, 'a successful write clears the retry state');

  failWrites = true;
  await assert.rejects(saveChat('p-restart', chat), /restart chat write failure/);
  failWrites = false;
  await clearChat('p-restart');
  await flushBeforeStorageRelocation();
  assert.strictEqual(await loadChat('p-restart'), null,
    'a later clear supersedes a failed save and must not resurrect that chat');

  failReads = true;
  await assert.rejects(saveChat('p-generation-retry', chat), /restart chat read failure/);
  failReads = false;
  await flushChatWritesChecked('p-generation-retry');
  assert.deepStrictEqual((await loadChat('p-generation-retry'))?.messages, chat.messages,
    'retry starts a fresh save, including recovery from a failed session-generation read');
} finally {
  unregister();
  resetSharedKvMemory();
}

// Home has no registered editor. A failed chat from another project still blocks.
let homeWriteFails = true;
configureSharedKvBackend({
  get: async () => undefined,
  set: async () => { if (homeWriteFails) throw new Error('home chat write failure'); },
  delete: async () => undefined,
  keys: async () => [],
  writeAgentRuntime: async () => { throw new Error('unused'); },
  updateAgentRunLease: async () => { throw new Error('unused'); },
});
await assert.rejects(saveChat('unmounted-project', chat), /home chat write failure/);
await assert.rejects(flushBeforeStorageRelocation(), /home chat write failure/);
homeWriteFails = false;
await flushBeforeStorageRelocation();
resetSharedKvMemory();

// ── load 三态:"读不出来" 必须与 "没有聊天" 区分开 ─────────────────────────
// 混淆两者会让 hydration 以空会话进入,随后一次常规持久化覆盖掉真实对话。
assert.strictEqual((await loadChatResult('p-absent')).status, 'missing',
  'no stored chat reads as missing (an empty chat is legitimate)');

await saveChat('p-ok', chat);
const okResult = await loadChatResult('p-ok');
assert.strictEqual(okResult.status, 'ok');
assert.deepStrictEqual(okResult.status === 'ok' ? okResult.chat.messages : null, chat.messages);

configureSharedKvBackend({
  get: async () => { throw new Error('forced chat read failure'); },
  set: async () => undefined,
  delete: async () => undefined,
  keys: async () => [],
  writeAgentRuntime: async () => { throw new Error('unused'); },
  updateAgentRunLease: async () => { throw new Error('unused'); },
});
assert.strictEqual((await loadChatResult('p-ok')).status, 'unreadable',
  'a transient read failure is unreadable, NOT missing');
assert.strictEqual(await loadChat('p-ok'), null,
  'the legacy loadChat wrapper still collapses both to null for its callers');
resetSharedKvMemory();

configureSharedKvBackend({
  get: async <T,>() => ({ garbage: true } as T),
  set: async () => undefined,
  delete: async () => undefined,
  keys: async () => [],
  writeAgentRuntime: async () => { throw new Error('unused'); },
  updateAgentRunLease: async () => { throw new Error('unused'); },
});
assert.strictEqual((await loadChatResult('p-corrupt')).status, 'unreadable',
  'stored bytes that fail shape validation are unreadable, not missing');
resetSharedKvMemory();

console.log('chat-persist.verify: round trips, restart failure blocking, latest snapshot retry, and clear supersession passed');
