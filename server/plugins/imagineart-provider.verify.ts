import assert from 'node:assert/strict';
import {
  generateImagineArtImage,
  generateImagineArtVideo,
  imagineArtImageRequest,
  imagineArtVideoRequest,
} from './imagineart-provider.ts';
import { validateVideoRequest } from './video-validation.ts';

// Request builders send only the fields each catalog model declares.
assert.deepEqual(imagineArtImageRequest('imagineart-2.0', 'a cat', '21:9'), {
  model: 'imagineart-2.0',
  input: { prompt: 'a cat', aspect_ratio: '21:9' },
});
assert.throws(
  () => imagineArtImageRequest('imagineart-1.5-pro', 'a cat', '21:9'),
  /does not support aspect ratio 21:9/,
);
assert.equal(imagineArtImageRequest('future-model', 'a cat').model, 'future-model', 'manually entered model ids pass through');

const videoInput = validateVideoRequest({
  model: 'imagineart', prompt: 'paper airplane', durationSeconds: 5, ratio: '16:9',
  resolution: '720p',
});
assert.deepEqual(imagineArtVideoRequest('seedance-2.0', videoInput), {
  model: 'seedance-2.0',
  input: {
    prompt: 'paper airplane', duration: 5, aspect_ratio: '16:9',
    resolution: '720P',
  },
});
assert.equal(imagineArtVideoRequest('future-model', videoInput).model, 'future-model', 'manually entered model ids pass through');
assert.throws(
  () => validateVideoRequest({ model: 'imagineart', prompt: 'x', firstFramePath: '/media/uploads/a.jpg' }),
  /text-to-video only/,
);
assert.throws(
  () => validateVideoRequest({ model: 'imagineart', prompt: 'x', durationSeconds: 3 }),
  /between 4 and 15/,
);
assert.throws(
  () => validateVideoRequest({ model: 'imagineart', prompt: 'x', generateAudio: true }),
  /generateAudio is not supported/,
);

const options = {
  imagineArtBaseUrl: 'https://imagine.invalid/v1',
  imagineArtApiKey: '',
  imagineArtImageModel: 'imagineart-2.0',
  imagineArtVideoModel: 'seedance-2.0',
};
const originalFetch = globalThis.fetch;
const calls: Array<{ url: string; method?: string; body?: string }> = [];
let responses: Array<{ status: number; body: unknown }> = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), method: init?.method, body: init?.body as string | undefined });
  const next = responses.shift() ?? { status: 200, body: {} };
  return new Response(JSON.stringify(next.body), { status: next.status });
};
try {
  const registered: string[] = [];
  const register = async (_provider: string, id: string) => { registered.push(id); };
  await assert.rejects(generateImagineArtVideo(videoInput, options, register), /IMAGINE_API_KEY/);
  await assert.rejects(
    generateImagineArtImage(options, { prompt: 'a cat', count: 1 }),
    /IMAGINE_API_KEY/,
  );
  assert.equal(calls.length, 0, 'missing credentials must fail before a paid request');

  const configured = { ...options, imagineArtApiKey: 'test-key' };
  // Malformed submit responses must not register a task as accepted.
  for (const body of [{}, { data: {} }, { data: { id: 42, status: 'pending' } }]) {
    responses = [{ status: 202, body }];
    await assert.rejects(generateImagineArtVideo(videoInput, configured, register), /no generation id/);
  }
  assert.deepEqual(registered, []);

  // Submit, then poll the same generation to completion.
  calls.length = 0;
  responses = [
    { status: 202, body: { status: 'success', data: { id: 'gen-1', status: 'pending' } } },
    { status: 200, body: { status: 'success', data: { id: 'gen-1', status: 'completed', videos: [{ url: 'https://imagine.invalid/out.mp4' }] } } },
  ];
  assert.equal(await generateImagineArtVideo(videoInput, configured, register), 'https://imagine.invalid/out.mp4');
  assert.deepEqual(registered, ['gen-1']);
  assert.equal(calls[0].url, 'https://imagine.invalid/v1/video/generate');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body ?? '{}'), {
    model: 'seedance-2.0',
    input: {
      prompt: 'paper airplane', duration: 5, aspect_ratio: '16:9',
      resolution: '720P',
    },
  });
  assert.equal(calls[1].url, 'https://imagine.invalid/v1/generations/gen-1/status');

  // Resuming polls the stored task without another paid submission.
  calls.length = 0;
  responses = [
    { status: 200, body: { status: 'success', data: { id: 'saved/id', status: 'completed', videos: [{ url: 'https://imagine.invalid/saved.mp4' }] } } },
  ];
  assert.equal(
    await generateImagineArtVideo(videoInput, configured, register, 'saved/id'),
    'https://imagine.invalid/saved.mp4',
  );
  assert.deepEqual(calls.map((call) => call.url), ['https://imagine.invalid/v1/generations/saved%2Fid/status']);
  assert.deepEqual(registered, ['gen-1'], 'resume must not register a new task');

  // Image submit and poll.
  calls.length = 0;
  responses = [
    { status: 202, body: { status: 'success', data: { id: 'img-1', status: 'pending' } } },
    { status: 200, body: { status: 'success', data: { id: 'img-1', status: 'completed', images: [{ url: 'https://imagine.invalid/out.png' }] } } },
  ];
  assert.deepEqual(
    await generateImagineArtImage(configured, { prompt: 'a cat', count: 1, aspectRatio: '1:1' }),
    [{ url: 'https://imagine.invalid/out.png' }],
  );
  assert.equal(calls[0].url, 'https://imagine.invalid/v1/image/generate');
} finally {
  globalThis.fetch = originalFetch;
}
console.log('imagineart-provider.verify: catalog, credentials, submit/poll and resume passed');
