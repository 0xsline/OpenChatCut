// Independently calculated log-camera display transforms. No vendor tables needed.
// Run with --write to regenerate both 33³ .cube files, without arguments to verify.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const side = 33;
const d65 = [0.3127, 0.329];
const hd = [
  [0.64, 0.33],
  [0.3, 0.6],
  [0.15, 0.06],
];
const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
const cross = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
const xyToXYZ = ([x, y]) => [x / y, 1, (1 - x - y) / y];

// Solve an XYZ basis stored as columns, obtaining inverse rows.
function inverse([r, g, b]) {
  const axes = [cross(g, b), cross(b, r), cross(r, g)];
  const volume = dot(r, axes[0]);
  return axes.map((v) => v.map((k) => k / volume));
}
function primaryColumns(xy) {
  const columns = xy.map(xyToXYZ);
  const white = xyToXYZ(d65);
  const gains = inverse(columns).map((row) => dot(row, white));
  return columns.map((vector, i) => vector.map((channel) => channel * gains[i]));
}
function conversion(xy) {
  const from = primaryColumns(xy);
  const to = inverse(primaryColumns(hd));
  return to.map((axis) => from.map((primary) => dot(primary, axis)));
}

// Keep historical filenames so saved projects still resolve their grades.
// Only input colorimetry and camera transfer functions come from specifications.
// The display shoulder, saturation and highlight mapping are OpenChatCut choices.
// Sony https://www.sony.jp/ls-camera/knowledge/pdf/TechnicalSummary_for_S-Gamut3Cine_S-Gamut3_S-Log3_V1_00.pdf
// Canon https://downloads.canon.com/nw/camera/misc-pages/sports-production/pdf/white_papers/white-paper-canon-log-gamma-curves.pdf
// Normalized code values https://antlerpost.com/colour-spaces/CinemaGamut.html
// Work in scene reflectance, so middle grey is 0.18 for both encodings.
const sony = {
  file: 'Sony_Slog3_s709.cube',
  label: 'S-Log3 / S-Gamut3.Cine',
  colors: [
    [0.766, 0.275],
    [0.225, 0.8],
    [0.089, -0.087],
  ],
  decode(v) {
    const code = 1023 * v;
    if (code < 171.2102946929) return (0.01125 * (code - 95)) / (171.2102946929 - 95);
    return 0.19 * 10 ** ((code - 420) / 261.5) - 0.01;
  },
  floor: 0.025,
  slope: 1.1,
  chroma: 0.9,
  middle: 0.189,
  logGrey: 420 / 1023,
};
const canon = {
  file: 'CinemaGamut_CanonLog3-to-Canon709_33_Ver.1.0.cube',
  label: 'Canon Log 3 / Cinema Gamut',
  colors: [
    [0.74, 0.27],
    [0.17, 1.14],
    [0.08, -0.1],
  ],
  decode(v) {
    const scale = 0.9 / 14.98325;
    if (v < 0.097465473) return scale * (1 - 10 ** ((0.12783901 - v) / 0.36726845));
    if (v < 0.15277891) return (0.9 * (v - 0.12512219)) / 1.9754798;
    return scale * (10 ** ((v - 0.12240537) / 0.36726845) - 1);
  },
  floor: 0.005,
  slope: 1.23,
  chroma: 0.96,
  middle: 0.196,
  logGrey: 0.36726845 * Math.log10(1 + 14.98325 * 0.2) + 0.12240537,
};

function encode709(x) {
  return x < 0.018 ? 4.5 * x : 1.099 * x ** 0.45 - 0.099;
}

// Apply a luminance shoulder with a smooth gamut boundary. Use one chroma
// multiplier for all three channels to avoid turning bright blue into purple.
function renderer(camera) {
  const matrix = conversion(camera.colors);
  const { decode, floor, slope, chroma, middle } = camera;
  return (signal) => {
    const scene = signal.map(decode);
    const rgb = matrix.map((row) => dot(row, scene));
    // Extreme blue in a wide gamut can have a negative Y after conversion.
    // Keep the visible portion luminous enough to preserve its hue.
    const weights = [0.2126, 0.7152, 0.0722];
    const y = Math.max(
      dot(weights, rgb),
      0.86 *
        dot(
          weights,
          rgb.map((x) => Math.max(0, x)),
        ),
    );
    const odds = ((y / 0.18) ** slope * middle) / (1 - middle);
    const out = odds / (1 + odds);
    let gain = (chroma * out) / Math.max(1e-8, y);
    const spread = rgb.map((x) => x - y);
    for (const c of spread) {
      if (c > 0) gain = Math.min(gain, (1 - out) / c);
      if (c < 0) gain = Math.min(gain, -out / c);
    }
    return spread.map((c) => floor + (1 - floor) * encode709(Math.max(0, Math.min(1, out + c * gain))));
  };
}

for (const camera of [sony, canon]) {
  const grade = renderer(camera);
  const rows = [
    '# Generated with scripts/camera-luts.verify.mjs. OpenChatCut rendering, not a manufacturer LUT.',
    'TITLE "OpenChatCut ' + camera.label + ' to Rec.709"',
    'LUT_3D_SIZE ' + side,
    'DOMAIN_MIN 0 0 0',
    'DOMAIN_MAX 1 1 1',
  ];
  assert.ok(Math.abs(camera.decode(camera.logGrey) - 0.18) < 1e-6);
  let last = 0;
  for (let i = 0; i <= 1023; i++) {
    const [r, g, b] = grade(Array(3).fill(i / 1023));
    assert.ok(Math.max(Math.abs(g - r), Math.abs(b - r)) < 1e-6);
    assert.ok(r >= last - 1e-10);
    last = r;
  }
  const grey = grade(Array(3).fill(camera.logGrey))[0];
  assert.ok(grey > 0.41 && grey < 0.46, 'middle grey');
  for (let channel = 0; channel < 3; channel++) {
    const patch = Array(3).fill(0.25);
    patch[channel] = 0.52;
    const rgb = grade(patch);
    assert.equal(rgb.indexOf(Math.max(...rgb)), channel, 'camera primaries');
  }
  for (let b = 0; b < side; b++)
    for (let g = 0; g < side; g++)
      for (let r = 0; r < side; r++) {
        const rgb = grade([r, g, b].map((i) => i / (side - 1)));
        assert.ok(rgb.every((x) => x >= 0 && x <= 1));
        rows.push(rgb.map((x) => x.toFixed(7)).join(' '));
      }
  const url = new URL('../assets/luts/' + camera.file, import.meta.url);
  const body = rows.join('\n') + '\n';
  if (process.argv.includes('--write')) writeFileSync(url, body);
  assert.ok(readFileSync(url, 'utf8').replaceAll('\r\n', '\n') === body, 'Stale LUT ' + camera.file);
  console.log(
    camera.label,
    side ** 3,
    'RGB grid points, neutral ramp, primary alignment, middle grey',
    grey.toFixed(4),
  );
}
