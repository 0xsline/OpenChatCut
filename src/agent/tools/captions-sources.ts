import type { AgentContext } from '../context';
import type { CaptionsData, CaptionSourceEntry } from '../../captions/types';
import { resolveCaptionWords } from '../../captions/resolve';
import { ensureEntries, matchEntries } from './captions-lanes';
import { reviewTranslations } from '../../decision/editor';
import { buildTranslation } from '../../captions/translate';
import { findVariantByLang } from '../../transcript/variants';
import { resolveTrackId, trackAlias, type TimelineItem, type TimelineState } from '../../editor/types';
import { moveCaptionSourceEntry, normalizeCaptionSourceEntries, orderedCaptionSourceEntries } from '../../captions/sourceOrder';
import { hasOperationalTranscript } from '../../transcript/types';

// edit_captions multi-source + language cluster (actions: source_list /
// source_set / source_add / source_remove / language_mode / bilingual). The
// captions overlay merges several items' transcripts into ONE time-ordered stream
// (CaptionsData.sources / sourceMode) and can show a translation as the MAIN line
// (captionVariantId) or as a bilingual 2nd line (translation/bilingual). The
// source_* action vocabulary maps onto exactly those fields, honestly noting the
// parts (per-source positions/priority/slots) this single-stream model can't hold.

type Result = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Resolve a source selector ({trackId|itemId|assetId}) to a transcribed item id. */
function selectorToItemId(sel: Record<string, unknown>, s: TimelineState): string | null {
  const itemId = str(sel.itemId) || str(sel.id);
  if (itemId) { const it = s.items.find((x) => x.id === itemId || x.id.startsWith(itemId)); return hasOperationalTranscript(it) ? it.id : null; }
  const assetId = str(sel.assetId);
  if (assetId) { const it = s.items.find((x) => x.src === assetId || x.templateId === assetId); return hasOperationalTranscript(it) ? it.id : null; }
  const track = str(sel.trackId) || str(sel.track);
  if (track) return firstTranscribedOnTrack(s, track)?.id ?? null;
  return null;
}

/** First item on a track (alias V1/A1 or id) that carries a transcript. */
export function firstTranscribedOnTrack(s: TimelineState, trackAliasOrId: string): TimelineItem | null {
  const tid = resolveTrackId(s, trackAliasOrId) ?? trackAliasOrId;
  return s.items.find((it) => it.track === tid && hasOperationalTranscript(it)) ?? null;
}

const transcribedItems = (s: TimelineState) => s.items.filter((it) => hasOperationalTranscript(it));

/** Every transcribed item on a track (alias V1/A1 or id), in timeline order. */
function transcribedOnTrack(s: TimelineState, trackAliasOrId: string): TimelineItem[] {
  const tid = resolveTrackId(s, trackAliasOrId) ?? trackAliasOrId;
  return s.items
    .filter((it) => it.track === tid && hasOperationalTranscript(it))
    .sort((a, b) => a.startFrame - b.startFrame);
}

const isTrackSelector = (sel: Record<string, unknown>) =>
  !str(sel.itemId) && !str(sel.id) && !str(sel.assetId) && !!(str(sel.trackId) || str(sel.track));
const LANE_FIELDS = ['variant', 'variantKind', 'languageCode', 'label', 'priority', 'trackOrder', 'slotId'] as const;
const hasLaneFields = (sel: Record<string, unknown>) => LANE_FIELDS.some((key) => sel[key] !== undefined);
const MULTI_CLIP_TRACK = 'covers several clips: caption it on its own ({sources:[{trackId}]}), '
  + 'or pick its clips by itemId (each clip is its own lane, so lane options apply per clip)';

/**
 * A track selector means every transcribed clip on it. It used to resolve to the FIRST
 * clip only, so "caption V1" silently skipped every later video. A lane renders one clip,
 * and a lane's last caption lingers into the next clip unless that lane's own next caption
 * replaces it, so a multi-clip track is never split into per-clip lanes (two rows would
 * stack at every cut): on its own it becomes one merged caption stream (`sources`, like
 * the Library panel's "caption these clips"); mixed with lanes it is refused.
 */
function trackClips(sel: Record<string, unknown>, s: TimelineState): TimelineItem[] {
  return isTrackSelector(sel) ? transcribedOnTrack(s, str(sel.trackId) || str(sel.track)) : [];
}

function mergedTrackPatch(c: CaptionsData, ids: string[], s: TimelineState): { patch: Partial<CaptionsData>; result: Result } {
  const patch: Partial<CaptionsData> = { sourceItemId: ids[0]!, sources: ids, sourceEntries: undefined, sourceMode: 'item' };
  return {
    patch,
    result: {
      ok: true, sourceMode: 'item', sources: ids,
      wordCount: resolveCaptionWords({ ...c, ...patch }, s.items, s.fps).length,
      note: 'track source: every transcribed clip on the track, merged into one caption stream.',
    },
  };
}

/** One selector → a rich CaptionSourceEntry (variant/label/priority/slotId ride along). */
function selectorToEntry(sel: Record<string, unknown>, s: TimelineState): CaptionSourceEntry | { error: string } {
  const itemId = selectorToItemId(sel, s);
  if (!itemId) return { error: `unresolved/untranscribed source: ${JSON.stringify(sel)}` };
  const entry: CaptionSourceEntry = { id: newLaneId(), itemId };
  const variantObj = sel.variant && typeof sel.variant === 'object' ? (sel.variant as Record<string, unknown>) : undefined;
  const vKind = str(variantObj?.variantKind ?? sel.variantKind);
  const vLang = str(variantObj?.languageCode ?? sel.languageCode);
  if (vKind || vLang) {
    if (vKind && vKind !== 'translation') return { error: `variantKind "${vKind}" 不支持(仅 translation)` };
    if (!vLang) return { error: 'variant 需要 languageCode(翻译目标语言)' };
    const item = s.items.find((it) => it.id === itemId);
    if (!item?.variants || !findVariantByLang(item.variants, vLang, 'translation')) {
      return { error: `item ${itemId.slice(0, 8)} 上没有 "${vLang}" 翻译变体 — 先 manage_transcript translation_ensure` };
    }
    entry.variant = { variantKind: 'translation', languageCode: vLang };
  }
  if (str(sel.label)) entry.label = str(sel.label);
  if (typeof sel.priority === 'number' && Number.isFinite(sel.priority)) entry.priority = sel.priority;
  if (typeof sel.trackOrder === 'number' && Number.isFinite(sel.trackOrder)) entry.trackOrder = Math.max(0, Math.floor(sel.trackOrder));
  if (str(sel.slotId)) entry.slotId = str(sel.slotId);
  return entry;
}

let laneSeq = 0;
const newLaneId = (): string => `src_${(++laneSeq).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

const entryRow = (e: CaptionSourceEntry, i: number, s: TimelineState) => {
  const it = s.items.find((x) => x.id === e.itemId);
  return {
    index: i, trackOrder: e.trackOrder ?? i, sourceId: e.id, itemId: e.itemId,
    track: it ? trackAlias(s, it.track) : null,
    ...(e.variant ? { variant: e.variant } : {}), ...(e.label ? { label: e.label } : {}),
    ...(e.anchor ? { anchor: e.anchor } : {}), ...(e.slotId ? { slotId: e.slotId } : {}),
    ...(e.visible === false ? { visible: false } : {}),
  };
};

/** source_list — current scope + layout policy + visual order + what's available. */
export function sourceList(c: CaptionsData, s: TimelineState): Result {
  const ordered = c.sourceEntries ? orderedCaptionSourceEntries(c.sourceEntries) : undefined;
  return {
    ok: true,
    sourceMode: c.sourceEntries?.length ? 'sources' : (c.sourceMode ?? 'item'),
    sources: ordered?.map((e, i) => entryRow(e, i, s)) ?? c.sources ?? null,
    sourceItemId: c.sourceItemId ?? null,
    layoutPolicy: c.layoutPolicy ?? { mode: 'auto-stack' },
    ...(c.perSource && Object.keys(c.perSource).length ? { perSource: c.perSource } : {}),
    availableTracks: [...new Set(transcribedItems(s).map((it) => trackAlias(s, it.track)))],
    availableItems: transcribedItems(s).map((it) => ({
      itemId: it.id, track: trackAlias(s, it.track), name: it.name,
      translations: (it.variants ?? []).filter((v) => v.kind === 'translation').map((v) => v.lang),
    })),
    note: 'auto-stack 里 sources 自上而下按列表序渲染(第一个在最上);per-source 摆位/样式用 positions / source_update。',
  };
}

/** source_set — replace the whole scope. {mode:'timeline'} | {sources:[...]} | {sourceScope:null}. */
export function sourceSet(json: Record<string, unknown>, c: CaptionsData, ctx: AgentContext, s: TimelineState): Result {
  if (json.sourceScope === null || json.mode === 'clear') {
    ctx.commands.updateCaptions({ sources: undefined, sourceEntries: undefined, layoutPolicy: undefined, perSource: undefined, sourceMode: 'item' });
    return { ok: true, sourceMode: 'item', sources: null, note: 'cleared — 回到单源 sourceItemId' };
  }
  if (str(json.mode) === 'timeline') {
    ctx.commands.updateCaptions({ sourceMode: 'timeline', sources: undefined, sourceEntries: undefined });
    return { ok: true, sourceMode: 'timeline', wordCount: resolveCaptionWords({ ...c, sourceMode: 'timeline', sources: undefined, sourceEntries: undefined }, s.items, s.fps).length };
  }
  const rawSources = json.sources;
  if (!Array.isArray(rawSources) || rawSources.length === 0) return { error: 'source_set needs {mode:"timeline"}, a non-empty {sources:[...]}, or {sourceScope:null}' };
  const entries: CaptionSourceEntry[] = [];
  const multiClip = rawSources.find((sel) => sel && typeof sel === 'object'
    && trackClips(sel as Record<string, unknown>, s).length > 1) as Record<string, unknown> | undefined;
  if (multiClip) {
    if (rawSources.length > 1 || hasLaneFields(multiClip)) return { error: `track ${str(multiClip.trackId) || str(multiClip.track)} ${MULTI_CLIP_TRACK}` };
    const { patch, result } = mergedTrackPatch(c, trackClips(multiClip, s).map((it) => it.id), s);
    ctx.commands.updateCaptions(patch);
    return result;
  }
  for (const sel of rawSources) {
    const e = sel && typeof sel === 'object' ? selectorToEntry(sel as Record<string, unknown>, s) : { error: `bad source: ${JSON.stringify(sel)}` };
    if ('error' in e) return e;
    entries.push(e);
  }
  const normalized = normalizeCaptionSourceEntries(entries);
  const patch: Partial<CaptionsData> = { sourceEntries: normalized, sources: undefined, sourceMode: 'item' };
  ctx.commands.updateCaptions(patch);
  return {
    ok: true, sources: normalized.map((e, i) => entryRow(e, i, s)),
    wordCount: resolveCaptionWords({ ...c, ...patch }, s.items, s.fps).length,
    note: 'auto-stack:列表第一个渲染在最上。',
  };
}

/** source_add — append one source ({source:{...}}) to the existing scope. */
export function sourceAdd(json: Record<string, unknown>, c: CaptionsData, ctx: AgentContext, s: TimelineState): Result {
  const sel = json.source && typeof json.source === 'object' ? (json.source as Record<string, unknown>) : json;
  const clips = trackClips(sel, s);
  if (clips.length > 1) {
    if (c.sourceEntries?.length || hasLaneFields(sel)) return { error: `source_add: track ${str(sel.trackId) || str(sel.track)} ${MULTI_CLIP_TRACK}` };
    const current = c.sources?.length ? c.sources : c.sourceItemId ? [c.sourceItemId] : [];
    const ids = [...current, ...clips.map((it) => it.id).filter((id) => !current.includes(id))];
    const { patch, result } = mergedTrackPatch(c, ids, s);
    ctx.commands.updateCaptions(patch);
    return result;
  }
  const e = selectorToEntry(sel, s);
  if ('error' in e) return { error: `source_add: ${e.error}` };
  const cur = ensureEntries(c, s);
  // The same item+variant is already in scope → idempotent without duplication
  if (cur.some((x) => x.itemId === e.itemId && (x.variant?.languageCode ?? '') === (e.variant?.languageCode ?? ''))) {
    return { ok: true, sources: cur.map((x, i) => entryRow(x, i, s)), note: 'already in scope (idempotent)' };
  }
  let next = normalizeCaptionSourceEntries([...cur, e]);
  if (e.trackOrder !== undefined) next = moveCaptionSourceEntry(next, e.id, e.trackOrder);
  ctx.commands.updateCaptions({ sourceEntries: next, sources: undefined, sourceMode: 'item' });
  return { ok: true, sources: next.map((x, i) => entryRow(x, i, s)) };
}

/** source_remove — drop one source by top-level selector (index/trackId/itemId/…). */
export function sourceRemove(json: Record<string, unknown>, c: CaptionsData, ctx: AgentContext, s: TimelineState): Result {
  const cur = ensureEntries(c, s);
  if (!cur.length) return { error: 'no multi-source scope to remove from' };
  const m = matchEntries(cur, json, s);
  if ('error' in (m as object)) return m as Result;
  const drop = new Set(m as number[]);
  const next = normalizeCaptionSourceEntries(cur.filter((_, i) => !drop.has(i)));
  // Return to single source mode when deleting the last one.
  ctx.commands.updateCaptions({ sourceEntries: next.length ? next : undefined, sources: undefined, sourceMode: 'item' });
  return { ok: true, sources: next.length ? next.map((x, i) => entryRow(x, i, s)) : null };
}

/** language_mode — canonical caption language switch (original / translation / bilingual). */
export async function languageMode(json: Record<string, unknown>, c: CaptionsData, ctx: AgentContext, s: TimelineState): Promise<Result> {
  const mode = str(json.mode) || 'original';
  const lang = str(json.languageCode) || str(json.lang);
  if (mode === 'original') {
    ctx.commands.updateCaptions({ captionVariantId: undefined, bilingual: false, translation: undefined, translationLang: undefined });
    return { ok: true, mode: 'original' };
  }
  if (mode === 'translation') {
    if (!lang) return { error: 'translation mode needs languageCode (the target language)' };
    const it = c.sourceItemId ? s.items.find((x) => x.id === c.sourceItemId) : firstTranscribedOnTrack(s, 'A1');
    const v = it?.variants ? findVariantByLang(it.variants, lang, 'translation') : undefined;
    if (!v) return { error: `no "${lang}" transcript variant on the caption source; run manage_transcript translation_ensure first` };
    ctx.commands.updateCaptions({ captionVariantId: v.id, bilingual: false, translation: undefined });
    return { ok: true, mode: 'translation', languageCode: v.lang, note: 'main caption line now shows the translation variant (source timing preserved).' };
  }
  if (mode === 'bilingual') return bilingual(json, c, ctx, s, lang);
  return { error: `unknown language_mode "${mode}" (expected original|translation|bilingual)` };
}

/** bilingual — original + a translated 2nd line (action=bilingual / language_mode bilingual). */
export async function bilingual(json: Record<string, unknown>, c: CaptionsData, ctx: AgentContext, s: TimelineState, langArg?: string): Promise<Result> {
  const lang = langArg ?? (str(json.languageCode) || str(json.lang));
  if (!lang) return { error: 'bilingual needs languageCode (the language to translate INTO)' };
  try {
    const { cues, fingerprint, sources } = await buildTranslation(c, s.items, s.fps, lang);
    ctx.commands.updateCaptions({
      translation: cues, translationLang: lang, bilingual: true,
      translationFingerprint: fingerprint,
    });
    const primary = str(json.primary) || 'original';
    const reviewLines = sources && await reviewTranslations(sources, cues.map(cue => cue.text), lang);
    return {
      ...(reviewLines?.length ? { reviewLines, reviewNote: 'Check these 1-based subtitle lines for translation differences.' } : {}),
      ok: true, mode: 'bilingual', languageCode: lang, lines: cues.length,
      ...(primary === 'translation' ? { note: 'this build always stacks the original on top; primary:"translation" ordering not modeled.' } : {}),
    };
  } catch (e) {
    return { error: `translation failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}
