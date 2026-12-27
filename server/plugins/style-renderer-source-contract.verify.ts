
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { VIDEO_STYLES, VIDEO_STYLE_GROUPS } from '../../src/library/videoStyleCatalog.ts';

const root = process.cwd();
const allowed = new Set(['original-99', 'motion-pack', 'open-video-harness', 'animation-styles', 'art-motion']);
const counts = new Map<string, number>();
for (const style of VIDEO_STYLES as any[]) {
  const group = String(style.sourceGroup ?? 'original-99');
  assert.ok(allowed.has(group), style.id + ': unknown source group ' + group);
  counts.set(group, (counts.get(group) ?? 0) + 1);
  if (group !== 'original-99') {
    assert.ok(style.sourceDetails, style.id + ': missing sourceDetails');
    assert.ok(style.sourceRepositoryPath, style.id + ': missing sourceRepositoryPath');
  }
}
assert.equal(VIDEO_STYLES.length, 226);
for (const group of VIDEO_STYLE_GROUPS as any[]) {
  assert.equal(counts.get(group.id) ?? 0, group.count, group.id + ': catalog count mismatch');
}
const required: Record<string, string> = {
  'art-motion': 'scripts/engine/render.py',
  'open-video-harness': 'tools/swatch_render.py',
  'animation-styles': 'src/catalog.ts',
  'motion-pack': 'tools/mp.mjs',
};
for (const [group, file] of Object.entries(required)) {
  await access(join(root, 'vendor/style-packs', group, file));
}
const route = await readFile(join(root, 'server/plugins/local-video-generation.ts'), 'utf8');
assert.match(route, /Source style renderer failed/);
assert.doesNotMatch(route, /OpenChatCut CPU style fallback/);
assert.doesNotMatch(route, /Motion Pack requires a GPU renderer/);
console.log(JSON.stringify({ ok: true, styles: VIDEO_STYLES.length, counts: Object.fromEntries(counts), sourcePacks: Object.keys(required) }));
