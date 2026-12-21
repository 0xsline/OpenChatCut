import { ALL_FORMATS, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, UrlSource } from 'mediabunny';
import { createBodySegmenter } from './body-segmenter';
import { watchMatteProgress } from './matte-progress';
import { getMediaPipeRuntime } from './mediapipe';

function surface() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable for local segmentation.');
  return context;
}

/** Build an opaque, local single-person draft, with the input sample times and primary audio. */
export async function renderMatte(
  url: string, color: string, check: () => void, signal?: AbortSignal, progress?: (note: string) => void,
  mode: 'body' | 'portrait' = 'body', excludeAccessories = false,
) {
  let body: Awaited<ReturnType<typeof createBodySegmenter>> | undefined;
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw new Error('Source video is not decodable.');
    const duration = await video.computeDuration();
    const width = await video.getDisplayWidth();
    const height = await video.getDisplayHeight();
    if (!(duration > 0 && duration <= 120.1) || width * height > 1920 * 1080 || width % 2 || height % 2) {
      throw new Error('Local person isolation needs an even-sized clip up to 120 seconds and 2.07 megapixels.');
    }
    check();
    if (mode === 'body') {
      try {
        body = await createBodySegmenter(signal, excludeAccessories);
      } catch (error) {
        signal?.throwIfAborted();
        if (excludeAccessories) throw error;
        progress?.('Full-body model unavailable. Using the portrait model.');
      }
    }
    check();
    const confidence = body?.run ?? (await getMediaPipeRuntime(signal))?.personConfidence;
    if (!confidence) throw new Error('Local person segmentation model unavailable.');
    const frame = surface();
    const mask = surface();
    // Only resize the model input. Full-resolution source pixels and timestamps
    // remain untouched. Bound six confidence maps even for a 1080p clip.
    const small = surface();
    const scale = Math.min(1, 384 / Math.max(width, height));
    small.canvas.width = Math.max(1, Math.round(width * scale));
    small.canvas.height = Math.max(1, Math.round(height * scale));
    frame.canvas.width = width;
    frame.canvas.height = height;
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    let alpha: ImageData | undefined;
    let frames = 0, emptyFrames = 0, end = 0;
    check();
    const converter = await Conversion.init({
      input, output, tracks: 'primary',
      video: {
        codec: 'avc', bitrate: QUALITY_HIGH, allowTransformationMetadata: false,
        process(sample) {
          check();
          frame.globalCompositeOperation = 'copy';
          sample.draw(frame, 0, 0, width, height);
          small.drawImage(frame.canvas, 0, 0, small.canvas.width, small.canvas.height);
          const shape = confidence(small.canvas, sample.timestamp);
          if (!alpha || shape.width !== alpha.width || shape.height !== alpha.height) {
            mask.canvas.width = shape.width;
            mask.canvas.height = shape.height;
            alpha = mask.createImageData(shape.width, shape.height);
          }
          let area = 0;
          for (let i = 0; i < shape.data.length; ++i) {
            const level = Math.min(1, Math.max(0, (shape.data[i]! - 0.35) / 0.3));
            alpha.data[i * 4 + 3] = 255 * level * level * (3 - 2 * level);
            area += level;
          }
          if (area < shape.data.length * 0.001) emptyFrames++;
          mask.putImageData(alpha, 0, 0);
          frame.globalCompositeOperation = 'destination-in';
          frame.drawImage(mask.canvas, 0, 0, width, height);
          frame.globalCompositeOperation = 'destination-over';
          frame.fillStyle = color;
          frame.fillRect(0, 0, width, height);
          end = sample.timestamp + sample.duration;
          if (++frames % 60 === 0) progress?.(`Person mask ${Math.min(99, Math.floor(end / duration * 100))}%`);
          return frame.canvas;
        },
      },
    });
    if (!converter.isValid || converter.discardedTracks.some(t => t.reason !== 'discarded_by_user')) {
      throw new Error('Cannot preserve the primary media tracks.');
    }
    check();
    await watchMatteProgress(converter, () => frames, signal);
    check();
    const bytes = output.target.buffer;
    if (!bytes || !frames || Math.abs(end - duration) > 0.1 || emptyFrames === frames) {
      throw new Error('Incomplete video or no person detected. Do not use this result.');
    }
    return { file: new File([bytes], 'person-matte.mp4', { type: 'video/mp4' }), frames, emptyFrames, trackedFrames: body?.trackedFrames() ?? 0, model: body ? 'body' : 'portrait' };
  } finally {
    body?.close();
    input.dispose();
  }
}
