import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FONT_CATALOG, resolveCanonicalFamily } from '../src/fonts/googleFontCatalog.ts';
import { findLocalFont } from '../src/fonts/localFonts.ts';
import { bundledSkillSources } from './agent-skill-sources.ts';

const file = (path: string) => readFileSync(path, 'utf8');
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const root = resolve(process.argv[2] ?? 'assets');
const font = (path: string) => join(root, 'fonts', path);
const legal = (path: string) => join(root, 'legal', path);
const families = JSON.parse(file(font('display-sources.json')));
assert.equal(families.length, 5);
for (const entry of families) {
  assert.equal(digest(font(entry.woff2)), entry.woff2Sha256);
  assert.equal(digest(font(entry.license)), entry.licenseSha256);
  assert.match(file(font(entry.license)), /Copyright[\s\S]+SIL Open Font License/);
  assert.equal(resolveCanonicalFamily(entry.legacyFamily), entry.family);
  const local = findLocalFont(entry.family);
  assert.equal(local?.files?.[400], '/fonts/' + entry.woff2);
  for (const name of local?.legacyFamilies ?? []) assert.equal(findLocalFont(name), local);
  assert.deepEqual(FONT_CATALOG.filter((f) => f.family === entry.family).map((f) => f.source), ['bundled']);
}
assert.equal(readdirSync(font('')).some((name) => /^(pangmen-|huxiaobo-)/i.test(name)), false);
const previews = join(root, 'voice-samples');
assert.ok(!existsSync(previews) || readdirSync(previews).every((name) => !/\.mp3$/i.test(name)));

const source = bundledSkillSources('src/agent/skills');
assert.match(source, /GPL-3.0-only/);
assert.equal(source.match(/^===== [^/]+\/SKILL.md =====$/gm)?.length, 15);
assert.ok(source.includes(file('src/agent/skills/voice/references/voices.md')));
assert.ok(!source.includes('===== video-thumbnail-generator/'));
if (process.argv[2]) assert.equal(file(legal('agent-skills.txt')), source);

const notice = file(legal('NOTICE.md'));
for (const [name, license] of [['remotion', 'Remotion-License.md'], ['@github/copilot', 'Copilot-CLI-License.md']] as const) {
  const dependency = 'node_modules/' + name + '/';
  assert.ok(notice.includes(JSON.parse(file(dependency + 'package.json')).version));
  assert.equal(file(legal(license)), file(dependency + 'LICENSE.md'));
}
assert.equal(file(legal('COPYING.AGPL-3.0.txt')), file('LICENSE'));
assert.match(file(legal('COPYING.GPL-3.0.txt')), /Version 3, 29 June 2007/);
assert.match(file(legal('COPYING.GPL-2.0.txt')), /Version 2, June 1991/);
assert.match(file(legal('COPYING.LGPL-2.1.txt')), /Version 2.1, February 1999/);
assert.match(file(legal('FFmpeg-License.md')), /--enable-nonfree/);
console.log('Redistribution verification passed for ' + root);
