import assert from 'node:assert/strict';
import { seedKeystore, computeCaps } from '../keystore.ts';
import { validateImageRequest } from './image.ts';
import { validateVideoRequest } from './video-validation.ts';
import { pixelDojoImage, pixelDojoVideo } from './pixeldojo-provider.ts';
import { PixelDojo } from './pixeldojo.ts';

seedKeystore({ PIXELDOJO_API_KEY: 'test' });
assert.ok(computeCaps().image && computeCaps().video);
const image = validateImageRequest({model:'pixeldojo-image',prompt:'rain'});
assert.equal(image.count, 1);
assert.throws(() => validateImageRequest({model:'pixeldojo-image',prompt:'rain', count:2}));
const video = validateVideoRequest({model:'pixeldojo-video',prompt:'rain',durationSeconds:6});
assert.throws(() => validateVideoRequest({...video, durationSeconds:21}));
const original = globalThis.fetch;
let submissions = 0;
let saved = '';
let type = 'video';
globalThis.fetch = async (url, init) => {
  assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test');
  assert.equal(init?.redirect, 'error');
  if (String(url).endsWith('/run')) {
    submissions++;
    assert.ok(new Headers(init?.headers).get('Idempotency-Key'));
    if (type === 'video') assert.equal(JSON.parse(String(init?.body)).duration, 6);
    return Response.json({jobId:'job_1',status:'completed'}, {status:202});
  }
  assert.equal(String(url),'https://pixeldojo.ai/api/v1/jobs/job_1');
  return Response.json({status:'completed',output:type === 'video' ? {video:'https://cdn.test/v.mp4'} : {images:['https://cdn.test/i.png']}});
};
try {
  const register = async (provider: string, id: string) => {
    assert.equal(provider,'pixeldojo-video');
    saved = id;
  };
  assert.equal(await pixelDojoVideo(video,'op1',register), 'https://cdn.test/v.mp4');
  assert.equal(saved, 'job_1');
  await pixelDojoVideo(video,'op1',register,saved);
  assert.equal(submissions,1);
  type = 'image';
  assert.deepEqual(await pixelDojoImage('rain','1:1',[]), [{url:'https://cdn.test/i.png'}]);
  const api = new PixelDojo('test', async () => Response.json({error:{message:'denied'}},{status:403}));
  await assert.rejects(api.run('p-image',{}), /denied/);
  let attempts = 0;
  const interrupted = new PixelDojo('test', async () => {
    attempts++;
    throw new TypeError('fetch failed');
  });
  await assert.rejects(interrupted.run('p-video', {}), /fetch failed/);
  assert.equal(attempts, 1, 'never retry a paid submission');
  const recovering = new PixelDojo('test', async (url, init) => {
    assert.ok(String(url).endsWith('/upload'));
    assert.ok(init?.body instanceof FormData);
    if (++attempts === 2) throw new TypeError('fetch failed');
    return Response.json({ url: 'https://cdn.test/frame.png' });
  });
  assert.equal(await recovering.upload(new File(['frame'], 'frame.png')), 'https://cdn.test/frame.png');
  assert.equal(attempts, 3);
  console.log('PixelDojo video resume, image, validation and API failure passed');
} finally {
  globalThis.fetch = original;
}
