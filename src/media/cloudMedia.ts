// Fetch a link only in the user's browser. Never relay signed URLs to the
// editor server, persist the URL, or attach app credentials to the request.
const formats = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/gif', 'gif'], ['image/webp', 'webp'],
  ['image/heic', 'heic'], ['image/heif', 'heif'], ['image/avif', 'avif'],
  ['video/mp4', 'mp4'], ['video/quicktime', 'mov'], ['video/webm', 'webm'],
  ['video/x-matroska', 'mkv'], ['video/x-msvideo', 'avi'],
  ['audio/mpeg', 'mp3'], ['audio/mp4', 'm4a'], ['audio/wav', 'wav'], ['audio/x-wav', 'wav'],
  ['audio/flac', 'flac'], ['audio/aac', 'aac'], ['audio/ogg', 'ogg'], ['audio/opus', 'opus'],
]);
const limit = 512 * 1024 * 1024;

export async function downloadCloudMedia(link: string, signal: AbortSignal, get: typeof fetch = fetch): Promise<File> {
  const url = new URL(link.trim());
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('invalid-link');
  const response = await get(url, {
    credentials: 'omit', mode: 'cors', referrerPolicy: 'no-referrer', cache: 'no-store',
    signal, headers: { Accept: 'video/*, image/*, audio/*' },
  });
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const extension = formats.get(type);
  if (response.status !== 200 || !response.body || !extension
    || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('unsupported-media');
  }
  const parts: ArrayBuffer[] = [];
  const reader = response.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('too-large');
      parts.push(new Uint8Array(value).buffer);
    }
    if (!size || signal.aborted) throw new Error('empty-or-cancelled');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const name = decodeURIComponent(url.pathname.split('/').pop() ?? '').replace(/\.[^.]*$/, '')
    .replace(/[^\p{L}\p{N} _-]/gu, '_').trim().slice(0, 96) || 'cloud-media';
  return new File(parts, name + '.' + extension, { type });
}

// An OS-backed File can become unreadable after disconnecting the share,
// even when stored in IndexedDB. Materialize just the file being imported
// and let the browser spool large streamed responses to temporary storage.
export async function copyMountedMedia(file: File, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  const stream = file.stream().pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal });
  const blob = await new Response(stream).blob();
  signal.throwIfAborted();
  if (blob.size !== file.size) throw new Error('incomplete-copy');
  return new File([blob], file.name, { type: file.type, lastModified: file.lastModified });
}
