import { execFile } from 'node:child_process';
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnMediaProcess } from '../media-process.ts';
import { uploadDir } from '../media-dir.ts';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { VIDEO_STYLES } from '../../src/library/videoStyleCatalog.ts';
import type { validateStyledScenes } from './styled-video-render.ts';

type Scene = ReturnType<typeof validateStyledScenes>[number];
type CatalogStyle = { id: string; name: string; sourceGroup?: string; sourceDetails?: Record<string, any> };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PACKS = join(ROOT, 'vendor/style-packs');

function selected(styleId: string): CatalogStyle {
  const style = VIDEO_STYLES.find((item) => item.id === styleId) as CatalogStyle | undefined;
  if (!style) throw new Error('Phong cách được chọn không còn trong danh mục.');
  return style;
}

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}, timeoutMs = 12 * 60_000): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawnMediaProcess(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform === 'linux' });
    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); });
    child.stderr?.on('data', (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); });
    let timedOut = false;
    const signalTree = (signal: NodeJS.Signals) => {
      if (process.platform === 'linux' && child.pid) { try { process.kill(-child.pid, signal); return; } catch { /* fall back to the direct child */ } }
      child.kill(signal);
    };
    const timer = setTimeout(() => { timedOut = true; signalTree('SIGTERM'); setTimeout(() => signalTree('SIGKILL'), 5000).unref(); }, timeoutMs);
    child.once('error', (error) => { clearTimeout(timer); rejectPromise(error); });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (timedOut) rejectPromise(new Error(`${command} timed out after ${Math.round(timeoutMs / 1000)} seconds`));
      else if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${command} stopped with code ${code}: ${output}`));
    });
  });
}

function probe(file: string): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => execFile(ffprobeBin(), ['-v','error','-show_entries','format=duration','-of','csv=p=0',file], { timeout: 30_000 },
    (error, stdout) => {
      const duration = Number.parseFloat(String(stdout).trim());
      if (error || !Number.isFinite(duration) || duration <= 0) rejectPromise(error ?? new Error('ffprobe did not find a video duration'));
      else resolvePromise(duration);
    }));
}

async function publish(file: string, prefix: string): Promise<{ url: string; durationSeconds: number; sizeBytes: number }> {
  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  const bytes = await readFile(file);
  const name = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2,8)}.mp4`;
  await writeFile(join(dir, name), bytes, { flag: 'wx' });
  return { url: '/media/uploads/' + name, durationSeconds: Math.round((await probe(file)) * 100) / 100, sizeBytes: bytes.length };
}

async function burnSceneCaptions(input: string, scenes: Scene[], duration: number, work: string, prefix: string, loop = false) {
  const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
  await access(font);
  let start = 0;
  const filters: string[] = [];
  for (const [index, scene] of scenes.entries()) {
    const end = Math.min(duration, start + scene.seconds);
    const file = join(work, `caption-${index}.txt`);
    const words = scene.caption.replace(/\r?\n/g, ' ').trim().split(/\s+/);
    const captionLines: string[] = [];
    for (const word of words) {
      const last = captionLines.length - 1;
      // Keep overlays inside the safe area on both 720p and 1080p source renders;
      // character-count 32 clipped long Vietnamese words in Motion Pack samples.
      if (last < 0 || `${captionLines[last]} ${word}`.trim().length > 22) captionLines.push(word);
      else captionLines[last] += ` ${word}`;
    }
    await writeFile(file, captionLines.join('\n'), 'utf8');
    // Paths are generated under a colon-free temporary directory; drawtext reads UTF-8
    // from a file so punctuation in customer captions never becomes filter syntax.
    filters.push(`drawtext=fontfile=${font}:textfile=${file}:expansion=none:fontcolor=white:fontsize=h/27:borderw=3:bordercolor=black:x=(w-text_w)/2:y=h-text_h-48:enable='between(t\\,${start}\\,${end})'`);
    start = end;
  }
  const output = join(work, `${prefix}-captions.mp4`);
  await run(ffmpegBin(), [
    '-nostdin','-v','error','-y', ...(loop ? ['-stream_loop','-1'] : []), '-i',input,
    '-t',String(duration),'-vf',filters.join(','),'-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-crf','24',
    '-c:a','aac','-b:a','128k',
    '-pix_fmt','yuv420p','-movflags','+faststart',output,
  ], work);
  return output;
}

async function addSceneNarration(input: string, scenes: Scene[], duration: number, work: string, prefix: string) {
  const voices: Record<string, string> = { vi:'vi-vn-x-south', en:'en-us', zh:'zh', ja:'ja', ko:'ko', es:'es', fr:'fr', de:'de' };
  const args = ['-nostdin','-v','error','-y','-i',input];
  for (const [index, scene] of scenes.entries()) {
    const voice = join(work, `${prefix}-narration-${index}.wav`);
    await run('/usr/bin/espeak-ng',['-v',voices[scene.language ?? 'vi'] ?? voices.vi!,'-s','185','-a','150','-w',voice,scene.narration],work);
    args.push('-i',voice);
  }
  const hasSourceAudio = await new Promise<boolean>((resolvePromise) => execFile(ffprobeBin(),
    ['-v','error','-select_streams','a:0','-show_entries','stream=codec_type','-of','csv=p=0',input],
    { timeout:30_000 }, (_error, stdout) => resolvePromise(String(stdout).trim().length > 0)));
  let start = 0;
  const filters: string[] = [];
  for (const [index, scene] of scenes.entries()) {
    const delay = Math.round(start * 1000);
    filters.push(`[${index + 1}:a]adelay=${delay}|${delay},apad=whole_dur=${duration}[voice${index}]`);
    start += scene.seconds;
  }
  const voiceInputs = scenes.map((_, index) => `[voice${index}]`).join('');
  const mixInputs = hasSourceAudio ? `[0:a]volume=0.25[bed];${voiceInputs}[bed]` : voiceInputs;
  const totalInputs = scenes.length + (hasSourceAudio ? 1 : 0);
  filters.push(`${mixInputs}amix=inputs=${totalInputs}:duration=longest:normalize=0,alimiter=limit=0.95[a]`);
  const output = join(work,`${prefix}-narrated.mp4`);
  args.push('-filter_complex',filters.join(';'),'-map','0:v:0','-map','[a]','-t',String(duration),
    '-c:v','copy','-c:a','aac','-b:a','128k','-movflags','+faststart',output);
  await run(ffmpegBin(),args,work);
  return output;
}

async function publishSourceSceneVideo(input: string, scenes: Scene[], duration: number, work: string, prefix: string, loop = false) {
  const captioned = await burnSceneCaptions(input,scenes,duration,work,prefix,loop);
  return publish(await addSceneNarration(captioned,scenes,duration,work,prefix),prefix);
}

async function renderArtMotion(style: CatalogStyle, scenes: Scene[], duration: number) {
  const root = join(PACKS, 'art-motion', 'scripts/engine');
  const work = await mkdtemp(join(tmpdir(), 'occ-art-motion-'));
  try {
    const details = style.sourceDetails ?? {};
    const sourceStyleId = String(details.sourceStyleId ?? details.id ?? '');
    if (!/^[a-z0-9_]+$/.test(sourceStyleId)) throw new Error(`Art Motion source scene is missing for ${style.id}`);
    const output = join(work, 'render.mp4');
    const uv = process.env.ART_MOTION_UV_BIN || (process.platform === 'linux' ? '/root/.local/bin/uv' : 'uv');
    // Render the pinned upstream scene itself. The former adapter selected one of
    // five generic grammars and therefore did not execute the selected style.
    await run(uv, ['run','--with','playwright','python','render.py','--film','gallery','--solo',sourceStyleId,
      '--no-counter','--from','0','--to',String(duration),'--fps','30','--out',output], root,
      { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || join(process.env.HOME || '/root','.cache/ms-playwright') });
    return await publishSourceSceneVideo(output,scenes,duration,work,'art-motion');
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

async function renderOpenVideoHarness(style: CatalogStyle, scenes: Scene[], duration: number) {
  const root = join(PACKS, 'open-video-harness');
  const work = await mkdtemp(join(tmpdir(), 'occ-open-video-harness-'));
  try {
    const slug = String(style.sourceDetails?.slug ?? '');
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error(`OpenVideoHarness source slug is missing for ${style.id}`);
    const source = join(root, 'styles', slug);
    await access(join(source, 'swatch.js'));
    await cp(source, join(work, slug), { recursive: true });
    const sourceDir = join(work, slug);
    const uv = process.env.OPEN_VIDEO_HARNESS_UV_BIN || (process.platform === 'linux' ? '/root/.local/bin/uv' : 'uv');
    // Execute the selected upstream swatch and its source component. The former adapter drew
    // one generic title-card canvas and ignored the 43 per-style source scenes entirely.
    await run(uv, ['run','--with','playwright','python','tools/swatch_render.py',sourceDir,'--workers','1','--timeout','600'], root,
      { PATH: `${dirname(uv)}:${process.env.PATH || ''}`,
        PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || join(process.env.HOME || '/root','.cache/ms-playwright') }, 12 * 60_000);
    const native = join(sourceDir, 'media', 'swatch.mp4');
    return { ...(await publishSourceSceneVideo(native,scenes,duration,work,'open-video',true)), sourceRenderer: `OpenVideoHarness/${slug}` };
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

async function renderAnimationStyles(style: CatalogStyle, scenes: Scene[], duration: number) {
  const source = join(PACKS, 'animation-styles'), work = await mkdtemp(join(tmpdir(), 'occ-animation-styles-'));
  try {
    await cp(join(source, 'src'), join(work, 'src'), { recursive: true });
    await symlink(join(source, 'node_modules'), join(work, 'node_modules'), 'dir');
    const nativeId = String(style.sourceDetails?.sourceStyleId ?? '');
    const sceneJson = JSON.stringify(scenes).replaceAll('<', '\\u003c');
    const module = `import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { STYLES } from "../catalog";
const D=${sceneJson};
const SID=${JSON.stringify(nativeId)};
const Entry=STYLES.find((s)=>s.id===SID);
const Native=Entry?.component;
const Starts=D.map((_,i)=>D.slice(0,i).reduce((n,s)=>n+s.seconds*30,0));
export const NativeStyledFilm:React.FC=()=>{const f=useCurrentFrame();let k=0;while(k+1<D.length&&f>=Starts[k+1])k++;const s=D[k];return <AbsoluteFill style={{background:"#101014"}}>
{D.map((item,i)=><Sequence key={i} from={Starts[i]} durationInFrames={item.seconds*30}>{Native?<Native/>:null}</Sequence>)}
<AbsoluteFill style={{justifyContent:"center",padding:"8%",boxSizing:"border-box",background:"linear-gradient(90deg,rgba(0,0,0,.78),rgba(0,0,0,.08))"}}>
<div style={{fontFamily:"Arial,sans-serif",fontWeight:800,fontSize:72,color:"#fff",maxWidth:"86%",lineHeight:1.12,textShadow:"0 3px 18px rgba(0,0,0,.5)"}}>{s.title}</div>
<div style={{fontFamily:"Arial,sans-serif",fontSize:34,color:"#fff",marginTop:34,maxWidth:"82%",lineHeight:1.38,textShadow:"0 2px 14px rgba(0,0,0,.5)"}}>{s.caption}</div>
<div style={{position:"absolute",bottom:82,left:"8%",width:"84%",height:7,background:"rgba(255,255,255,.28)"}}><div style={{height:"100%",width:(100*f/${duration*30})+"%",background:"#ff8650"}}/></div>
</AbsoluteFill></AbsoluteFill>};
`;
    await writeFile(join(work, 'src/films/native-style.tsx'), module);
    await writeFile(join(work, 'src/films/index.ts'), `import type React from "react"; import { NativeStyledFilm } from "./native-style"; export type Film={id:string;component:React.FC;durationInFrames?:number;width?:number;height?:number}; export const FILMS:Film[]=[{id:"native-style",component:NativeStyledFilm,durationInFrames:${duration*30},width:1080,height:1350}];\n`);
    const output = join(work, 'render.mp4');
    await run(join(source, 'node_modules/.bin/remotion'), ['render','src/index.ts','native-style',output,'--codec=h264','--pixel-format=yuv420p','--crf=23','--muted','--scale=1'], work, {}, 12 * 60_000);
    return await publishSourceSceneVideo(output,scenes,duration,work,'animation-style');
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

async function renderMotionPack(style: CatalogStyle, scenes: Scene[], duration: number) {
  const root = join(PACKS, 'motion-pack'), work = await mkdtemp(join(tmpdir(), 'occ-motion-pack-'));
  try {
    const nativeLength = [10,15,30].find((n) => n >= duration);
    if (!nativeLength) throw new Error('Motion Pack hiện hỗ trợ clip tối đa 30 giây.');
    await run(process.execPath, [join(root,'tools/mp.mjs'),'new','ad',work], root, {}, 60_000);
    const d=style.sourceDetails??{}, palette=d.palette??{}, type=d.type?.presets??{}, tx=d.transitions?.by_reason??{}, sound=d.sound??{};
    const captions=scenes.map(s=>s.caption), proof=scenes.slice(3).map(s=>({text:s.caption,source:'Nội dung khách cung cấp'}));
    const project={
      version:1,template:'ad',aspects:['16:9'],
      brand:{name:(scenes[2]?.title||scenes[0]?.title||style.name).slice(0,40),accent:palette.accent||'#4a18ed',ink:palette.ink||'#111111',paper:palette.paper||'#f5f2ea',muted:palette.muted||'#5d5850',url:'',cta:(scenes.at(-1)?.caption||'Tìm hiểu thêm').slice(0,40)},
      text:{headline:captions[0]||scenes[0]?.title||style.name,problem:captions.slice(1,3),product:scenes[2]?.caption||captions[2]||''},
      claims:proof,
      playbook:{format:'ad',style:String(d.id||style.id)},
      overrides:{ad:{length:nativeLength,aspect:'16:9',plates:false,type:{headline:type.headline||'type/scaleSlam',card:type.card||'type/maskRise',end:type.end||'type/elasticPop',sub:type.sub||'type/blurIn'},
        transitions:{'hook>problem':[tx.EMOTION||'transitions/smash','EMOTION: scene change'],'problem>product':[tx.ENERGY||'transitions/whip','ENERGY: product reveal'],'product>proof':[tx.STORY||'transitions/push','STORY: explain the benefit'],'proof>cta':[tx.RHYTHM||'transitions/dip-to-black','RHYTHM: end card']},music:sound.bed||null}}
    };
    await writeFile(join(work,'project.json'),JSON.stringify(project,null,2));
    const pyBin=process.env.MOTION_PACK_PYTHON_BIN||'/tmp/motion-pack-render-venv/bin';
    const pptr=process.env.PUPPETEER_CORE_DIR||join(PACKS,'open-video-harness/engines/ClaudeAnimationBase/node_modules');
    const versions=await readdir('/root/.cache/hyperframes/chrome/chrome-headless-shell').catch(()=>[]);
    const latest=versions.filter(x=>/^linux-/.test(x)).sort().at(-1);
    const browser=latest?join('/root/.cache/hyperframes/chrome/chrome-headless-shell',latest,'chrome-headless-shell-linux64/chrome-headless-shell'):'';
    const env={PATH:pyBin+':/root/.local/bin:'+process.env.PATH,PUPPETEER_CORE_DIR:pptr,PRODUCER_LOW_MEMORY_MODE:'1',...(browser?{HYPERFRAMES_BROWSER_PATH:browser}:{})};
    await run(process.execPath,[join(root,'tools/mp.mjs'),'render','--dir',work,'--template','ad','--aspect','16:9','--crf','27'],root,env,12*60_000);
    const native=join(work,'renders','ad-16x9.mp4'), output=join(work,'final.mp4');
    if (Math.abs(duration-nativeLength)>0.01) {
      await run(ffmpegBin(),['-nostdin','-v','error','-y','-i',native,'-t',String(duration),'-c:v','libx264','-preset','veryfast','-crf','24','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',output],work);
      return await publishSourceSceneVideo(output,scenes,duration,work,'motion-pack');
    }
    return await publishSourceSceneVideo(native,scenes,duration,work,'motion-pack');
  } finally { await rm(work,{recursive:true,force:true}).catch(()=>{}); }
}

export async function renderNativeStyledScenes(styleId: string, sourceGroup: string, input: unknown, duration: number) {
  const style=selected(styleId);
  if ((style.sourceGroup??'original-99')!==sourceGroup) throw new Error('Nhóm engine không khớp phong cách đã chọn.');
  const scenes=input as Scene[];
  if (sourceGroup==='art-motion') return { ...await renderArtMotion(style,scenes,duration), renderer:'Art Motion' };
  if (sourceGroup==='open-video-harness') return { ...await renderOpenVideoHarness(style,scenes,duration), renderer:'OpenVideoHarness' };
  if (sourceGroup==='animation-styles') return { ...await renderAnimationStyles(style,scenes,duration), renderer:'Animation Styles' };
  if (sourceGroup==='motion-pack') return { ...await renderMotionPack(style,scenes,duration), renderer:'Motion Pack' };
  throw new Error('No source renderer is registered for this style group.');
}
