import assert from 'node:assert/strict';
import { normalizationInfo, normalizeReason, resolveStreamPlan, type ProbeMeta } from './media-normalization.ts';

const largeVfr: ProbeMeta = {
  width: 1920,
  height: 1080,
  duration: 60,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasAudio: true,
  sourceBitrate: 20_000_000,
  size: 2 * 1024 ** 3,
  avgFrameRate: 29.97,
  nominalFrameRate: 30,
  variableFrameRate: true,
};

assert.match(
  normalizeReason(largeVfr, 10_000_000, false, false) ?? '',
  /variable frame rate/,
  'large VFR sources must retain the CFR compatibility path',
);
assert.match(normalizeReason(largeVfr, 10_000_000, true, false) ?? '', /constant frame rate conversion requested/,
  'forcing CFR reports the explicit conversion reason');

const pcmMaster: ProbeMeta = {
  ...largeVfr, width: 3840, height: 2160, audioCodec: 'pcm_s24le',
  avgFrameRate: 30000 / 1001, nominalFrameRate: 30000 / 1001, variableFrameRate: false,
};
const reason = normalizeReason(pcmMaster, 20_000_000, false, false);
assert.match(reason!, /audio codec pcm_s24le/);
const streamPlan = resolveStreamPlan(pcmMaster, false, false);
assert.deepEqual(streamPlan, { transcodeVideo: false, transcodeAudio: true });
const info = normalizationInfo(pcmMaster, reason, streamPlan, 20_000_000);
assert.equal(info.mode, 'audio-transcode');
assert.equal(info.sourceBytes, pcmMaster.size);
assert.ok(info.estimatedAdditionalBytes >= pcmMaster.size,
  'stream-copying video still requires approximately a whole additional master');
const compatible = { ...pcmMaster, audioCodec: 'aac' };
assert.equal(normalizeReason(compatible, 20_000_000, false, false), null, '4K alone does not request optimization');
assert.equal(normalizationInfo(compatible, null, streamPlan, 20_000_000).estimatedAdditionalBytes, 0);
assert.equal(normalizeReason(compatible, 20_000_000, true, false), 'constant frame rate conversion requested');

console.log('media normalization reason verification passed');
