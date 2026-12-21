import { sourceFrameAt, sourceSpanForSpeed } from '../../editor/sourceLimit';
import { sourceBounds, sourceReader } from './evidence';
import { activeTimeline } from '../../editor/types';
import type { TimelineItem } from '../../editor/types';
import type { AtomicAction, DraftEngine } from '../../editor/store';
import { approvedEdits, type Clip, type TeamTimeline } from './review';

function editableFields(item: TimelineItem, muted: boolean): Clip['fields'] {
  const fields: Clip['fields'] = {};
  const keys = item.keyframes;
  if (item.kind === 'text') {
    const text = item.props?.text;
    if (typeof text === 'string' && text.length <= 500) fields.text = text;
    if (typeof item.props?.fontSize === 'number') fields.fontSize = item.props.fontSize;
  }
  if (item.kind !== 'audio') {
    const t = item.transform;
    if (!keys?.opacity?.length) fields.opacity = t?.opacity ?? 1;
    if (!keys?.scale?.length && !keys?.scaleX?.length && !keys?.scaleY?.length &&
        t?.scaleX == null && t?.scaleY == null) fields.scale = t?.scale ?? 1;
  }
  if (['audio', 'video'].includes(item.kind) && !muted && !keys?.volume?.length && (item.volume ?? 1) > 0) {
    fields.gainDb = Math.round(200 * Math.log10(item.volume ?? 1)) / 10;
  }
  return fields;
}

export function captureTeamTimeline(editor: Pick<DraftEngine, 'getDoc' | 'commands'>, onlySelected: boolean): TeamTimeline {
  const doc = editor.getDoc();
  const state = activeTimeline(doc);
  const selection = new Set(state.selectedIds ?? (state.selectedId ? [state.selectedId] : []));
  const targets = state.items.filter(item => {
    const flags = state.tracks?.[item.track];
    return (!onlySelected || selection.has(item.id)) && !flags?.locked && !flags?.hidden;
  });
  const clips = targets.map((item, i): Clip => ({
    id: 'c' + (i + 1), kind: item.kind, start: item.startFrame / state.fps,
    duration: item.durationInFrames / state.fps, fps: state.fps,
    sourceAudio: !state.tracks?.[item.track]?.muted && (item.volume ?? 1) > 0,
    fields: editableFields(item, !!state.tracks?.[item.track]?.muted),
  }));
  for (const [i, item] of targets.entries()) {
    if (!['text', 'image', 'video', 'audio'].includes(item.kind) || item.multicamGroupId ||
        item.keyframes || item.transcript || (item.playbackRate ?? 1) !== 1 ||
        state.linkGroups?.some(g => g.itemIds.includes(item.id)) ||
        state.transitions?.some(t => [t.outgoingItemId, t.incomingItemId].includes(item.id))) continue;
    if (clips[i].duration > 0.2) clips[i].fields.durationSec = clips[i].duration;
  }
  // The same document object must still be active when applying the proposal.
  const current = () => editor.getDoc() === doc;
  let consumed = false;
  return {
    clips, current,
    readMedia: sourceReader((id, range) => {
      const item = targets[Number(id.slice(1)) - 1];
      if (!item.src || item.multicamGroupId || item.deletedWordIdx?.length || item.transcriptPlayOrder?.length) return;
      const url = new URL(item.src, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith('/media/uploads/') || url.username || url.password) return;
      const limit = (item.srcInFrame ?? 0) + sourceSpanForSpeed(item);
      const bounds = sourceBounds(clips[Number(id.slice(1)) - 1], range,
        seconds => Math.min(limit, sourceFrameAt(item, seconds * state.fps)) / state.fps);
      if (!bounds) return;
      return { ...bounds, key: url.href, open: async () => ({ source: url.href }) };
    }, current),
    label: id => id + " · " + targets[Number(id.slice(1)) - 1].name,
    apply(reviews, chosen) {
      if (consumed || !current()) return false;
      const actions = approvedEdits(reviews, chosen, clips).map<AtomicAction>(edit => {
        const { id } = targets[Number(edit.id.slice(1)) - 1];
        if (edit.field === 'durationSec') return { type: 'retime', id, durationInFrames: Math.round(Number(edit.value) * state.fps), ripple: false };
        if (edit.field === 'text' || edit.field === 'fontSize') return { type: 'updateProps', id, patch: { [edit.field]: edit.value } };
        if (edit.field === 'gainDb') return { type: 'setVolume', id, volume: 10 ** (Number(edit.value) / 20) };
        return { type: 'setTransform', id, patch: { [edit.field]: edit.value } };
      });
      consumed = true;
      editor.commands.batch(actions, 'Apply reviewed edits');
      return true;
    },
  };
}
