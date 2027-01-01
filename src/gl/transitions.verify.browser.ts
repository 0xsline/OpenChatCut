// Bundle for a local page with a <script> inside <body>. Expect body.dataset.result === 'OK'.
// node_modules/.bin/esbuild src/gl/transitions.verify.browser.ts --bundle --outfile=/tmp/transitions.js
import { createGlRuntime } from './runtime';
import { GLSL_TRANSITIONS } from './transitions';

function grid(width: number, height: number, first: boolean) {
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  const ctx = image.getContext('2d')!;
  ctx.fillStyle = first ? '#d33d12' : '#0770f4';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold ' + width * 0.27 + 'px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(first ? 'A' : 'B', width / 2, height / 2 + width * 0.09);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#fffe';
  for (let idx = 0; idx < 4; idx++) {
    ctx.strokeRect(4 + idx * 7, 4 + idx * 7, width - 8 - idx * 14, height - 8 - idx * 14);
  }
  return image;
}

function measure(width: number, height: number, transparent = false) {
  const source = grid(width, height, true);
  const target = grid(width, height, false);
  if (transparent) {
    source.getContext('2d')!.clearRect(0, 0, width / 2, height / 2);
    target.getContext('2d')!.clearRect(width / 2, height / 2, width / 2, height / 2);
  }
  const clip = document.createElement('canvas');
  clip.width = width;
  clip.height = height;
  const pass = createGlRuntime(clip);
  const types = [
    'page-curl',
    'rack-focus',
    'organic-dissolve',
    'impact-shake',
    'anticipation-zoom',
    'clean-line-wipe',
  ] as const;
  const positions = [0, 0.2, 0.37, 0.47, 0.5, 0.54, 0.67, 0.8, 1];
  const matrix = document.createElement('canvas');
  matrix.width = positions.length * width;
  matrix.height = types.length * height;
  const ctx = matrix.getContext('2d')!;
  const errors: string[] = [];
  try {
    types.forEach((type, y) => {
      const transition = GLSL_TRANSITIONS[type];
      const snapshots = new Set<string>();
      positions.forEach((progress, x) => {
        const values = transition.uniforms({ time: progress, aspect: width / height, direction: 'right' });
        pass.render(transition.frag, source, target, progress, values);
        const gl = clip.getContext('webgl2')!;
        if (gl.getError() !== gl.NO_ERROR) errors.push(type + ' GL error at ' + progress);
        ctx.drawImage(clip, x * width, y * height);
        snapshots.add(clip.toDataURL());
        if (progress === 0 || progress === 1) {
          const expected = (progress === 0 ? source : target)
            .getContext('2d')!
            .getImageData(0, 0, width, height).data;
          const actual = ctx.getImageData(x * width, y * height, width, height).data;
          const max = actual.reduce((largest, v, i) => Math.max(largest, Math.abs(v - expected[i])), 0);
          if (max > 2) errors.push(type + ' endpoint mismatch at ' + progress + ' delta=' + max);
        }
      });
      if (snapshots.size < 5) errors.push(type + ' does not animate');
    });
  } finally {
    pass.dispose();
  }
  document.body.appendChild(matrix);
  return errors;
}
const errors = [...measure(128, 72), ...measure(72, 128), ...measure(96, 96, true)];
document.body.dataset.result = errors.length ? JSON.stringify(errors) : 'OK';
if (errors.length) throw new Error(errors.join('; '));
