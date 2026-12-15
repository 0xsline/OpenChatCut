import type { ProjectDoc } from '../editor/types';

/**
 * Result of reconciling an agent draft with changes that landed in the stored
 * project while the draft was being prepared.
 */
export type ProjectEditMergeResult =
  | { readonly status: 'merged'; readonly doc: ProjectDoc }
  | { readonly status: 'conflict'; readonly conflicts: readonly string[] };

type JsonRecord = Record<string, unknown>;

/**
 * Fields that only describe what the editor UI is showing right now. They live
 * in the persisted document (so a reload restores the view), but changing them
 * is not an edit of the project's content and must never conflict with an
 * agent's pending timeline edit.
 */
const PROJECT_VIEW_FIELDS = ['activeTimelineId'] as const;
const TIMELINE_VIEW_FIELDS = ['selectedId', 'selectedIds'] as const;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
  // Project documents are JSON data. Round-tripping drops explicit undefined
  // optional fields, matching what the store and revisionOf serialize.
  return JSON.parse(JSON.stringify(value)) as T;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const record = value as JsonRecord;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(',')}}`;
}

function same(left: unknown, right: unknown): boolean {
  return stable(left) === stable(right);
}

function withoutKeys(record: JsonRecord, keys: readonly string[]): JsonRecord {
  const copy: JsonRecord = { ...record };
  for (const key of keys) delete copy[key];
  return copy;
}

/** The project content an edit session owns, without view-only fields. */
function editContent(doc: ProjectDoc): JsonRecord {
  const project = cloneJson(doc) as unknown as JsonRecord;
  for (const key of PROJECT_VIEW_FIELDS) delete project[key];
  if (Array.isArray(project.timelines)) {
    project.timelines = project.timelines.map((timeline) => {
      if (!isRecord(timeline)) return timeline;
      return withoutKeys(timeline, TIMELINE_VIEW_FIELDS);
    });
  }
  return project;
}

/** Whether two documents carry the same editable content (ignoring view state). */
export function projectEditContentEqual(left: ProjectDoc, right: ProjectDoc): boolean {
  return same(editContent(left), editContent(right));
}

type ValueMerge =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly conflicts: string[] };

function mergeObject(path: string, base: JsonRecord, ours: JsonRecord, theirs: JsonRecord): ValueMerge {
  const conflicts: string[] = [];
  const merged: JsonRecord = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)]);
  for (const key of keys) {
    const childPath = path ? `${path}.${key}` : key;
    const hasBase = Object.prototype.hasOwnProperty.call(base, key);
    const hasOurs = Object.prototype.hasOwnProperty.call(ours, key);
    const hasTheirs = Object.prototype.hasOwnProperty.call(theirs, key);
    const baseValue = base[key];
    const ourValue = ours[key];
    const theirValue = theirs[key];

    if (!hasOurs && !hasTheirs) continue;
    if (hasOurs && hasTheirs && same(ourValue, theirValue)) {
      merged[key] = cloneJson(ourValue);
      continue;
    }
    const oursKeptBase = hasOurs === hasBase && (!hasOurs || same(ourValue, baseValue));
    const theirsKeptBase = hasTheirs === hasBase && (!hasTheirs || same(theirValue, baseValue));
    if (oursKeptBase && theirsKeptBase) {
      if (hasOurs) merged[key] = cloneJson(ourValue);
      continue;
    }
    if (oursKeptBase) {
      if (hasTheirs) merged[key] = cloneJson(theirValue);
      continue;
    }
    if (theirsKeptBase) {
      if (hasOurs) merged[key] = cloneJson(ourValue);
      continue;
    }
    if (!hasBase || !hasOurs || !hasTheirs) {
      // Add/add with different values or delete/modify: report a real conflict
      // instead of guessing which side should win.
      conflicts.push(childPath);
      continue;
    }
    const nested = mergeValue(childPath, baseValue, ourValue, theirValue);
    if (!nested.ok) {
      conflicts.push(...nested.conflicts);
      continue;
    }
    merged[key] = nested.value;
  }
  return conflicts.length ? { ok: false, conflicts } : { ok: true, value: merged };
}

function keyedArray(value: unknown[]): value is JsonRecord[] {
  const ids = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id) return false;
    if (ids.has(entry.id)) return false;
    ids.add(entry.id);
  }
  return true;
}

function mergeKeyedArray(
  path: string,
  base: JsonRecord[],
  ours: JsonRecord[],
  theirs: JsonRecord[],
): ValueMerge {
  const conflicts: string[] = [];
  const baseById = new Map(base.map((entry) => [String(entry.id), entry]));
  const ourById = new Map(ours.map((entry) => [String(entry.id), entry]));
  const theirById = new Map(theirs.map((entry) => [String(entry.id), entry]));
  const ids = new Set([...baseById.keys(), ...ourById.keys(), ...theirById.keys()]);
  const mergedItems = new Map<string, JsonRecord>();

  for (const id of ids) {
    const hasBase = baseById.has(id);
    const hasOurs = ourById.has(id);
    const hasTheirs = theirById.has(id);
    const baseItem = baseById.get(id);
    const ourItem = ourById.get(id);
    const theirItem = theirById.get(id);
    if (hasOurs && hasTheirs && same(ourItem, theirItem)) {
      mergedItems.set(id, cloneJson(ourItem!));
      continue;
    }
    const oursKeptBase = hasOurs === hasBase && (!hasOurs || same(ourItem, baseItem));
    const theirsKeptBase = hasTheirs === hasBase && (!hasTheirs || same(theirItem, baseItem));
    if (theirsKeptBase && hasOurs) {
      mergedItems.set(id, cloneJson(ourItem!));
      continue;
    }
    if (oursKeptBase) {
      if (hasTheirs) mergedItems.set(id, cloneJson(theirItem!));
      continue;
    }
    if (!hasBase || !hasOurs || !hasTheirs) {
      conflicts.push(`${path}[${id}]`);
      continue;
    }
    const nested = mergeValue(`${path}[${id}]`, baseItem, ourItem, theirItem);
    if (!nested.ok) {
      conflicts.push(...nested.conflicts);
      continue;
    }
    mergedItems.set(id, nested.value as JsonRecord);
  }

  // Order merge. Reordering the same base entries differently on both sides is
  // a conflict; otherwise keep the side that reordered and splice additions in
  // after their nearest preceding entry from that side.
  const baseIds = base.map((entry) => String(entry.id));
  const ourIds = ours.map((entry) => String(entry.id));
  const theirIds = theirs.map((entry) => String(entry.id));
  const mergedIds = new Set(mergedItems.keys());
  const baseCommon = baseIds.filter((id) => mergedIds.has(id));
  const ourCommon = ourIds.filter((id) => mergedIds.has(id) && baseById.has(id));
  const theirCommon = theirIds.filter((id) => mergedIds.has(id) && baseById.has(id));
  const oursReordered = !same(ourCommon, baseCommon);
  const theirsReordered = !same(theirCommon, baseCommon);
  if (oursReordered && theirsReordered && !same(ourCommon, theirCommon)) {
    conflicts.push(`${path}.order`);
  }
  const order = [...(oursReordered ? ourCommon : theirsReordered ? theirCommon : baseCommon)];
  for (const sideIds of [ourIds, theirIds]) {
    for (const id of sideIds) {
      if (!mergedIds.has(id) || order.includes(id) || baseById.has(id)) continue;
      const index = sideIds.indexOf(id);
      let insertAt = 0;
      for (let previous = index - 1; previous >= 0; previous -= 1) {
        const position = order.indexOf(sideIds[previous]!);
        if (position >= 0) {
          insertAt = position + 1;
          break;
        }
      }
      order.splice(insertAt, 0, id);
    }
  }
  for (const id of mergedItems.keys()) {
    if (!order.includes(id)) order.push(id);
  }
  if (conflicts.length) return { ok: false, conflicts };
  return {
    ok: true,
    value: order.map((id) => mergedItems.get(id)).filter((item): item is JsonRecord => Boolean(item)),
  };
}

function mergeValue(path: string, base: unknown, ours: unknown, theirs: unknown): ValueMerge {
  if (same(ours, theirs)) return { ok: true, value: cloneJson(ours) };
  if (same(ours, base)) return { ok: true, value: cloneJson(theirs) };
  if (same(theirs, base)) return { ok: true, value: cloneJson(ours) };
  if (isRecord(base) && isRecord(ours) && isRecord(theirs)) {
    return mergeObject(path, base, ours, theirs);
  }
  if (Array.isArray(base) && Array.isArray(ours) && Array.isArray(theirs)) {
    if (keyedArray(base) && keyedArray(ours) && keyedArray(theirs)) {
      return mergeKeyedArray(path, base, ours, theirs);
    }
  }
  return { ok: false, conflicts: [path] };
}

/**
 * Three-way merge of a project document.
 *
 * `base` is the document the agent started from, `ours` is the agent's draft
 * (with all of its captured tool actions applied), and `theirs` is the stored
 * project as it stands now. Non-overlapping edits from both sides are kept at
 * property and item granularity; edits to the same value with different results
 * are reported as conflicts so the caller can refuse the commit instead of
 * overwriting a human edit. UI-only view fields always come from `theirs`.
 */
export function mergeProjectEdit(
  base: ProjectDoc,
  ours: ProjectDoc,
  theirs: ProjectDoc,
): ProjectEditMergeResult {
  const baseContent = editContent(base);
  const ourContent = editContent(ours);
  const theirContent = editContent(theirs);
  const merged = mergeValue('', baseContent, ourContent, theirContent);
  if (!merged.ok) {
    return { status: 'conflict', conflicts: [...new Set(merged.conflicts)] };
  }
  const live = cloneJson(theirs) as unknown as JsonRecord;
  const result = merged.value as JsonRecord;
  if ('activeTimelineId' in live) result.activeTimelineId = cloneJson(live.activeTimelineId);
  else delete result.activeTimelineId;

  const liveTimelines = new Map<string, JsonRecord>();
  if (Array.isArray(live.timelines)) {
    for (const timeline of live.timelines) {
      if (isRecord(timeline) && typeof timeline.id === 'string') liveTimelines.set(timeline.id, timeline);
    }
  }
  if (Array.isArray(result.timelines)) {
    result.timelines = result.timelines.map((timeline) => {
      if (!isRecord(timeline) || typeof timeline.id !== 'string') return timeline;
      const liveTimeline = liveTimelines.get(timeline.id);
      if (!liveTimeline) return timeline;
      const copy: JsonRecord = { ...timeline };
      for (const key of TIMELINE_VIEW_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(liveTimeline, key)) {
          copy[key] = cloneJson(liveTimeline[key]);
        } else {
          delete copy[key];
        }
      }
      return copy;
    });
  }
  return { status: 'merged', doc: result as unknown as ProjectDoc };
}
