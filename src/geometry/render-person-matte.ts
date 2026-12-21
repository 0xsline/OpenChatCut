import { ALL_FORMATS, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, UrlSource } from 'mediabunny';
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
) {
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
    const runtime = await getMediaPipeRuntime(signal);
    const confidence = runtime?.personConfidence;
    if (!confidence) throw new Error('Local person segmentation model unavailable.');
    const frame = surface();
    const mask = surface();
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
          const shape = confidence(frame.canvas);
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
    const abort = () => { void converter.cancel().catch(() => {}); };
    check();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      await converter.execute();
    } finally {
      signal?.removeEventListener('abort', abort);
    }
    check();
    const bytes = output.target.buffer;
    if (!bytes || !frames || Math.abs(end - duration) > 0.1 || emptyFrames === frames) {
      throw new Error('Incomplete video or no person detected. Do not use this result.');
    }
    return { file: new File([bytes], 'person-matte.mp4', { type: 'video/mp4' }), frames, emptyFrames };
  } finally {
    input.dispose();
  }
}
