// Some GPU H.264 decoders stop emitting once ~8 decoded frames are open, and
// @remotion/media's keyframe bank holds that many on B-frame footage, so every
// render (browser and headless server alike) froze at frame 8 with no error.
// Software decoding has no such cap. @remotion/media builds its VideoSampleSink
// without decoder options, so renders force it at the WebCodecs boundary; live
// preview keeps the GPU decoder.
let holds = 0;
let installed = false;

function install(): void {
  if (installed || typeof VideoDecoder === 'undefined') return;
  installed = true;
  const configure = VideoDecoder.prototype.configure;
  VideoDecoder.prototype.configure = function configureForRender(this: VideoDecoder, config: VideoDecoderConfig) {
    return configure.call(this, holds > 0 ? { ...config, hardwareAcceleration: 'prefer-software' } : config);
  };
}

/** Decoders configured while `run` is pending decode in software. */
export async function withSoftwareVideoDecode<T>(run: () => Promise<T>): Promise<T> {
  install();
  holds += 1;
  try {
    return await run();
  } finally {
    holds -= 1;
  }
}

/** For a page that only ever renders (the headless server bundle). */
export function alwaysSoftwareVideoDecode(): void {
  install();
  holds += 1;
}
