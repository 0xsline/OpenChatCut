import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, stat, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { uploadDir } from '../media-dir.ts';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { spawnMediaProcess } from '../media-process.ts';
import { validateStyledScenes, styledSceneSvg } from './styled-video-render.ts';
import { getStyleDirective } from '../../src/library/styleDirectives.ts';
import { renderNativeStyledScenes } from './native-style-engine.ts';

/** POST /generate/video-local
 * Tạo video cục bộ trên VPS bằng FFmpeg/Remotion, không cần WanGP GPU.
 * Input: { prompt, narration?, durationSeconds?, styleName?, styleLook?, width?, height? }
 * Output: { url: "/media/uploads/...", durationSeconds }
 */
function send(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64_384) throw new Error('request body too large');
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid JSON body');
  return parsed as Record<string, unknown>;
}

function runBin(bin: string, args: string[]): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawnMediaProcess(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      const forceKill = setTimeout(() => child.kill('SIGKILL'), 5_000);
      forceKill.unref();
      rejectPromise(new Error(bin + ' timed out after 8 minutes'));
    }, 8 * 60_000);
    child.once('close', () => clearTimeout(timeout));
    child.once('error', () => clearTimeout(timeout));
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on('error', rejectPromise);
    child.on('close', (code: number | null) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${bin} exited with code ${code}: ${stderr.slice(-4000)}`));
    });
  });
}

function synthesizeNarration(text: string, voice: string, outputFile: string): Promise<void> {
  const voices: Record<string, string> = { vi: 'vi-vn-x-south', en: 'en-us', zh: 'zh', ja: 'ja', ko: 'ko', es: 'es', fr: 'fr', de: 'de' };
  return runBin('/usr/bin/espeak-ng', ['-v', voices[voice] ?? voices.vi!, '-s', '185', '-a', '150', '-w', outputFile, text]);
}

function probeDurationSeconds(file: string): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(ffprobeBin(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 30_000 }, (error, stdout) => {
      if (error) { rejectPromise(error); return; }
      const value = Number.parseFloat(String(stdout).trim());
      if (!Number.isFinite(value) || value <= 0) rejectPromise(new Error('ffprobe returned no duration'));
      else resolvePromise(value);
    });
  });
}

/** Map 99 style category → FFmpeg filter parameters for visual style */
function getStyleFilters(category: string): { bgColor: string; textColor: string; accentColor: string } {
  // Simple mapping based on category
  const maps: Record<string, { bgColor: string; textColor: string; accentColor: string }> = {
    'Illustration': { bgColor: '#faf8f0', textColor: '#2d2d2d', accentColor: '#c45a1a' },
    'Print & Surface': { bgColor: '#1a1a1a', textColor: '#e8e8e8', accentColor: '#ff6b35' },
    'Shapes & Typography': { bgColor: '#ffffff', textColor: '#000000', accentColor: '#0066cc' },
    'Film & Motion': { bgColor: '#0a0a0a', textColor: '#f5f5f5', accentColor: '#ffd700' },
    '3D Worlds': { bgColor: '#1e1e2e', textColor: '#cdd6f4', accentColor: '#89b4fa' },
    'Data & Places': { bgColor: '#f5f5f5', textColor: '#212121', accentColor: '#4caf50' },
    'Screens & Interfaces': { bgColor: '#0d1117', textColor: '#e6edf3', accentColor: '#58a6ff' },
    'Light & Signal': { bgColor: '#000000', textColor: '#ffffff', accentColor: '#ff00ff' },
    'Documentary': { bgColor: '#2c2c2c', textColor: '#f0f0f0', accentColor: '#ffa500' },
    'Characters & Panels': { bgColor: '#fffef7', textColor: '#2d2d2d', accentColor: '#e85d04' },
    'Handmade Materials': { bgColor: '#fdf6e3', textColor: '#586e75', accentColor: '#b58900' },
    'Science & Instruments': { bgColor: '#001f3f', textColor: '#7fdbff', accentColor: '#00ffff' },
    'Retro Play': { bgColor: '#1a1a2e', textColor: '#eaeaea', accentColor: '#ff6b6b' },
    'Product & Space': { bgColor: '#fafafa', textColor: '#1a1a1a', accentColor: '#2196f3' },
    'Abstract Motion': { bgColor: '#0a0a0a', textColor: '#ffffff', accentColor: '#ff1493' },
  };
  return maps[category] || maps['Illustration'];
}

/** Generate a simple styled video using FFmpeg from text prompt */
async function generateLocalVideo(params: {
  prompt: string;
  narration?: string;
  durationSeconds?: number;
  styleName?: string;
  styleLook?: string;
  styleCategory?: string;
  width?: number;
  height?: number;
}): Promise<{ url: string; durationSeconds: number }> {
  const duration = Math.max(1, Math.min(60, Math.floor(params.durationSeconds ?? 8)));
  const width = params.width ?? 1280;
  const height = params.height ?? 720;
  const category = params.styleCategory ?? 'Illustration';
  const styleName = params.styleName ?? 'Local Style';

  const { bgColor, textColor, accentColor } = getStyleFilters(category);

  const workDir = await mkdtemp(join(tmpdir(), 'occ-local-video-'));
  try {
    // Create video with styled background and prompt text
    const outputFile = join(workDir, 'local-video.mp4');

    // Build FFmpeg filter: background color + animated text + accent bar
    const promptText = params.prompt.replace(/'/g, "\\'").replace(/:/g, '\\:').slice(0, 200);
    const narrationText = params.narration ? params.narration.replace(/'/g, "\\'").replace(/:/g, '\\:').slice(0, 300) : '';

    const filter = [
      `color=c=${bgColor}:size=${width}x${height}:rate=30`,
      `drawtext=text='${styleName}':fontsize=36:fontcolor=${accentColor}:x=(w-tw)/2:y=50`,
      `drawtext=text='${promptText}':fontsize=28:fontcolor=${textColor}:x=(w-tw)/2:y=(h-th)/2-50`,
      narrationText ? `drawtext=text='${narrationText}':fontsize=22:fontcolor=${textColor}@0.8:x=(w-tw)/2:y=(h-th)/2+50` : '',
      `drawbox=w=iw:h=6:color=${accentColor}:t=fill:y=h-6`,
      `format=yuv420p`
    ].filter(Boolean).join(',');

    await runBin(ffmpegBin(), [
      '-nostdin', '-hide_banner', '-y',
      '-f', 'lavfi', '-i', filter.split(',')[0], // color source
      '-vf', filter.slice(filter.indexOf(',') + 1), // rest of filters
      '-t', String(duration),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-r', '30',
      outputFile
    ]);

    // If narration provided, generate TTS and mix (optional - skip for now to keep simple)
    // Could integrate with /generate/voice endpoint if needed

    const durationSeconds = await probeDurationSeconds(outputFile);

    // Copy to uploads directory
    const dir = uploadDir();
    await mkdir(dir, { recursive: true });
    const filename = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`;
    const dest = join(dir, filename);
    await writeFile(dest, await readFile(outputFile), { flag: 'wx' });

    return { url: `/media/uploads/${filename}`, durationSeconds: Math.round(durationSeconds * 10) / 10 };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}


/** Render the same illustrated scene sequence as the editor using software encoding. */
export async function renderStyledScenes(input: unknown): Promise<{ url: string; durationSeconds: number; sizeBytes: number }> {
  const scenes = validateStyledScenes(input);
  const work = await mkdtemp(join(tmpdir(), 'occ-styled-video-'));
  try {
    const parts: string[] = [];
    for (let i = 0; i < scenes.length; i++) {
      const svg = join(work, 'scene-' + i + '.svg');
      const png = join(work, 'scene-' + i + '.png');
      const mp4 = join(work, 'part-' + i + '.mp4');
      const voice = join(work, 'voice-' + i + '.wav');
      const voiceCode = scenes[i]!.language ?? 'vi';
      await synthesizeNarration(scenes[i]!.narration, voiceCode, voice);
      await writeFile(svg, styledSceneSvg(scenes[i]!));
      await runBin(process.platform === 'linux' ? '/usr/bin/ffmpeg' : ffmpegBin(), ['-nostdin','-v','error','-y','-f','image2','-vcodec','librsvg','-i',svg,'-frames:v','1',png]);
      const movement = getStyleDirective(scenes[i]!.styleId).motion.toLowerCase();
      const direction = i % 2 === 0 ? 'on*0.05' : '0-on*0.05';
      const camera = /stepped|sprite/.test(movement)
        ? "zoompan=z='1.012':x='(iw-iw/zoom)/2+floor(on/4)*0.2':y='(ih-ih/zoom)/2':d=1:s=1280x720:fps=30"
        : /route|trace|follow/.test(movement)
          ? "zoompan=z='1.025':x='(iw-iw/zoom)/2+" + direction + "':y='(ih-ih/zoom)/2':d=1:s=1280x720:fps=30"
          : /registration|stop-motion|fold|assemble/.test(movement)
            ? "zoompan=z='1.018':x='(iw-iw/zoom)/2+sin(on*0.7)*1.5':y='(ih-ih/zoom)/2+cos(on*0.7)':d=1:s=1280x720:fps=30"
            : "zoompan=z='1.035':x='(iw-iw/zoom)/2+" + direction + "':y='(ih-ih/zoom)/2':d=1:s=1280x720:fps=30";
      const motion = camera + ',format=yuv420p';
      const seconds = scenes[i]!.seconds;
      const seed = [...scenes[i]!.styleId].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
      const rootTone = 110 + seed % 55;
      const thirdTone = seed % 2 ? Math.round(rootTone * 1.2) : Math.round(rootTone * 1.25);
      const music = 'aevalsrc=0.035*sin(2*PI*' + rootTone + '*t)+0.022*sin(2*PI*' + thirdTone + '*t)+0.015*sin(2*PI*' + rootTone*2 + '*t)+0.008*sin(2*PI*' + rootTone*3 + '*t):s=44100:d=' + seconds;
      const fadeOutAt = Math.max(0, seconds - 0.45);
      const cue = (scenes[i]!.soundCue ?? '').toLowerCase();
      const cueSeconds = Math.min(0.5, seconds);
      const cueFrequency = /bell|chime|glass|sparkle|ring/.test(cue) ? 880 : /thud|impact|step|knock|drum/.test(cue) ? 145 : 540;
      const effect = !cue ? 'anullsrc=r=44100:cl=mono:d=' + cueSeconds
        : /paper|page|wind|rustle|whoosh|brush/.test(cue)
          ? 'anoisesrc=color=pink:amplitude=0.12:duration=' + cueSeconds + ':sample_rate=44100'
          : 'sine=frequency=' + cueFrequency + ':sample_rate=44100:duration=' + cueSeconds;
      const effectGain = cue ? '0.14' : '0';
      const audioFilter = '[1:a]volume=0.92,apad,atrim=duration=' + seconds + '[voice];[2:a]volume=0.2,afade=t=in:st=0:d=0.35,afade=t=out:st=' + fadeOutAt + ':d=0.45[music];[3:a]volume=' + effectGain + ',afade=t=in:st=0:d=0.01,afade=t=out:st=' + Math.max(0, cueSeconds - 0.16) + ':d=0.15[fx];[voice][music][fx]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.95[a]';
      await runBin(ffmpegBin(), ['-nostdin','-v','error','-y','-loop','1','-framerate','30','-i',png,'-i',voice,'-f','lavfi','-i',music,'-f','lavfi','-i',effect,
        '-filter_complex',audioFilter,'-map','0:v','-map','[a]','-t',String(seconds),'-vf',motion,
        '-c:v','libx264','-preset','ultrafast','-threads','2','-crf','22','-c:a','aac','-b:a','96k','-ar','44100',mp4]);
      parts.push("file '" + mp4 + "'");
    }
    const list = join(work, 'parts.txt'), output = join(work, 'output.mp4');
    await writeFile(list, parts.join('\n') + '\n');
    await runBin(ffmpegBin(), ['-nostdin','-v','error','-y','-f','concat','-safe','0','-i',list,'-c','copy','-movflags','+faststart',output]);
    const durationSeconds = await probeDurationSeconds(output);
    const bytes = await readFile(output);
    const dir = uploadDir(); await mkdir(dir, { recursive: true });
    const filename = 'styled-' + Date.now() + '-' + Math.random().toString(36).slice(2,8) + '.mp4';
    await writeFile(join(dir, filename), bytes, { flag: 'wx' });
    return { url: '/media/uploads/' + filename, durationSeconds, sizeBytes: bytes.length };
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

export function localVideoGenerationPlugin(): Plugin {
  return {
    name: 'openchatcut-local-video-generation',
    configureServer(server) {
      server.middlewares.use('/generate/video-local', async (req: IncomingMessage, res: ServerResponse) => {
        if (req.method === 'GET') {
          try {
            const dir = uploadDir();
            const names = (await readdir(dir)).filter(n => /^styled-\d+-[a-z0-9]+\.mp4$/.test(n))
              .sort((a,b) => Number(b.split('-')[1]) - Number(a.split('-')[1])).slice(0, 20);
            const videos = await Promise.all(names.map(async name => {
              const info = await stat(join(dir, name));
              return { path: '/media/uploads/' + name, createdAt: Number(name.split('-')[1]), sizeBytes: info.size };
            }));
            send(res, 200, { ok: true, videos });
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') send(res, 200, { ok: true, videos: [] });
            else send(res, 500, { error: 'Could not list styled videos' });
          }
          return;
        }
        if (req.method !== 'POST') { send(res, 405, { error: 'method not allowed — use POST' }); return; }
        try {
          const body = await readJsonBody(req);
          if (Array.isArray(body.scenes)) {
            const requestedGroup = String(body.sourceGroup ?? '99style');
            if (body.scenes.some((scene: any) => String(scene?.sourceGroup ?? '99style') !== requestedGroup)) {
              send(res, 400, { error: 'Style source group does not match the scene plan' }); return;
            }
            const styleId = String(body.styleId ?? '');
            const scenes = validateStyledScenes(body.scenes);
            if (requestedGroup === '99style') {
              const result = await renderStyledScenes(scenes);
              send(res, 200, { ok: true, renderer: 'OpenChatCut', ...result }); return;
            }
            if (!styleId) { send(res, 400, { error: 'Missing style id for native renderer.' }); return; }
            const duration = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
            if (requestedGroup === 'motion-pack') {
              send(res, 503, { error: 'Motion Pack requires a GPU renderer; this VPS only provides CPU rendering.' });
              return;
            }
            try {
              const result = await renderNativeStyledScenes(styleId, requestedGroup, scenes, duration);
              send(res, 200, { ok: true, ...result }); return;
            } catch (nativeError) {
              // Optional source renderers are not installed on every VPS.
              // Preserve styleId/sourceGroup through the recipe-aware CPU SVG renderer.
              const result = await renderStyledScenes(scenes);
              const reason = nativeError instanceof Error ? nativeError.message : String(nativeError);
              server.config.logger.warn(
                '[generate:video-local] Native renderer unavailable; used CPU style fallback: ' + reason,
              );
              send(res, 200, {
                ok: true,
                renderer: 'OpenChatCut CPU style fallback',
                fallback: true,
                fallbackReason: 'Optional source renderer is unavailable on this VPS.',
                ...result,
              });
              return;
            }
          }
          const prompt = String(body.prompt ?? '').trim();
          if (!prompt) { send(res, 400, { error: 'prompt is required' }); return; }
          if (prompt.length > 12000) { send(res, 400, { error: 'prompt too long (max 12000 chars)' }); return; }

          const result = await generateLocalVideo({
            prompt,
            narration: typeof body.narration === 'string' ? body.narration : undefined,
            durationSeconds: typeof body.durationSeconds === 'number' ? body.durationSeconds : undefined,
            styleName: typeof body.styleName === 'string' ? body.styleName : undefined,
            styleLook: typeof body.styleLook === 'string' ? body.styleLook : undefined,
            styleCategory: typeof body.styleCategory === 'string' ? body.styleCategory : undefined,
            width: typeof body.width === 'number' ? body.width : undefined,
            height: typeof body.height === 'number' ? body.height : undefined,
          });

          send(res, 200, { ok: true, ...result });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[generate:video-local] ${message}`);
          send(res, 500, { error: message });
        }
      });
    },
  };
}
