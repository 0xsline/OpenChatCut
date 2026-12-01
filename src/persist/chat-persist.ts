interface ChatWrite {
  readonly retry: () => Promise<unknown>;
  failed: boolean;
}

const queues = new Map<string, Promise<void>>();
const latestWrites = new Map<string, ChatWrite>();

export function serializeChatWrite<T>(
  projectId: string,
  work: () => Promise<T>,
  retry?: () => Promise<unknown>,
): Promise<T> {
  const previous = queues.get(projectId) ?? Promise.resolve();
  const write: ChatWrite = { retry: retry ?? (() => serializeChatWrite(projectId, work)), failed: false };
  latestWrites.set(projectId, write);
  const run = previous.catch(() => undefined).then(work);
  const settled = run.then(() => {
    if (latestWrites.get(projectId) === write) latestWrites.delete(projectId);
  }, () => { write.failed = true; });
  queues.set(projectId, settled);
  void settled.then(() => {
    if (queues.get(projectId) === settled) queues.delete(projectId);
  });
  return run;
}

/** Legacy drain: callers that only need ordering do not inherit write failures. */
export async function flushChatWrites(projectId: string): Promise<void> {
  await queues.get(projectId);
}

/** Restart barrier: retry the latest failed operation and reject if it still fails. */
export async function flushChatWritesChecked(projectId: string): Promise<void> {
  for (;;) {
    await queues.get(projectId);
    // Include a newer write enqueued while the previous tail was draining.
    if (queues.has(projectId)) continue;
    const latest = latestWrites.get(projectId);
    if (!latest?.failed) return;
    await latest.retry();
  }
}

export function resetChatWriteQueues(): void {
  queues.clear();
  latestWrites.clear();
}

/** Includes chats belonging to editors which have already unmounted. */
export async function flushAllChatWritesChecked(): Promise<void> {
  while (queues.size || latestWrites.size) {
    for (const projectId of new Set([...queues.keys(), ...latestWrites.keys()])) {
      await flushChatWritesChecked(projectId);
    }
  }
}
