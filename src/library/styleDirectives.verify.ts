import assert from 'node:assert/strict';
import { VIDEO_STYLES } from './videoStyleCatalog';
import { STYLE_DIRECTIVES, getStyleDirective, verifyStyleDirectives } from './styleDirectives';
verifyStyleDirectives();
assert.equal(VIDEO_STYLES.length, 99);
assert.equal(STYLE_DIRECTIVES.length, 99);
assert.equal(new Set(STYLE_DIRECTIVES.map((style) => style.id)).size, 99);
for (const style of VIDEO_STYLES) {
  const guide = getStyleDirective(style.id);
  assert.equal(guide.name, style.name);
  assert.ok(guide.agentPrompt.includes(style.look));
  assert.ok(guide.agentPrompt.includes(style.id));
  assert.ok(guide.medium.length > 20 && guide.surface.length > 20 && guide.motion.length > 10);
  assert.equal(guide.checks.length, 3);
}
assert.throws(() => getStyleDirective('unknown-style'), /Unknown 99 Style/);
console.log('all 99 authored playbooks verified');
