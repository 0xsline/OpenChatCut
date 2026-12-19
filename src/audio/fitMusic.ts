import { analyzeAssetBeats, type BeatAnalysis } from './beats';
import { fitItemToDuration } from '../editor/clipFit';
import type { TimelineItem, TimelineState } from '../editor/types';

interface MusicWindow {
  source: number;
  frames: number;
}

/**
 * Work exclusively in timeline frames so repeated sections cannot accumulate
 * fractional drift. Respect the visible source trim. Enter and leave loops on
 * the source beat grid, using the last available phrase to cover the tail.
 */
export function musicWindows(length: number, target: number, beats: number[], fps: number): MusicWindow[] {
  if (!Number.isSafeInteger(length) || !Number.isSafeInteger(target) || Math.min(length, target) < 1)
    throw new Error('音乐或画面时长无效');
  const windows: MusicWindow[] = [];
  const margin = Math.max(1, Math.round(Math.min(fps / 3, length / 8)));
  const grid = beats.filter(b => Number.isInteger(b) && b >= margin && b <= length - margin);
  const loopStart = grid.find(b => b >= length * 0.12) ?? 0;
  const loopEnd = grid.findLast(b => b <= length * 0.88) ?? length;
  const rhythmic = loopStart > 0 && loopEnd - loopStart >= Math.max(fps / 2, length / 4);
  let remaining = target;
  function add(source: number, frames: number) {
    if (windows.length >= 512) throw new Error('循环次数过多，请换用更长的音乐');
    windows.push({ source, frames });
    remaining -= frames;
  }
  if (target === length) return [{ source: 0, frames: length }];
  if (!rhythmic) {
    // A non-rhythmic bed can still be fitted, without claiming a beat match.
    while (remaining > 0) add(0, Math.min(remaining, length));
    return windows;
  }
  if (target < length) {
    const cut = grid.findLast(b => b <= target / 2);
    if (cut && target - cut >= margin) {
      const resume = grid.findLast(b => b <= length - (target - cut));
      if (resume && resume > cut) {
        add(0, cut);
        add(resume, remaining);
      }
    }
    if (remaining) add(0, remaining);
  } else {
    add(0, loopEnd);
    while (remaining > length - loopStart) add(loopStart, loopEnd - loopStart);
    const ending = grid.findLast(b => b <= length - remaining) ?? loopStart;
    add(ending, remaining);
  }
  return windows;
}

export function musicTarget(state: TimelineState, item: TimelineItem) {
  if (item.kind !== 'audio' || !item.src) throw new Error('请选择有音源的音乐片段');
  if (state.tracks?.[item.track]?.locked) throw new Error('请先解锁配乐轨道');
  if ((item.playbackRate ?? 1) !== 1) throw new Error('请先恢复音乐原速');
  if (item.multicamGroupId || state.linkGroups?.some(g => g.itemIds.includes(item.id))
    || state.transitions?.some(t => t.incomingItemId === item.id || t.outgoingItemId === item.id))
    throw new Error('请先解除音乐片段的编组或转场');
  if (item.keyframes?.volume?.length || item.transcript) throw new Error('请使用不含音量关键帧或文稿的音乐片段');
  const end = state.items.reduce((max, v) =>
    v.kind !== 'audio' && v.kind !== 'text' && !state.tracks?.[v.track]?.hidden
      ? Math.max(max, v.startFrame + v.durationInFrames) : max, 0);
  if (end <= item.startFrame) throw new Error('音乐开始后没有可见画面');
  if (state.items.some(v => v.id !== item.id && v.track === item.track
    && v.startFrame < end && v.startFrame + v.durationInFrames > item.startFrame))
    throw new Error('配乐将与同轨其他片段重叠，请先移至空轨道');
  return end - item.startFrame;
}

export function arrangeMusic(state: TimelineState, item: TimelineItem, analysis: BeatAnalysis, makeId: () => string) {
  const target = musicTarget(state, item);
  const base = item.srcInFrame ?? 0;
  const beats = analysis.beats.map(t => Math.round(t * state.fps) - base);
  const windows = musicWindows(item.durationInFrames, target, beats, state.fps);
  let cursor = item.startFrame;
  const clips = windows.map(({ source, frames }, i) => {
    const clip = fitItemToDuration({
      ...item, id: i ? makeId() : item.id, startFrame: cursor, durationInFrames: frames,
      srcInFrame: base + source, speedSpan: undefined,
      fadeInFrames: i ? 1 : item.fadeInFrames,
      fadeOutFrames: i + 1 < windows.length ? 1 : (item.fadeOutFrames || Math.round(state.fps * 0.24)),
    });
    cursor += frames;
    return clip;
  });
  return {
    state: { ...state, items: state.items.flatMap(v => v.id === item.id ? clips : [v]) },
    sections: clips.length,
    beatMatched: windows.length > 1 && windows[1]!.source > 0,
  };
}

export async function fitMusic(state: TimelineState, item: TimelineItem) {
  if (musicTarget(state, item) === item.durationInFrames) return null;
  const analysis = await analyzeAssetBeats(item.src!);
  return arrangeMusic(state, item, analysis, () => crypto.randomUUID());
}
