import type { Evidence, Reader } from './evidence';
import type { Review, TeamTimeline } from './review';
import { compactFrames } from './frame-grid';

type Reuse = {
  key: string;
  current: TeamTimeline['current'];
  read?: Reader;
  media: Map<string, Evidence>;
  findings?: { key: string; reviews: Review[] };
  expires: number;
  timer: ReturnType<typeof setTimeout>;
};

export type ReuseOwner = { reuse?: Reuse };

export function clearReuse(owner: ReuseOwner) {
  if (owner.reuse) {
    clearTimeout(owner.reuse.timer);
    owner.reuse.media.clear();
    owner.reuse = undefined;
  }
}

// One bounded editor snapshot, never shared between projects, models or scopes.
// Keep the original freshness predicate: it also tracks files acquired on first read.
export function reviewCache({ owner, key, snapshot }: { owner: ReuseOwner; key: string; snapshot: TeamTimeline }) {
  const previous = owner.reuse;
  if (previous && previous.key === key && previous.expires > Date.now() && previous.current()) return previous;
  clearReuse(owner);
  const entry: Reuse = {
    key,
    current: snapshot.current,
    read: snapshot.readMedia,
    media: new Map(),
    expires: Date.now() + 90000,
    timer: setTimeout(() => clearReuse(owner), 90000),
  };
  owner.reuse = entry;
  return entry;
}

export function cachedReader({
  read,
  cache,
  current,
}: {
  read: Reader;
  cache?: Reuse;
  current: TeamTimeline['current'];
}): Reader {
  return async (role, ids, signal) => {
    signal.throwIfAborted();
    const key = JSON.stringify([role, ids]);
    const cached = cache?.media.get(key);
    if (!current()) throw new Error('Stale source');
    if (cached) return cached;
    const raw = await read(role, ids, signal);
    const data = role === 'vision' ? await compactFrames({ evidence: raw, signal }) : raw;
    signal.throwIfAborted();
    if (!current()) throw new Error('Stale source');
    if (cache && data.samples.length && !data.missing.length && cache.expires > Date.now()) cache.media.set(key, data);
    return data;
  };
}
