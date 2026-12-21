// Runnable: `npx tsx src/generate/media-export.geometry.check.ts`
import assert from 'node:assert';
import { applyExportGeometry } from './media-export';
import type { TimelineState } from '../editor/types';

const base: TimelineState = {
  fps: 30, width: 1920, height: 1080, items: [], selectedId: null,
};

const r720 = applyExportGeometry(base, { resolution: '720p' });
assert.strictEqual(r720.height, 720);
assert.strictEqual(r720.width, 1280);

const r480 = applyExportGeometry(base, { resolution: '480p' });
assert.strictEqual(r480.height, 480);
assert.ok(Math.abs(r480.width / r480.height - 16 / 9) < 0.02);

assert.strictEqual(r480.fps, base.fps);

const both = applyExportGeometry({ ...base, width: 1080, height: 1920 }, { resolution: '720p' });
assert.strictEqual(both.height, 720);
assert.strictEqual(both.fps, base.fps);
// portrait 9:16
assert.ok(both.width < both.height);

console.log('media-export.geometry.check: ok');
