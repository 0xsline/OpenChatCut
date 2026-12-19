import type { ProjectDoc, Timeline, TimelineItem } from '../editor/types';

export interface ChangeRange {
  timelineId: string;
  name: string;
  before?: number;
  after?: number;
  length: number;
}

function seconds(t: Timeline | undefined, item: TimelineItem | undefined) {
  return t && item ? item.startFrame / t.fps : undefined;
}

/** Keep the two clocks separate: a moved clip can be minutes away after the edit. */
export function changeRanges(before: ProjectDoc, after: ProjectDoc): ChangeRange[] {
  const rows: ChangeRange[] = [];
  const ids = new Set([...before.timelines, ...after.timelines].map(t => t.id));
  for (const id of ids) {
    const a = before.timelines.find(t => t.id === id);
    const b = after.timelines.find(t => t.id === id);
    const old = new Map(a?.items.map(it => [it.id, it]));
    const next = new Map(b?.items.map(it => [it.id, it]));
    const name = (b ?? a)!.name;
    const count = rows.length;
    for (const key of new Set([...old.keys(), ...next.keys()])) {
      const left = old.get(key);
      const right = next.get(key);
      if (left === right || JSON.stringify(left) === JSON.stringify(right)) continue;
      const start = seconds(a, left);
      const end = seconds(b, right);
      const length = Math.max(left && a ? left.durationInFrames / a.fps : 0,
        right && b ? right.durationInFrames / b.fps : 0);
      rows.push({ timelineId: id, name: name + ' · ' + (right ?? left)!.kind,
        before: a ? start ?? end : undefined, after: b ? end ?? start : undefined, length });
    }
    if (rows.length === count && a && b && JSON.stringify(a) !== JSON.stringify(b)) {
      rows.push({ timelineId: id, name, before: 0, after: 0, length: 7 });
    }
  }
  return rows;
}

export function reviewBounds(fps: number, total: number, at: number, length: number) {
  if (!total) return null;
  const anchor = Math.min(total / fps, Math.max(0, at));
  const first = Math.max(0, Math.floor((anchor - 2) * fps));
  const last = Math.min(total - 1, first + Math.ceil(fps * 12) - 1,
    Math.ceil((anchor + length + 3) * fps) - 1);
  return { first, last };
}
