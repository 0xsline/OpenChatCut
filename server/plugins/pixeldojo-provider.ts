import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { getKey } from '../keystore.ts';
import { mimeFor } from '../media-dir.ts';
import { proxyDispatcher } from '../outbound-proxy.ts';
import { localImageAssetPath } from './image-provider-clients.ts';
import type { RegisterGenerationProviderTask } from './generation-jobs.ts';
import type { ValidVideoRequest } from './video-validation.ts';
import { PixelDojo } from './pixeldojo.ts';

function client() {
  return new PixelDojo(getKey('PIXELDOJO_API_KEY'), (url, options) =>
    fetch(url, { ...options, dispatcher: proxyDispatcher() } as RequestInit));
}

async function upload(api: PixelDojo, path: string) {
  const file = localImageAssetPath(path);
  const type = mimeFor(file);
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(type)) throw new Error('Select a PNG, JPEG or WebP');
  if ((await stat(file)).size > 50 * 1024 ** 2) throw new Error('Reference exceeds 50 MB');
  return api.upload(new File([await readFile(file)], basename(file), { type }));
}

export async function pixelDojoImage(prompt: string, aspect_ratio: string, references: string[]) {
  const api = client();
  const images = await Promise.all(references.map(path => upload(api, path)));
  const url = await api.run(images.length ? 'p-image-edit' : 'p-image',
    { prompt, aspect_ratio, images: images.length ? images : undefined });
  return [{ url }];
}

export async function pixelDojoVideo(input: ValidVideoRequest, operationId: string,
  register: RegisterGenerationProviderTask, existing?: string) {
  const api = client();
  const image = !existing && input.firstFramePath ? await upload(api, input.firstFramePath) : undefined;
  return api.run('p-video', { prompt: input.prompt, image, aspect_ratio: input.ratio,
    duration: input.durationSeconds, resolution: input.resolution ?? '720p' }, {
    existing, token: 'openchatcut-' + operationId,
    register: id => register('pixeldojo-video', id),
  });
}
