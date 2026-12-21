import { combinePersonConfidence, foregroundChannels } from './person-confidence';

// Independent from face detection and sparse geometry analysis. One task per
// conversion, owned by the caller. MediaPipe callback masks cannot escape it.
export async function createBodySegmenter(signal?: AbortSignal, excludeAccessories = false) {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  signal?.throwIfAborted();
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  signal?.throwIfAborted();
  const segmenter = await ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/mediapipe/selfie_multiclass_256x256.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  try {
    signal?.throwIfAborted();
    const { background, other } = foregroundChannels(segmenter.getLabels(), excludeAccessories);
    let data = new Float32Array(0);
    return {
      run(canvas: HTMLCanvasElement) {
        let width = 0, height = 0;
        segmenter.segment(canvas, ({ confidenceMasks }) => {
          const bg = confidenceMasks?.[background];
          const extra = other === undefined ? undefined : confidenceMasks?.[other];
          if (!bg || (other !== undefined && !extra)) throw new Error('Missing body segmentation channels.');
          width = bg.width;
          height = bg.height;
          if (data.length !== width * height) data = new Float32Array(width * height);
          combinePersonConfidence(data, bg.getAsFloat32Array(), extra?.getAsFloat32Array());
        });
        if (!width || !height) throw new Error('Empty body segmentation.');
        return { width, height, data };
      },
      close() { segmenter.close(); },
    };
  } catch (error) {
    segmenter.close();
    throw error;
  }
}
