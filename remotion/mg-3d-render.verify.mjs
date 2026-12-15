// Real render verification for the framework-owned 3D MG starter (#216).
//
// Bundles remotion/mg-3d-render.verify.entry.tsx (which compiles the starter
// through template-host and renders the whitelisted Scene3D built-in), then
// renders frames through the same headless-Chrome pipeline used by export:
//   - proves WebGL/Three.js actually drew the 3D scene (not a blank canvas)
//   - proves the same frame is pixel-identical across repeated renders
//   - proves different frames differ (camera orbit / growth are frame-driven)
//   - proves editable props reach the scene
//   - proves transparentBackground yields a transparent PNG
//   - opens the real @remotion/player page in the same browser, seeks to frame
//     45 and asserts the preview screenshot matches the renderStill export
//   - encodes a short H.264 video with renderMedia and probes the result
// Requires the Remotion headless browser (node_modules/.remotion) to exist.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import * as esbuild from 'esbuild';
import { bundle } from '@remotion/bundler';
import { openBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(REPO_ROOT, 'remotion', 'mg-3d-render.verify.entry.tsx');
const PREVIEW_ENTRY = path.join(REPO_ROOT, 'remotion', 'mg-3d-preview.verify.entry.tsx');
const COMPOSITION_ID = 'mg-3d-starter';
const GL_BACKEND = (() => {
  if (process.env.CC_RENDER_GL) return process.env.CC_RENDER_GL;
  return process.platform === 'linux' ? 'angle-egl' : 'angle';
})();

/** Minimal PNG decoder (8-bit RGB/RGBA, non-interlaced) so we can inspect actual pixels. */
function decodePng(buffer) {
  assert.equal(buffer.toString('ascii', 1, 4), 'PNG');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  assert.equal(bitDepth, 8, 'expected 8-bit PNG');
  assert.equal(interlace, 0, 'expected non-interlaced PNG');
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 0 ? 1 : 0;
  assert.ok(channels > 0, `unsupported PNG color type ${colorType}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const line = raw.subarray(rowStart + 1, rowStart + 1 + stride);
    const row = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? row[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let value = line[x];
      if (filter === 1) value = (value + left) & 255;
      else if (filter === 2) value = (value + up) & 255;
      else if (filter === 3) value = (value + ((left + up) >> 1)) & 255;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const pa = Math.abs(estimate - left);
        const pb = Math.abs(estimate - up);
        const pc = Math.abs(estimate - upLeft);
        value = (value + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 255;
      } else {
        assert.equal(filter, 0, `unsupported PNG filter ${filter}`);
      }
      row[x] = value;
    }
    const outRow = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (channels === 4) {
        data[outRow + x * 4] = row[x * 4];
        data[outRow + x * 4 + 1] = row[x * 4 + 1];
        data[outRow + x * 4 + 2] = row[x * 4 + 2];
        data[outRow + x * 4 + 3] = row[x * 4 + 3];
      } else if (channels === 3) {
        data[outRow + x * 4] = row[x * 3];
        data[outRow + x * 4 + 1] = row[x * 3 + 1];
        data[outRow + x * 4 + 2] = row[x * 3 + 2];
        data[outRow + x * 4 + 3] = 255;
      } else if (channels === 2) {
        data[outRow + x * 4] = data[outRow + x * 4 + 1] = data[outRow + x * 4 + 2] = row[x * 2];
        data[outRow + x * 4 + 3] = row[x * 2 + 1];
      } else {
        data[outRow + x * 4] = data[outRow + x * 4 + 1] = data[outRow + x * 4 + 2] = row[x];
        data[outRow + x * 4 + 3] = 255;
      }
    }
    previous = row;
  }
  return { width, height, colorType, data };
}

function analyze(image) {
  const pixels = image.width * image.height;
  let luminanceSum = 0;
  let bright = 0;
  let teal = 0;
  let orange = 0;
  let transparent = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const r = image.data[i];
    const g = image.data[i + 1];
    const b = image.data[i + 2];
    const a = image.data[i + 3];
    if (a < 8) {
      transparent += 1;
      continue;
    }
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luminanceSum += luminance;
    if (luminance > 80) bright += 1;
    if (g > 150 && b > 140 && r < 170 && g - r > 40) teal += 1;
    if (r > 190 && g > 70 && b < 130 && r - b > 90) orange += 1;
  }
  return {
    pixels,
    meanLuminance: Number((luminanceSum / pixels).toFixed(2)),
    brightPixels: bright,
    tealPixels: teal,
    orangePixels: orange,
    transparentPixels: transparent,
  };
}

function compareImages(a, b) {
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  let totalDiff = 0;
  let changedPixels = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const diff = Math.abs(a.data[i] - b.data[i])
      + Math.abs(a.data[i + 1] - b.data[i + 1])
      + Math.abs(a.data[i + 2] - b.data[i + 2])
      + Math.abs(a.data[i + 3] - b.data[i + 3]);
    totalDiff += diff;
    if (diff > 24) changedPixels += 1;
  }
  return {
    identical: changedPixels === 0,
    changedPixels,
    changedRatio: changedPixels / (a.width * a.height),
    meanAbsDiff: totalDiff / (a.width * a.height * 4),
  };
}

const bundleDir = await mkdtemp(path.join(tmpdir(), 'occ-mg3d-bundle-'));
const previewDir = await mkdtemp(path.join(tmpdir(), 'occ-mg3d-preview-'));
let browser = null;
let previewServer = null;
try {
  await bundle({ entryPoint: ENTRY, outDir: bundleDir, publicDir: path.join(REPO_ROOT, 'assets') });
  const browserExecutable = process.env.CC_BROWSER_EXECUTABLE || null;
  const chromiumOptions = { gl: GL_BACKEND };
  browser = await openBrowser('chrome', { browserExecutable, chromiumOptions });
  const composition = await selectComposition({
    serveUrl: bundleDir,
    id: COMPOSITION_ID,
    puppeteerInstance: browser,
    browserExecutable,
    chromiumOptions,
  });
  assert.equal(composition.width, 1920);
  assert.equal(composition.height, 1080);
  assert.equal(composition.fps, 30);
  assert.equal(composition.durationInFrames, 90);

  const renderFrame = async (frame, inputProps) => {
    // selectComposition resolves defaultProps + inputProps into composition.props.
    // Re-selecting for prop overrides keeps renderStill consistent with the same
    // metadata path the server export uses.
    const selected = inputProps
      ? await selectComposition({
          serveUrl: bundleDir,
          id: COMPOSITION_ID,
          inputProps,
          puppeteerInstance: browser,
          browserExecutable,
          chromiumOptions,
        })
      : composition;
    const { buffer } = await renderStill({
      composition: selected,
      serveUrl: bundleDir,
      frame,
      imageFormat: 'png',
      puppeteerInstance: browser,
      browserExecutable,
      chromiumOptions,
      ...(inputProps ? { inputProps } : {}),
      timeoutInMilliseconds: 120000,
    });
    return { buffer, image: decodePng(buffer) };
  };

  const first = await renderFrame(45);
  const second = await renderFrame(45);
  const start = await renderFrame(0);
  const end = await renderFrame(89);

  assert.equal(first.image.width, 1920);
  assert.equal(first.image.height, 1080);
  assert.equal(first.image.data.length, 1920 * 1080 * 4);

  // 1. A real WebGL scene was drawn: lots of bright pixels plus the teal/indigo bars.
  const stats = analyze(first.image);
  assert.ok(stats.brightPixels > 30000, `expected 3D scene + type, got ${stats.brightPixels} bright pixels`);
  assert.ok(stats.tealPixels > 15000, `expected Teal 3D bars, got ${stats.tealPixels} teal pixels`);
  assert.ok(stats.meanLuminance > 8, `image looks black (mean luminance ${stats.meanLuminance})`);

  // 2. Same frame, repeated render -> byte-identical PNG and pixels.
  const hashA = createHash('sha256').update(first.buffer).digest('hex');
  const hashB = createHash('sha256').update(second.buffer).digest('hex');
  assert.equal(hashA, hashB, 'the same frame must render identically across renders');
  assert.equal(compareImages(first.image, second.image).identical, true);

  // 3. Different frames differ: camera orbit, bar growth and reveals all advance.
  const startVsFirst = compareImages(start.image, first.image);
  const firstVsEnd = compareImages(first.image, end.image);
  assert.ok(startVsFirst.changedRatio > 0.05, `frame 0 vs 45 should differ visibly (changed ${startVsFirst.changedRatio})`);
  assert.ok(firstVsEnd.changedRatio > 0.02, `frame 45 vs 89 should differ visibly (changed ${firstVsEnd.changedRatio})`);
  assert.ok(analyze(start.image).brightPixels < stats.brightPixels, 'bars/title should be dimmer at frame 0');

  // 4. Editable props reach the WebGL scene (accent color + title + camera speed).
  const edited = await renderFrame(45, {
    sceneProps: {
      title: 'PROPS DRIVE THE SCENE',
      accentColor: '#ff7a45',
      secondaryColor: '#ffd166',
      backgroundColor: '#1b0b05',
      cameraOrbit: 0,
      speed: 2,
    },
  });
  const editedStats = analyze(edited.image);
  assert.ok(editedStats.orangePixels > 5000, `edited accent color must reach 3D bars, got ${editedStats.orangePixels} orange pixels`);
  assert.ok(compareImages(first.image, edited.image).changedRatio > 0.05, 'edited props must change the rendered frame');

  // 5. transparentBackground prop yields a genuinely transparent PNG.
  const transparent = await renderFrame(45, { sceneProps: { transparentBackground: true } });
  assert.equal(transparent.image.colorType, 6, 'transparent render should be RGBA');
  const transparentStats = analyze(transparent.image);
  assert.ok(transparentStats.transparentPixels > 1920 * 1080 * 0.2, `expected transparent background, got ${transparentStats.transparentPixels} transparent pixels`);

  // 6. Preview (@remotion/player) parity: bundle a real Player page, seek it to
  // frame 45 in headless Chrome, screenshot the viewport and compare pixels
  // with the renderStill export of the same frame.
  await esbuild.build({
    entryPoints: [PREVIEW_ENTRY],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['chrome120'],
    jsx: 'automatic',
    outfile: path.join(previewDir, 'preview.js'),
    loader: { '.frag': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'warning',
  });
  await writeFile(
    path.join(previewDir, 'index.html'),
    '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#000;width:1920px;height:1080px;overflow:hidden}#root{width:1920px;height:1080px}</style></head><body><div id="root"></div><script type="module" src="/preview.js"></script></body></html>',
  );
  previewServer = createServer(async (request, response) => {
    const name = request.url === '/' ? 'index.html' : String(request.url).slice(1).split('?')[0];
    try {
      const body = await readFile(path.join(previewDir, name));
      response.writeHead(200, { 'Content-Type': name.endsWith('.js') ? 'text/javascript' : 'text/html' });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('not found');
    }
  });
  await new Promise((resolve) => previewServer.listen(0, '127.0.0.1', resolve));
  const previewPort = previewServer.address().port;
  const previewPage = await browser.newPage({
    context: {},
    logLevel: 'error',
    indent: false,
    pageIndex: 0,
    onBrowserLog: null,
    onLog: () => undefined,
  });
  await previewPage.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  await previewPage.goto({ url: `http://127.0.0.1:${previewPort}/`, timeout: 120000 });
  const previewStart = Date.now();
  for (;;) {
    const state = await previewPage.evaluate(() => ({
      ready: Boolean(window.__MG3D_PREVIEW_READY__),
      error: window.__MG3D_PREVIEW_ERROR__ ?? null,
      canvases: document.querySelectorAll('canvas').length,
    }));
    if (state.error) throw new Error(`preview failed: ${state.error}`);
    if (state.ready) {
      assert.equal(state.canvases, 1, 'Player preview should mount exactly one WebGL canvas');
      break;
    }
    if (Date.now() - previewStart > 60000) throw new Error('timed out waiting for the Player preview');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  const screenshot = await previewPage._client().send('Page.captureScreenshot', {
    format: 'png',
    clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 1 },
    captureBeyondViewport: false,
    fromSurface: true,
  });
  const previewImage = decodePng(Buffer.from(screenshot.value.data, 'base64'));
  const parity = compareImages(first.image, previewImage);
  assert.ok(
    parity.changedRatio < 0.0005,
    `Player preview and renderStill export must match (changed ratio ${parity.changedRatio}, mean diff ${parity.meanAbsDiff})`,
  );

  // 7. Video export: encode a short span through the headless render pipeline
  // (renderMedia) and probe the output stream.
  const videoOutput = path.join(previewDir, 'mg3d-export.mp4');
  await renderMedia({
    composition,
    serveUrl: bundleDir,
    codec: 'h264',
    outputLocation: videoOutput,
    frameRange: [40, 50],
    imageFormat: 'jpeg',
    jpegQuality: 85,
    crf: 18,
    concurrency: 2,
    overwrite: true,
    puppeteerInstance: browser,
    browserExecutable,
    chromiumOptions,
    timeoutInMilliseconds: 120000,
    logLevel: 'error',
  });
  const video = await readFile(videoOutput);
  assert.ok(video.length > 20000, `encoded video looks empty (${video.length} bytes)`);
  const ffprobePath = createRequire(import.meta.url)('@ffprobe-installer/ffprobe').path;
  const probe = JSON.parse(execFileSync(ffprobePath, [
    '-v', 'error',
    '-show_entries', 'stream=codec_name,width,height,nb_frames',
    '-of', 'json',
    videoOutput,
  ], { encoding: 'utf8' }));
  const videoStream = probe.streams.find((stream) => stream.codec_name === 'h264');
  assert.ok(videoStream, 'video export must contain an H.264 stream');
  assert.equal(videoStream.width, 1920);
  assert.equal(videoStream.height, 1080);
  assert.ok(Number(videoStream.nb_frames) >= 10, `expected a multi-frame video, got ${videoStream.nb_frames} frames`);

  console.log(JSON.stringify({
    verify: 'mg-3d-render',
    gl: GL_BACKEND,
    composition: { id: COMPOSITION_ID, ...composition },
    repeatedRenderSha256: hashA,
    stats,
    editedStats,
    transparentPixels: transparentStats.transparentPixels,
    frameDiff: { startVsMid: startVsFirst.changedRatio, midVsEnd: firstVsEnd.changedRatio },
    previewExportParity: parity,
    videoExport: {
      codec: videoStream.codec_name,
      width: videoStream.width,
      height: videoStream.height,
      frames: Number(videoStream.nb_frames),
      bytes: video.length,
    },
  }, null, 2));
} finally {
  if (browser) await browser.close({ silent: true }).catch(() => undefined);
  if (previewServer) previewServer.close();
  await rm(bundleDir, { recursive: true, force: true }).catch(() => undefined);
  await rm(previewDir, { recursive: true, force: true }).catch(() => undefined);
}
