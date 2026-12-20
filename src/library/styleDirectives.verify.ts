import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { VIDEO_STYLES } from './videoStyleCatalog';
import { STYLE_DIRECTIVES, getStyleDirective, verifyStyleDirectives } from './styleDirectives';
verifyStyleDirectives();
assert.equal(VIDEO_STYLES.length, 99);
assert.equal(STYLE_DIRECTIVES.length, 99);
assert.equal(new Set(STYLE_DIRECTIVES.map((style) => style.id)).size, 99);
const root = join(process.cwd(), 'style-library');
assert.equal(readdirSync(root).filter((name) => existsSync(join(root, name, 'STYLE.md'))).length, 99);
for (const style of VIDEO_STYLES) {
  const guide = getStyleDirective(style.id);
  assert.equal(guide.name, style.name);
  assert.ok(guide.agentPrompt.includes(guide.name));
  assert.ok(guide.agentPrompt.includes(guide.id));
  assert.ok(guide.medium.length > 20 && guide.surface.length > 20 && guide.motion.length > 10);
  assert.equal(guide.checks.length, 3);
  const document = readFileSync(join(root, style.id, 'STYLE.md'), 'utf8');
  const demoDocument = readFileSync(join(root, style.id, 'DEMO.md'), 'utf8');
  const demoFrame = readFileSync(join(root, style.id, 'DEMO.svg'), 'utf8');
  assert.ok(document.includes(style.look), 'missing identity: ' + style.id);
  assert.ok(document.includes(guide.medium), 'missing medium: ' + style.id);
  assert.ok(document.includes(guide.motion), 'missing motion: ' + style.id);
  assert.ok(demoDocument.includes(style.name) && demoDocument.includes('DEMO.svg'), 'missing demo manifest: ' + style.id);
  assert.ok(demoFrame.startsWith('<svg') && demoFrame.length > 1000, 'missing rendered demo frame: ' + style.id);
}
assert.throws(() => getStyleDirective('unknown-style'), /Unknown 99 Style/);
console.log('all 99 per-style STYLE.md guides verified');
