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
    const child = spawnMediaProcess(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform === 'linux' });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000); });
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
      else rejectPromise(new Error(`${command} stopped with code ${code}: ${stderr.slice(-4000)}`));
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

async function renderArtMotion(style: CatalogStyle, scenes: Scene[], duration: number) {
  const root = join(PACKS, 'art-motion', 'scripts/engine');
  const work = await mkdtemp(join(tmpdir(), 'occ-art-motion-'));
  try {
    const details = style.sourceDetails ?? {};
    const recipe = String(details.technique ?? details.motifAction ?? style.name).toLowerCase();
    const grammar = /chart|finance|statistic|data/.test(recipe) ? 't3_finance_chart'
      : /equation|math|physics|science|mechanism/.test(recipe) ? 'y1_kurzgesagt'
      : /story|character|cave|history|portrait/.test(recipe) ? 'y4_storytime'
      : /kinetic|type|poster|typography/.test(recipe) ? 'y5_kinetic_type' : 't2_keynote_ui';
    const step = Math.max(1, duration / scenes.length);
    const cues = scenes.map((scene, i) => ({
      at: +(i * step).toFixed(3), kind: i === 0 ? 'title' : 'card', text: scene.title, sub: scene.caption,
      data: { icon: ['layers','chart','clock','bolt','check','play'][i % 6] },
    }));
    const spec = { grammar, duration, fps: 30, width: 1920, height: 1080,
      data: { eyebrow: style.name, title: scenes[0]?.title ?? style.name, subtitle: scenes[0]?.caption ?? '' },
      cues, theme: { styleName: style.name, sourceStyleId: details.sourceStyleId ?? details.id ?? style.id } };
    const specPath = join(work, 'clip.json'), output = join(work, 'render.mp4');
    await writeFile(specPath, JSON.stringify(spec));
    const uv = process.env.ART_MOTION_UV_BIN || (process.platform === 'linux' ? '/root/.local/bin/uv' : 'uv');
    await run(uv, ['run','--with','playwright','python','render.py','--spec',specPath,'--out',output], root,
      { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || join(process.env.HOME || '/root','.cache/ms-playwright') });
    return await publish(output, 'art-motion');
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

async function renderOpenVideoHarness(style: CatalogStyle, scenes: Scene[], duration: number) {
  const engine = join(PACKS, 'open-video-harness/engines/ClaudeAnimationBase');
  const work = await mkdtemp(join(tmpdir(), 'occ-open-video-harness-'));
  try {
    await mkdir(join(work, 'src'), { recursive: true });
    await writeFile(join(work, 'src/config.js'), `const PROJECT = { duration: ${duration}, bpm: 120, offset: 0 };\n`);
    const data = JSON.stringify({ scenes, duration, styleName: style.name, style: style.sourceDetails ?? {} }).replaceAll('<', '\\u003c');
    const html = `<!doctype html><meta charset="utf-8"><canvas id="c" width="1920" height="1080"></canvas><script>
const PROJECT={duration:${duration},bpm:120,offset:0}; const DUR=${duration}, D=${data}, C=document.getElementById('c'), G=C.getContext('2d'), W=1920,H=1080;
const pal=D.style.palette||{}, bg=pal.bg||'#121110', fg=pal.fg||'#f3eee6', accent=pal.accent||'#ffb347', extras=pal.extra||[];
const family=(D.style.fonts&&D.style.fonts.display&&D.style.fonts.display[0])||'Arial';
function wrap(text,max){const out=[];let line='';for(const word of String(text).split(/\\s+/)){const next=line?line+' '+word:word;if(G.measureText(next).width>max&&line){out.push(line);line=word}else line=next}if(line)out.push(line);return out.slice(0,4)}
window.renderAt=(t,type='image/jpeg',quality=.93)=>{G.fillStyle=bg;G.fillRect(0,0,W,H);const idx=Math.min(D.scenes.length-1,Math.floor(t/(D.duration/D.scenes.length)));const s=D.scenes[idx], local=(t/(D.duration/D.scenes.length))-idx, ease=local<.2?local/.2:1;G.save();G.globalAlpha=Math.max(.35,Math.min(1,ease));G.translate((1-ease)*100,0);
G.fillStyle=accent;G.fillRect(130,170,16,660);G.fillStyle=fg;G.font='700 62px '+JSON.stringify(family);G.textBaseline='top';wrap(s.title,1450).forEach((x,i)=>G.fillText(x,190,240+i*78));
G.fillStyle=extras[0]||fg;G.globalAlpha=Math.max(.3,Math.min(1,ease))*.82;G.font='400 38px '+JSON.stringify(family);wrap(s.caption,1400).forEach((x,i)=>G.fillText(x,194,465+i*56));
G.globalAlpha=1;G.fillStyle=accent;G.fillRect(190,820,Math.max(120,1500*local),8);G.fillStyle=fg;G.font='24px monospace';G.fillText(D.styleName+'  '+String(idx+1).padStart(2,'0')+'/'+String(D.scenes.length).padStart(2,'0'),190,875);
G.restore();return C.toDataURL(type,quality)};
window.ready=true;
</script>`;
    await writeFile(join(work, 'studio.html'), html);
    await symlink(join(engine, 'node_modules'), join(work, 'node_modules'), 'dir');
    const output = join(work, 'render.mp4');
    await run(process.execPath, [join(engine, 'render.mjs'), '--clip', '--soft-gl', '--fps=30', '--out=' + output], work,
      { CHROME_PATH: process.env.CHROME_PATH || '/usr/bin/google-chrome' }, 12 * 60_000);
    return await publish(output, 'open-video');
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
    return await publish(output, 'animation-style');
  } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
}

async function renderMotionPack(style: CatalogStyle, scenes: Scene[], duration: number) {
  const gpuDevices = ['/dev/nvidia0', '/dev/dri/renderD128', '/dev/kfd'];
  const gpuReady = await Promise.any(gpuDevices.map(async (device) => { await access(device); return device; })).catch(() => null);
  if (!gpuReady) throw new Error('Motion Pack ch\u01b0a th\u1ec3 render hi\u1ec7u qu\u1ea3 b\u1eb1ng CPU tr\u00ean VPS n\u00e0y (WebGL llvmpipe). C\u1ea7n m\u00e1y d\u1ef1ng c\u00f3 GPU ho\u1eb7c m\u1ed9t b\u1ed9 render CPU ri\u00eang.');
  const root = join(PACKS, 'motion-pack'), work = await mkdtemp(join(tmpdir(), 'occ-motion-pack-'));
  try {
    const nativeLength = [10,15,30].find((n) => n >= duration);
    if (!nativeLength) throw new Error('Motion Pack hiện hỗ trợ clip tối đa 30 giây.');
    await run(process.execPath, [join(root,'tools/mp.mjs'),'new','ad',work], root, {}, 60_000);
    const d=style.sourceDetails??{}, palette=d.palette??{}, type=d.type?.presets??{}, tx=d.transitions?.by_reason??{}, sound=d.sound??{};
    const captions=scenes.map(s=>s.caption), proof=scenes.slice(3).map(s=>({text:s.caption,source:'Nội dung khách cung cấp'}));
    const project={
      version:1,template:'ad',aspects:['16:9'],
      brand:{name:(scenes[2]?.title||scenes[0]?.title||style.name).slice(0,40),accent:palette.accent||'#4a18ed',ink:palette.ink||'#111111',paper:palette.paper||'#f5f2ea',muted:palette.muted||'#5d5850',url:'',cta:(scenes.at(-1)?.caption||'Tìm hiểu thêm').slice(0,80)},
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
      return await publish(output,'motion-pack');
    }
    return await publish(native,'motion-pack');
  } finally { await rm(work,{recursive:true,force:true}).catch(()=>{}); }
}

export async function renderNativeStyledScenes(styleId: string, sourceGroup: string, input: unknown, duration: number) {
  const style=selected(styleId);
  if ((style.sourceGroup??'99style')!==sourceGroup) throw new Error('Nhóm engine không khớp phong cách đã chọn.');
  const scenes=input as Scene[];
  if (sourceGroup==='art-motion') return { ...await renderArtMotion(style,scenes,duration), renderer:'Art Motion' };
  if (sourceGroup==='open-video-harness') return { ...await renderOpenVideoHarness(style,scenes,duration), renderer:'OpenVideoHarness' };
  if (sourceGroup==='animation-styles') return { ...await renderAnimationStyles(style,scenes,duration), renderer:'Animation Styles' };
  if (sourceGroup==='motion-pack') return { ...await renderMotionPack(style,scenes,duration), renderer:'Motion Pack' };
  throw new Error('99 Style uses the built-in OpenChatCut renderer.');
}
