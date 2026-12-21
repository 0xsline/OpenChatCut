import { combinePersonConfidence, foregroundChannels, visibleFullFigure } from './person-confidence';

// Independent from face detection and sparse geometry analysis. One task per
// conversion, owned by the caller. MediaPipe callback masks cannot escape it.
export async function createBodySegmenter(signal?: AbortSignal, excludeAccessories = false) {
  const { FilesetResolver, ImageSegmenter, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  signal?.throwIfAborted();
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  signal?.throwIfAborted();
  const segmenter = await ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/mediapipe/selfie_multiclass_256x256.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
  let pose: Awaited<ReturnType<typeof PoseLandmarker.createFromOptions>> | undefined;
  try {
    signal?.throwIfAborted();
    const { background, other } = foregroundChannels(segmenter.getLabels(), excludeAccessories);
    // A category-only selfie mask often cuts off calves and shoes. Use the
    // tracked silhouette for visible full figures, and reserve the classification
    // pass for frames without a reliable track. State belongs to this clip.
    try {
      pose = await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/pose_landmarker_lite.task', delegate: 'CPU' },
        runningMode: 'VIDEO', outputSegmentationMasks: true, numPoses: 1,
      });
    } catch {
      // Optional model absent or unsupported backend. Use the category mask.
    }
    signal?.throwIfAborted();
    let data = new Float32Array(0);
    let previousMs = -1, tracked = 0;
    return {
      trackedFrames: () => tracked,
      run(canvas: HTMLCanvasElement, seconds = 0) {
        let width = 0, height = 0;
        if (pose) {
          previousMs = Math.max(previousMs + 1, Math.round(seconds * 1000));
          pose.detectForVideo(canvas, previousMs, result => {
            const mask = result.segmentationMasks?.[0];
            if (!mask || !visibleFullFigure(result.landmarks[0] ?? [])) return;
            width = mask.width;
            height = mask.height;
            if (data.length !== width * height) data = new Float32Array(width * height);
            data.set(mask.getAsFloat32Array());
          });
          if (width && height) {
            ++tracked;
            return { width, height, data };
          }
        }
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
      close() { try { pose?.close(); } finally { segmenter.close(); } },
    };
  } catch (error) {
    try { pose?.close(); } finally { segmenter.close(); }
    throw error;
  }
}
