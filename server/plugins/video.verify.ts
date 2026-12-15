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
  agnesVideoRetrieveUrl,
  expectedVideoResultCount,
  hailuoApiResolution, klingPrompt, seedanceApiResolution, seedanceRequestBody,
  validateVideoRequest, videoEditAssetProps,
} from './video.ts';
import { validateSavedVideoRequest } from './video-validation.ts';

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

const agnesVideo = validateVideoRequest({
  model: 'agnes-video', prompt: 'a cat walks', durationSeconds: 5, ratio: '9:16', resolution: '720p', seed: 7,
});
assert.equal(agnesVideo.model, 'agnes-video');
assert.equal(agnesVideo.seed, 7);
assert.equal(
  agnesVideoRetrieveUrl('https://apihub.agnes-ai.com/v1', 'video_abc', 'agnes-video-2.5-flash'),
  'https://apihub.agnes-ai.com/agnesapi?video_id=video_abc&model_name=agnes-video-2.5-flash',
);
assert.throws(() => validateVideoRequest({ model: 'agnes-video', prompt: 'x', durationSeconds: 3 }), /between 4 and 12/);
assert.throws(() => validateVideoRequest({ model: 'agnes-video', prompt: 'x', resolution: '1080p' }), /only supports 720p/);
assert.throws(
  () => validateVideoRequest({ model: 'agnes-video', prompt: 'x', firstFramePath: '/media/uploads/a.jpg', refImagePaths: ['/media/uploads/b.jpg'] }),
  /cannot be combined/,
);
assert.throws(() => validateVideoRequest({ model: 'agnes-video', prompt: 'x', generateAudio: true }), /not supported by agnes-video/);
assert.equal(validateVideoRequest({ model: 'agnes-video', prompt: 'x', lastFramePath: '/media/uploads/b.jpg' }).lastFramePath, '/media/uploads/b.jpg');

const omni = validateVideoRequest({
  model: 'gemini-omni', prompt: 'neon city flythrough', durationSeconds: 8, ratio: '9:16', resolution: '1080p',
});
assert.equal(omni.model, 'gemini-omni');
assert.equal(omni.ratio, '9:16');
assert.throws(
  () => validateVideoRequest({ model: 'gemini-omni', prompt: 'x', ratio: '21:9' }),
  /16:9 or 9:16/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'gemini-omni', prompt: 'x',
    firstFramePath: '/media/uploads/a.jpg', refImagePaths: ['/media/uploads/b.jpg'],
  }),
  /cannot be combined with refImages/,
);

// Generative video edit (Fal video-to-video): explicit model table, single source
// slice validation, and non-destructive provenance.
const editSourceRef = {
  kind: 'timeline-slice', role: 'reference-video', assetId: 'asset-edit', itemId: 'clip-edit',
  path: '/media/uploads/source.mp4', srcInFrame: 30, srcOutFrame: 120, playbackRate: 1,
  timelineDurationInFrames: 90, fps: 30,
};
const edit = validateVideoRequest({
  model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard',
  prompt: 'Make the coat red; keep @Video1 motion',
  refVideoPaths: ['/media/uploads/source.mp4'],
  generationReferences: [editSourceRef],
  sourceAssetId: 'asset-edit', sourceClipId: 'clip-edit',
});
assert.deepEqual(edit.editSource, {
  assetId: 'asset-edit', clipId: 'clip-edit', startSeconds: 1, endSeconds: 4,
});
assert.deepEqual(
  validateSavedVideoRequest({ ...edit, durationSpecified: false, ratioSpecified: false }).editSource,
  edit.editSource,
  'resuming a persisted edit job must restore the same source range',
);
assert.deepEqual(videoEditAssetProps(edit), {
  openchatcutDerivedFrom: {
    kind: 'video-edit',
    provider: 'fal',
    model: 'kling-o3-edit-standard',
    endpoint: 'fal-ai/kling-video/o3/standard/video-to-video/edit',
    prompt: 'Make the coat red; keep @Video1 motion',
    sourceAssetId: 'asset-edit',
    sourceClipId: 'clip-edit',
    sourceStartSeconds: 1,
    sourceEndSeconds: 4,
  },
});
const wanEdit = validateVideoRequest({
  model: 'fal', mode: 'edit', falModel: 'wan-2.7-edit',
  prompt: 'Turn the scene into a watercolor painting',
  refVideoPaths: ['/media/uploads/source.mp4'],
  refImagePaths: ['/media/uploads/style.jpg'],
  keepAudio: true,
  generationReferences: [{
    kind: 'timeline-slice', role: 'reference-video', assetId: 'asset-wan',
    path: '/media/uploads/source.mp4', srcInFrame: 0, srcOutFrame: 60, playbackRate: 1,
    timelineDurationInFrames: 60, fps: 30,
  }],
});
assert.deepEqual(wanEdit.editSource, {
  assetId: 'asset-wan', startSeconds: 0, endSeconds: 2,
});
assert.deepEqual(videoEditAssetProps(wanEdit), {
  openchatcutDerivedFrom: {
    kind: 'video-edit',
    provider: 'fal',
    model: 'wan-2.7-edit',
    endpoint: 'fal-ai/wan/v2.7/edit-video',
    prompt: 'Turn the scene into a watercolor painting',
    sourceAssetId: 'asset-wan',
    sourceStartSeconds: 0,
    sourceEndSeconds: 2,
    keepAudio: true,
  },
});
assert.throws(
  () => validateVideoRequest({ model: 'seedance2', mode: 'edit', prompt: 'x' }),
  /does not support generative video edit mode/,
);
assert.throws(
  () => validateVideoRequest({ model: 'fal', mode: 'edit', falModel: 'seedance-2.5', prompt: 'x', refVideoPaths: ['v'] }),
  /does not support generative video edit/,
);
assert.throws(
  () => validateVideoRequest({ model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x' }),
  /requires exactly one source video/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
    refVideoPaths: ['v'], refImagePaths: ['1', '2', '3', '4', '5'],
  }),
  /at most 4 reference images/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
    refVideoPaths: ['v'], refAudioPaths: ['a'],
  }),
  /does not accept refAudios/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
    refVideoPaths: ['v'], durationSeconds: 5,
  }),
  /instead of durationSeconds/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard',
    prompt: 'x'.repeat(2501), refVideoPaths: ['v'],
  }),
  /at most 2500 characters/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
    refVideoPaths: ['v'],
    generationReferences: [{ ...editSourceRef, srcInFrame: 0, srcOutFrame: 600 }],
  }),
  /up to 15\.05s/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'kling-o3-edit-standard', prompt: 'x',
    refVideoPaths: ['v'],
    generationReferences: [{ ...editSourceRef, srcInFrame: 0, srcOutFrame: 60 }],
  }),
  /at least 3s/,
);
assert.throws(
  () => validateVideoRequest({
    model: 'fal', mode: 'edit', falModel: 'wan-2.7-edit', prompt: 'x',
    refVideoPaths: ['v'], refImagePaths: ['1', '2'],
  }),
  /at most 1 reference image/,
);
assert.throws(
  () => validateVideoRequest({ model: 'fal', falModel: 'wan-2.7-edit', prompt: 'x' }),
  /edit-only Fal model/,
);

console.log('video.check: ok (seedance 480p + kling base/feature + hailuo + gemini-omni)');
