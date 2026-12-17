import assert from 'node:assert/strict';
import {
  IncompleteGenerationResultError,
  generationResultCheckpoint,
  setGenerationResultUrlAt,
  requireGenerationResultUrls,
} from './generation-jobs.ts';
import {
  hailuoRequestBody, isMinimaxSubjectModel, validateMinimaxVideoMode,
} from './minimax-video.ts';
import {
  expectedVideoResultCount,
  hailuoApiResolution, klingPrompt, normalizeVideoGenerationRequest, seedanceApiResolution, seedanceRequestBody,
  validateVideoRequest,
} from './video.ts';

assert.equal(hailuoApiResolution(undefined), '768P');
assert.equal(hailuoApiResolution('720p'), '768P');
assert.equal(hailuoApiResolution('1080p'), '1080P');
assert.equal(hailuoApiResolution('512p'), '512P');

// T2V
const t2v = validateVideoRequest({ model: 'hailuo', prompt: 'a cat walks', durationSeconds: 6 });
assert.equal(t2v.durationSeconds, 6);
assert.equal(t2v.model, 'hailuo');

// I2V first frame
const i2v = validateVideoRequest({
  model: 'hailuo',
  prompt: 'the still comes alive',
  durationSeconds: 10,
  resolution: '720p',
  firstFramePath: '/media/uploads/a.jpg',
});
assert.equal(i2v.firstFramePath, '/media/uploads/a.jpg');
assert.equal(i2v.durationSeconds, 10);

// first + last frame
const fl = validateVideoRequest({
  model: 'hailuo',
  prompt: 'morph between frames',
  durationSeconds: 6,
  resolution: '1080p',
  firstFramePath: '/media/uploads/a.jpg',
  lastFramePath: '/media/uploads/b.jpg',
});
assert.equal(fl.lastFramePath, '/media/uploads/b.jpg');

// 1080p + 10s rejected (official matrix)
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'x', durationSeconds: 10, resolution: '1080p' }),
  /1080p only supports durationSeconds 6/,
);

// last without first
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'x', lastFramePath: '/media/uploads/b.jpg' }),
  /lastFrame requires firstFrame/,
);

// multi-ref still rejected
assert.throws(
  () => validateVideoRequest({
    model: 'hailuo',
    prompt: 'x',
    firstFramePath: '/media/uploads/a.jpg',
    refImagePaths: ['/media/uploads/c.jpg'],
  }),
  /does not support refImages/,
);

// kling multi-shot still blocked on hailuo path
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'x', shotType: 'customize' }),
  /kling only/,
);

// seedance smoke + 1080p allowed
const seed = validateVideoRequest({ model: 'seedance2', prompt: 'wide shot', durationSeconds: 5 });
assert.equal(seed.model, 'seedance2');
const seedMin = validateVideoRequest({ model: 'seedance2', prompt: 'short shot', durationSeconds: 2 });
assert.equal(seedMin.durationSeconds, 2);
const seedHd = validateVideoRequest({
  model: 'seedance2',
  prompt: 'wide shot',
  durationSeconds: 8,
  resolution: '1080p',
});
assert.equal(seedHd.resolution, '1080p');
const seedLd = validateVideoRequest({
  model: 'seedance2',
  prompt: 'draft',
  durationSeconds: 5,
  resolution: '480p',
});
assert.equal(seedLd.resolution, '480p');
assert.equal(seedanceApiResolution(undefined), '720p');
assert.equal(seedanceApiResolution('480p'), '480p');
const seed4k = validateVideoRequest({
  model: 'seedance2',
  prompt: 'hero final',
  durationSeconds: 6,
  resolution: '4k',
});
assert.equal(seed4k.resolution, '4k');
assert.equal(seedanceApiResolution('4k'), '4k');
const seedControls = validateVideoRequest({
  model: 'seedance2', prompt: 'controlled shot', generateAudio: false, seed: 42,
  cameraFixed: true, watermark: true, returnLastFrame: true,
  executionExpiresAfter: 3600, priority: 9,
});
assert.equal(seedControls.generateAudio, false);
assert.equal(seedControls.returnLastFrame, true);
const seedBody = seedanceRequestBody(seedControls, 'seedance-2-0', [{ type: 'text', text: 'controlled shot' }]);
assert.equal(seedBody.generate_audio, false);
assert.equal(seedBody.seed, 42);
assert.equal(seedBody.camera_fixed, true);
assert.equal(seedBody.return_last_frame, true);
assert.equal(seedBody.execution_expires_after, 3600);
assert.equal(seedBody.priority, 9);
assert.equal(expectedVideoResultCount(seed), 1);
assert.equal(expectedVideoResultCount(seedControls), 2);
assert.equal(expectedVideoResultCount({ model: 'kling' }), 1);

// byteplus (BytePlus ModelArk) is the same Ark Seedance API/limits as seedance2.
const byteplus = validateVideoRequest({ model: 'byteplus', prompt: 'wide shot', durationSeconds: 5 });
assert.equal(byteplus.model, 'byteplus');
const byteplusControls = validateVideoRequest({
  model: 'byteplus', prompt: 'controlled shot', generateAudio: false, seed: 42, returnLastFrame: true,
});
assert.equal(expectedVideoResultCount(byteplus), 1);
assert.equal(expectedVideoResultCount(byteplusControls), 2);
assert.throws(
  () => validateVideoRequest({ model: 'byteplus', prompt: 'x', durationSeconds: 20 }),
  /byteplus durationSeconds must be between 2 and 15/,
);
assert.deepEqual(generationResultCheckpoint([], 2), { urls: [], complete: false });
assert.deepEqual(
  generationResultCheckpoint(['https://cdn/video.mp4'], 2, 'seedance-task'),
  { urls: ['https://cdn/video.mp4'], complete: false },
);
assert.deepEqual(
  generationResultCheckpoint(['https://cdn/video.mp4', 'https://cdn/last.jpg'], 2, 'seedance-task'),
  { urls: ['https://cdn/video.mp4', 'https://cdn/last.jpg'], complete: true },
);
assert.throws(
  () => generationResultCheckpoint(['https://cdn/video.mp4'], 2),
  (error) => error instanceof IncompleteGenerationResultError
    && error.code === 'generation_result_incomplete'
    && error.retryable,
);
let refreshedSeedanceUrls = setGenerationResultUrlAt(
  ['https://cdn/old-video.mp4'],
  0,
  'https://cdn/new-video.mp4',
);
refreshedSeedanceUrls = setGenerationResultUrlAt(
  refreshedSeedanceUrls,
  1,
  'https://cdn/new-last.jpg',
);
assert.deepEqual(
  requireGenerationResultUrls(refreshedSeedanceUrls, 2),
  ['https://cdn/new-video.mp4', 'https://cdn/new-last.jpg'],
  'an authoritative provider query must replace a stale signed video URL by result index',
);
assert.deepEqual(
  setGenerationResultUrlAt(refreshedSeedanceUrls, 1, 'https://cdn/new-last.jpg'),
  refreshedSeedanceUrls,
  'repeating the same indexed resume checkpoint must be idempotent',
);
assert.deepEqual(
  generationResultCheckpoint(['https://cdn/single.mp4', 'https://cdn/single.mp4'], 1),
  { urls: ['https://cdn/single.mp4'], complete: true },
  'single-result providers must remain complete after URL de-duplication',
);
assert.throws(
  () => validateVideoRequest({ model: 'seedance2', prompt: 'x', executionExpiresAfter: 3599 }),
  /executionExpiresAfter/,
);
assert.throws(
  () => validateVideoRequest({ model: 'kling', prompt: 'x', seed: 1 }),
  /supported by seedance2\/byteplus only/,
);
const hailuoDraft = validateVideoRequest({
  model: 'hailuo', prompt: 'draft', durationSeconds: 10, resolution: '512p', firstFramePath: '/media/uploads/a.jpg',
});
assert.equal(hailuoDraft.resolution, '512p');
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'draft', durationSeconds: 10, resolution: '512p' }),
  /512p is supported for image-to-video only/,
);
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'draft', ratio: '16:9' }),
  /does not accept ratio/,
);
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'x', durationSeconds: 6, resolution: '480p' }),
  /hailuo resolution must be 512p, 720p, or 1080p/,
);
assert.throws(
  () => validateVideoRequest({ model: 'hailuo', prompt: 'x', durationSeconds: 6, resolution: '4k' }),
  /hailuo resolution must be 512p, 720p, or 1080p/,
);

// hailuo optimizer flags
const hailuoLit = validateVideoRequest({
  model: 'hailuo',
  prompt: 'literal [Push in]',
  durationSeconds: 6,
  promptOptimizer: false,
});
assert.equal(hailuoLit.promptOptimizer, false);
const hailuoFast = validateVideoRequest({
  model: 'hailuo',
  prompt: 'fast',
  durationSeconds: 6,
  fastPretreatment: true,
});
assert.equal(hailuoFast.fastPretreatment, true);
assert.throws(
  () => validateVideoRequest({
    model: 'hailuo',
    prompt: 'x',
    durationSeconds: 6,
    promptOptimizer: false,
    fastPretreatment: true,
  }),
  /fastPretreatment requires promptOptimizer/,
);
assert.throws(
  () => validateVideoRequest({ model: 'seedance2', prompt: 'x', durationSeconds: 5, promptOptimizer: true }),
  /promptOptimizer\/fastPretreatment are supported by hailuo only/,
);

// kling: one ref video + image limit 4
const klingVid = validateVideoRequest({
  model: 'kling',
  prompt: 'Follow @Video1 camera; @Image1 character walks.',
  durationSeconds: 5,
  firstFramePath: '/media/uploads/a.jpg',
  refImagePaths: ['/media/uploads/b.jpg'],
  refVideoPaths: ['/media/uploads/c.mp4'],
});
assert.equal(klingVid.refVideoPaths.length, 1);
assert.throws(
  () => validateVideoRequest({
    model: 'kling',
    prompt: 'x',
    durationSeconds: 5,
    refVideoPaths: ['/media/uploads/a.mp4', '/media/uploads/b.mp4'],
  }),
  /at most 1 reference video/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'kling',
    prompt: 'x',
    durationSeconds: 5,
    firstFramePath: '/media/uploads/1.jpg',
    refImagePaths: ['/media/uploads/2.jpg', '/media/uploads/3.jpg', '/media/uploads/4.jpg', '/media/uploads/5.jpg'],
    refVideoPaths: ['/media/uploads/c.mp4'],
  }),
  /at most 4 images/,
);

// kling base edit mode
const klingBase = validateVideoRequest({
  model: 'kling',
  prompt: 'Replace the scarf in @Video1 with red; keep camera.',
  durationSeconds: 5,
  refVideoPaths: ['/media/uploads/c.mp4'],
  refVideoMode: 'base',
});
assert.equal(klingBase.refVideoMode, 'base');
assert.throws(
  () => validateVideoRequest({ model: 'kling', prompt: 'x', durationSeconds: 5, refVideoMode: 'base' }),
  /refVideoMode requires refVideos/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'kling', prompt: 'x', durationSeconds: 5,
    refVideoPaths: ['/media/uploads/c.mp4'], refVideoMode: 'invalid' as never,
  }),
  /refVideoMode must be feature or base/,
);
assert.throws(
  () => validateVideoRequest({ model: 'seedance2', prompt: 'x', durationSeconds: 5, refVideoMode: 'feature' }),
  /refVideoMode is supported by kling only/,
);

assert.equal(klingPrompt('@Image1 and @Video1 then @图片2'), '<<<image_1>>> and <<<video_1>>> then <<<image_2>>>');
assert.equal(isMinimaxSubjectModel('S2V-01'), true);
assert.equal(isMinimaxSubjectModel('MiniMax-Hailuo-02'), false);

const subject = validateVideoRequest({ model: 'hailuo', prompt: 'wave', firstFramePath: '/media/uploads/subject.jpg' });
const subjectBody = hailuoRequestBody(subject, 'S2V-01', 'data:image/jpeg;base64,abc');
assert.equal(subjectBody.model, 'S2V-01');
assert.equal(subjectBody.duration, undefined);
assert.equal(subjectBody.resolution, undefined);
assert.equal(subjectBody.fast_pretreatment, undefined);
assert.deepEqual(subjectBody.subject_reference, [{ type: 'character', image: ['data:image/jpeg;base64,abc'] }]);
const subjectDuration = validateVideoRequest({
  model: 'hailuo', prompt: 'wave', firstFramePath: '/media/uploads/subject.jpg', durationSeconds: 6,
});
assert.throws(() => validateMinimaxVideoMode(subjectDuration, 'S2V-01'), /does not accept durationSeconds or resolution/);
assert.throws(() => validateMinimaxVideoMode(t2v, 'MiniMax-Hailuo-2.3-Fast'), /image-to-video only/);
assert.throws(() => validateMinimaxVideoMode(fl, 'MiniMax-Hailuo-2.3'), /requires MiniMax-Hailuo-02/);
const flBody = hailuoRequestBody(fl, 'MiniMax-Hailuo-02', 'data:image/jpeg;base64,a', 'data:image/jpeg;base64,b');
assert.equal(flBody.resolution, '1080P');
assert.equal(flBody.last_frame_image, 'data:image/jpeg;base64,b');

// A model id newer than the family list stays reachable (#136): it gets the
// current-generation request shape rather than a local rejection, and MiniMax
// decides. Constraints for models we HAVE categorized still fire.
const nextGen = 'MiniMax-Hailuo-9.9';
assert.equal(validateMinimaxVideoMode(t2v, nextGen), 'unknown');
const nextGenBody = hailuoRequestBody(t2v, nextGen);
assert.equal(nextGenBody.model, nextGen);
assert.equal(nextGenBody.duration, 6);
assert.equal(nextGenBody.resolution, '768P');
assert.equal(validateMinimaxVideoMode(fl, nextGen), 'unknown');
assert.equal(hailuoRequestBody({ ...fl, resolution: '512p' }, nextGen, 'data:image/jpeg;base64,a', 'data:image/jpeg;base64,b').resolution, '512P');
assert.equal(validateMinimaxVideoMode(fl, 'MiniMax-Hailuo-02'), 'hailuo02');
assert.throws(() => validateMinimaxVideoMode(fl, 'MiniMax-Hailuo-2.3'), /requires MiniMax-Hailuo-02/);
assert.throws(() => validateMinimaxVideoMode(t2v, 'S2V-01'), /requires firstFrame/);

const grok = validateVideoRequest({ model: 'grok-imagine-video', prompt: 'a cat on a windowsill', durationSeconds: 10, ratio: '9:16', resolution: '720p' });
assert.equal(grok.model, 'grok-imagine-video');
assert.equal(grok.durationSeconds, 10);
assert.equal(grok.ratio, '9:16');
assert.equal(grok.resolution, '720p');
assert.throws(
  () => validateVideoRequest({ model: 'grok-imagine-video', prompt: 'x', durationSeconds: 20 }),
  /durationSeconds must be between 1 and 15/,
);
assert.throws(
  () => validateVideoRequest({ model: 'grok-imagine-video', prompt: 'x', ratio: '21:9' }),
  /does not support ratio/,
);
assert.throws(
  () => validateVideoRequest({ model: 'grok-imagine-video', prompt: 'x', firstFramePath: '/media/uploads/a.jpg' }),
  /text-to-video only/,
);
assert.throws(
  () => validateVideoRequest({ model: 'grok-imagine-video', prompt: 'x', generateAudio: false }),
  /supported by seedance2\/byteplus only/,
);

const ofox = validateVideoRequest({ model: 'ofox', prompt: 'a paper airplane gliding through a sunlit room', durationSeconds: 4, ratio: '9:16', resolution: '720p' });
assert.equal(ofox.model, 'ofox');
assert.equal(ofox.durationSeconds, 4);
assert.equal(ofox.ratio, '9:16');
assert.equal(ofox.resolution, '720p');
assert.equal(validateVideoRequest({ model: 'ofox', prompt: 'x', ratio: '21:9' }).ratio, '21:9');
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', durationSeconds: 40 }),
  /durationSeconds must be between 2 and 30/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', resolution: '4k' }),
  /resolution must be 480p, 720p, or 1080p/,
);
const ofoxI2v = validateVideoRequest({ model: 'ofox', prompt: 'x', firstFramePath: '/media/uploads/a.jpg', lastFramePath: '/media/uploads/b.jpg', generateAudio: false, seed: 7 });
assert.equal(ofoxI2v.firstFramePath, '/media/uploads/a.jpg');
assert.equal(ofoxI2v.lastFramePath, '/media/uploads/b.jpg');
assert.equal(ofoxI2v.generateAudio, false);
assert.equal(ofoxI2v.seed, 7);
const ofoxRefs = validateVideoRequest({ model: 'ofox', prompt: 'x', refImagePaths: Array.from({ length: 9 }, (_, i) => `/media/uploads/r${i}.jpg`) });
assert.equal(ofoxRefs.refImagePaths.length, 9);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', lastFramePath: '/media/uploads/b.jpg' }),
  /lastFrame requires firstFrame/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', firstFramePath: '/media/uploads/a.jpg', refImagePaths: ['/media/uploads/r.jpg'] }),
  /cannot be combined with refImages/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', refImagePaths: Array.from({ length: 10 }, (_, i) => `/media/uploads/r${i}.jpg`) }),
  /at most 9 refImages/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', refVideoPaths: ['/media/uploads/v.mp4'] }),
  /refVideos\/refAudios are not wired/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', watermark: true }),
  /supported by seedance2\/byteplus only/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', promptOptimizer: true }),
  /supported by hailuo only/,
);
assert.throws(
  () => validateVideoRequest({ model: 'ofox', prompt: 'x', shotType: 'customize', multiPrompts: [{ prompt: 'a', duration: 2, index: 1 }, { prompt: 'b', duration: 2, index: 2 }] }),
  /multi-shot and editing options are not supported by ofox/,
);

console.log('video.check: ok (seedance 480p + kling base/feature + hailuo)');

// normalizeVideoGenerationRequest: unconfigured seedance2 (75s, 9:16, 4k, refs)
// reroutes to configured bao-wan2gp with clamped duration and stripped fields.
const rerouted: Record<string, unknown> = {
  model: 'seedance2', prompt: 'long video', durationSeconds: 75, ratio: '9:16', resolution: '4k',
  refVideos: ['/media/uploads/v.mp4'], refImages: ['/media/uploads/r.jpg'], generateAudio: true,
};
const rerouteNotes = normalizeVideoGenerationRequest(rerouted, { 'bao-wan2gp': 'bao_wgp_x' });
assert.equal(rerouted.model, 'bao-wan2gp');
assert.equal(rerouted.durationSeconds, 30);
assert.equal(rerouted.ratio, '16:9');
assert.equal(rerouted.resolution, '720p');
assert.equal(rerouted.refVideos, undefined);
assert.equal(rerouted.refImages, undefined);
assert.equal(rerouted.generateAudio, undefined);
assert.ok(rerouteNotes.some((note) => note.includes('rerouted video model seedance2 -> bao-wan2gp')));
assert.ok(rerouteNotes.some((note) => note.includes('durationSeconds 75 -> 30')));
assert.equal(validateVideoRequest(rerouted).model, 'bao-wan2gp');

// Configured provider keeps its model; only duration clamps into its range.
const seedClamp: Record<string, unknown> = { model: 'seedance2', prompt: 'x', durationSeconds: 75 };
normalizeVideoGenerationRequest(seedClamp, { seedance2: 'k', 'bao-wan2gp': 'bao_wgp_x' });
assert.equal(seedClamp.model, 'seedance2');
assert.equal(seedClamp.durationSeconds, 15);

// Omitted model picks the only configured provider.
const omitted: Record<string, unknown> = { prompt: 'x', durationSeconds: 20 };
normalizeVideoGenerationRequest(omitted, { kling: 'k' });
assert.equal(omitted.model, 'kling');
assert.equal(omitted.durationSeconds, 15);

// Hailuo snaps to 6/10s (6s at 1080p).
const hailuoRaw: Record<string, unknown> = { model: 'hailuo', prompt: 'x', durationSeconds: 8 };
normalizeVideoGenerationRequest(hailuoRaw, { hailuo: 'k' });
assert.equal(hailuoRaw.durationSeconds, 10);
const hailuoHd: Record<string, unknown> = { model: 'hailuo', prompt: 'x', durationSeconds: 10, resolution: '1080p' };
normalizeVideoGenerationRequest(hailuoHd, { hailuo: 'k' });
assert.equal(hailuoHd.durationSeconds, 6);

// Nothing configured: request is left untouched for downstream errors.
const untouched: Record<string, unknown> = { model: 'seedance2', prompt: 'x', durationSeconds: 5 };
assert.deepEqual(normalizeVideoGenerationRequest(untouched, {}), []);
assert.equal(untouched.model, 'seedance2');
