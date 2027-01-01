import { runProjectMigrations } from '../../persist/migrations';
import { loadRecentTemplateIds } from '../../persist/sessionPrefs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { prepareTemplate, getCompiledTemplate, type MgItem } from '../../template-host';
import { canonicalTemplateId, canonicalDesignId, upgradeMotionReference } from '../../editor/legacy-builtins';
import prior from '../../editor/legacy-builtins.json';
import { DESIGN_STYLE_PRESETS, findPreset } from '../../editor/design-presets';
import { StudioMotion } from './StudioMotion';

type Entry = MgItem & {
  id: string;
  code: string;
  thumb: string;
  durationInFrames: number;
  propSchema: { key: string }[];
};
const entries: Entry[] = JSON.parse(
  readFileSync(new URL('../../../assets/templates/openchatcut-templates.json', import.meta.url), 'utf8'),
);
assert.equal(entries.length, 211);
const active = new Set(entries.map((t) => t.id));
assert.equal(active.size, 211);
const variants = new Set<number>();
const distinct = new Set<string>();
let changedControls = 0;
function alternate(key: string, value: unknown): unknown {
  if (key === 'theme') return 'dark';
  if (key === 'fontSize') return 23;
  if (typeof value === 'boolean') return !value;
  if (typeof value === 'number') return value + 33;
  const text = String(value);
  if (/^(#|rgba?)/.test(text)) return '#337766';
  if (/^(true|false)$/.test(text)) return String(text === 'false');
  return /^[0-9.]+$/.test(text) ? '85' : '88';
}
for (const t of entries) {
  assert.match(t.id, /^occ-[a-z0-9-]+$/);
  assert.equal(t.thumb, '/thumbnails/' + t.id + '.jpg');
  const bytes = readFileSync(new URL('../../../assets' + t.thumb, import.meta.url));
  assert.equal(bytes.readUInt16BE(0), 0xffd8);
  assert.ok(bytes.length > 800);
  for (const { key } of t.propSchema) assert.ok(Object.hasOwn(t.props, key), t.id + ' missing ' + key);
  const match = t.code.match(
    /^const MotionClip = \(\{item\}\) => <StudioMotion item=\{item\} variant=\{(\d+)\} frame=\{useCurrentFrame\(\)\} \/>;$/,
  );
  assert.ok(match, t.id);
  const variant = Number(match[1]);
  assert.ok(variant >= 0 && variant < 211);
  variants.add(variant);
  const component = await prepareTemplate(t.code);
  assert.equal(getCompiledTemplate(t.code), component);
  const at = (frame: number) =>
    renderToStaticMarkup(createElement(StudioMotion, { item: t, variant, frame }));
  const still = Math.min(variant === 137 ? 258 : 57, t.durationInFrames - 1);
  // Replace only the clock hook outside a Remotion composition. Exercise the
  // actual injected global and JSX compiler against the native render path.
  const sampled = await prepareTemplate(t.code.replace('useCurrentFrame()', String(still)));
  const html = renderToStaticMarkup(createElement(sampled, { item: t }));
  assert.equal(html, at(still), t.id);
  assert.doesNotMatch(html, /NaN|Infinity|undefined|data:image\/|https?:\/\/(?!www.w3.org)/i, t.id);
  assert.ok(
    html.includes('<svg') || html.replace(/<[^>]*>/g, '').trim().length > 0,
    t.id + ' has no content',
  );
  assert.notEqual(at(1), html, t.id + ' has no animation');
  for (const frame of [0, 12, t.durationInFrames - 1])
    assert.doesNotMatch(at(frame), /NaN|Infinity|undefined/, t.id);
  // Catch inert controls even when the default thumbnail looks correct.
  // Images use Remotion's asynchronous loading inside a real composition.
  const frames = [6, 50, 88];
  const original = frames.map(at);
  for (const [key, value] of Object.entries(t.props)) {
    if (/image|src|url|Img$/i.test(key)) continue;
    if (key === 'backgroundColor' && t.props.transparentBackground === true) continue;
    const item = { ...t, props: { ...t.props, [key]: alternate(key, value) } };
    const changed = frames.some(
      (frame, i) =>
        renderToStaticMarkup(createElement(StudioMotion, { item, variant, frame })) !== original[i],
    );
    assert.ok(changed, t.id + ' inert control ' + key);
    changedControls++;
  }
  distinct.add(html);
}
assert.ok(changedControls > 2100);
console.log('Controls with distinct rendered output:', changedControls);
assert.equal(variants.size, entries.length);
assert.equal(distinct.size, entries.length);
assert.equal(DESIGN_STYLE_PRESETS.length, 24);
assert.equal(Object.keys(prior).length, 235);
assert.equal(new Set(Object.values(prior)).size, 235);
const previousTemplates: string[] = [];
for (const [key, next] of Object.entries(prior)) {
  const hex = [...key]
    .reduce((a, c) => a * BigInt(36) + BigInt(parseInt(c, 36)), BigInt(0))
    .toString(16)
    .padStart(32, '0');
  const id = hex.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
  if (next.startsWith('palette-')) {
    assert.equal(canonicalTemplateId(id), id);
    assert.equal(canonicalDesignId(id), next);
    assert.equal(findPreset(id)?.id, next);
  } else {
    previousTemplates.push(id);
    assert.ok(active.has(next));
    assert.equal(canonicalDesignId(id), id);
    assert.equal(canonicalTemplateId(id.toUpperCase()), next);
    const item = {
      kind: 'motion-graphic',
      templateId: id,
      code: 'user snapshot',
      props: { text: '自定义字幕' },
    };
    const upgraded = upgradeMotionReference(item, new Set());
    assert.deepEqual(upgraded, { ...item, templateId: next });
    assert.equal(upgradeMotionReference(upgraded, new Set()), upgraded);
    assert.equal(upgradeMotionReference(item, new Set([id])), item);
  }
}
for (const custom of ['custom', 'occ-custom', '', 'ffffffff-ffff-ffff-ffff-ffffffffffff'])
  assert.equal(canonicalTemplateId(custom), custom);
console.log(
  'Studio catalog passed: 211 distinct motion renders, previews, compiled wrappers and 235 compatibility entries.',
);

// Import real document structure. Save/reload must retain the user's exact
// template body even when the corresponding library entry has changed.
const saved = JSON.parse(
  readFileSync(new URL('../../persist/migrations/fixtures/project-v3.json', import.meta.url), 'utf8'),
);
const timeline = saved.timelines[0];
timeline.items = previousTemplates.map((templateId, i) => ({
  id: 'clip-' + i,
  kind: 'motion-graphic',
  name: 'Saved title',
  templateId,
  track: timeline.trackOrder[0],
  startFrame: i * 90,
  durationInFrames: 90,
  code: 'const Custom' + i + ' = ({item}) => <div>{item.props.caption}</div>;',
  props: { caption: '我的工程 ' + i },
  width: 1920,
  height: 1080,
}));
const restored = runProjectMigrations(saved);
assert.ok(restored);
const roundtrip = runProjectMigrations(JSON.parse(JSON.stringify(restored.doc)));
assert.ok(roundtrip);
const clips = roundtrip.doc.timelines[0].items;
assert.equal(clips.length, 211);
for (const [i, clip] of clips.entries()) {
  const initial = timeline.items[i];
  assert.equal(clip.templateId, canonicalTemplateId(initial.templateId));
  assert.equal(clip.code, initial.code);
  assert.deepEqual(clip.props, initial.props);
}
const customId = 'user-supplied';
const savedStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
try {
  const id = previousTemplates[0];
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) =>
        k === 'cc.recentTemplates' ? JSON.stringify([id, canonicalTemplateId(id), customId]) : null,
    },
  });
  assert.deepEqual(loadRecentTemplateIds(), [canonicalTemplateId(id), customId]);
} finally {
  if (savedStorage) Object.defineProperty(globalThis, 'localStorage', savedStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
}
console.log('Project import, second open and recent item compatibility passed.');
