// Production split-chunk regression: template hook initialization and audio playback.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { openBrowser } from '@remotion/renderer';
const root = process.cwd();
const out = await mkdtemp(path.join(tmpdir(), 'occ-template-production-'));
let server;
let browser;
try {
  await build({ configFile: path.join(root, 'config/vite.config.ts'), logLevel: 'error',
    build: { outDir: out, emptyOutDir: true, copyPublicDir: false,
      rolldownOptions: { input: path.join(root, 'remotion/template-host-production.verify.html') } } });
  const project = process.env.OCC_PREVIEW_FIXTURE ? JSON.parse(await readFile(process.env.OCC_PREVIEW_FIXTURE, 'utf8')) : null;
  const timeline = project ? project.timelines.find((entry) => entry.id === project.activeTimelineId) ?? project.timelines[0] : null;
  const state = timeline ? { ...timeline, assets: project.assets } : {
    fps: 30, width: 640, height: 360, selectedId: null,
    trackOrder: ['video', 'audio'], tracks: { video: { kind: 'video' }, audio: { kind: 'audio' } },
    items: [
      { id: 'graphic', kind: 'motion-graphic', track: 'video', startFrame: 0, durationInFrames: 120,
        width: 640, height: 360, props: {}, code: 'const Graphic = ({item}) => <AbsoluteFill style={{backgroundColor:"white", color:"black"}}>Production frame {useCurrentFrame()}</AbsoluteFill>;' },
      { id: 'voice', kind: 'audio', track: 'audio', startFrame: 0, durationInFrames: 120, src: '/fixture.wav', volume: 1 },
    ],
  };
  // Silence is only a decoder/transport fixture, never an external TTS request.
  const wav = Buffer.alloc(44 + 24_000 * 2 * 4);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24_000, 24); wav.writeUInt32LE(48_000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  const serveBytes = (req, res, bytes) => {
    res.setHeader('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range) {
      const start = Number(range[1]);
      const end = Math.min(bytes.length - 1, range[2] ? Number(range[2]) : bytes.length - 1);
      if (start > end) { res.statusCode = 416; res.end(); return; }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${bytes.length}`);
      res.setHeader('Content-Length', end - start + 1);
      res.end(bytes.subarray(start, end + 1));
    } else { res.setHeader('Content-Length', bytes.length); res.end(bytes); }
  };
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/fixture.json') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(state)); return; }
      if (url.pathname === '/fixture.wav') { res.setHeader('Content-Type', 'audio/wav'); serveBytes(req, res, wav); return; }
      const media = url.pathname.startsWith('/media/uploads/') && process.env.OCC_PREVIEW_MEDIA_DIR;
      const font = url.pathname.startsWith('/fonts/');
      const file = font ? path.resolve(root, 'assets', '.' + url.pathname) : media ? path.join(process.env.OCC_PREVIEW_MEDIA_DIR, path.basename(url.pathname))
        : path.resolve(out, '.' + decodeURIComponent(url.pathname));
      if (!font && !media && !file.startsWith(out + path.sep)) { res.statusCode = 404; res.end(); return; }
      res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : file.endsWith('.wav') ? 'audio/wav' : file.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream');
      const bytes = await readFile(file); serveBytes(req, res, bytes);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  browser = await openBrowser('chrome');
  const page = await browser.newPage({ context: {}, logLevel: 'error', indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => undefined });
  await page.goto({ url: `http://127.0.0.1:${server.address().port}/remotion/template-host-production.verify.html`, timeout: 60_000 });
  const read = () => page.evaluate(() => ({ error: window.__productionError, ready: !!window.__productionPreview,
    frame: window.__productionPreview?.frame(), text: document.body.innerText.slice(0, 500),
    audio: [...document.querySelectorAll('audio')].filter((a) => a.currentSrc).map((a) => ({ ready: a.readyState, time: a.currentTime, paused: a.paused, muted: a.muted, volume: a.volume })) }));
  let before;
  for (let i = 0; i < 150; i++) {
    before = await read(); assert.equal(before.error, undefined, JSON.stringify(before));
    if (before.ready && before.text) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(before.text, 'composition must draw text before playback');
  await page._client().send('Runtime.evaluate', { expression: 'window.__productionPreview.play()', userGesture: true, awaitPromise: true });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const after = await read();
  assert.equal(after.error, undefined, JSON.stringify(after));
  assert.ok(after.frame > before.frame, JSON.stringify(after));
  assert.ok(after.audio.some((a) => a.ready >= 2 && a.time > 0 && !a.paused && !a.muted && a.volume > 0), JSON.stringify(after));
  console.log('PASS: production template globals, visible composition, advancing playback and unmuted audio decoder.', JSON.stringify(after));
  // Use a local, seekable clip so the drift check doesn't depend on network timing.
  const video = path.join(out, 'transition.webm');
  execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=96x54:rate=30:duration=8',
    '-c:v', 'libvpx', '-g', '10', '-threads', '2', video]);
  const src = 'data:video/webm;base64,' + (await readFile(video)).toString('base64');
  const result = await page.evaluate((url) => window.__productionPreview.checkTransition(url), src);
  assert.equal(result.pauses, 0, 'correcting a late transition must not pause the Player');
  assert.ok(result.drift.every((seconds) => seconds < 0.15), JSON.stringify(result));
  console.log('PASS: both late transition inputs caught up during playback.', JSON.stringify(result));
} finally {
  if (browser) await browser.close({ silent: true });
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(out, { recursive: true, force: true });
}
