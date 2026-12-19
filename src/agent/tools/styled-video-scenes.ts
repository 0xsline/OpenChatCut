import { VIDEO_STYLES } from '../../library/videoStyleCatalog';
import type { AgentContext } from '../context';
import { execMgCodeTool } from './mg-code-tools';

type Scene = { title: string; caption: string; illustration: string; seconds: number };
const drawings: Record<string, string> = {
  globe: '<circle cx="180" cy="180" r="132"/><ellipse cx="180" cy="180" rx="60" ry="132"/><path d="M48 180 H312 M65 115 Q180 150 295 115 M65 245 Q180 210 295 245"/>',
  conversation: '<path d="M42 72 Q42 45 72 45 H260 Q290 45 290 75 V180 Q290 210 260 210 H140 L85 255 V210 H72 Q42 210 42 180 Z"/><path d="M85 95 H245 M85 130 H215 M85 165 H170 M190 250 H280 L315 285 V215"/>',
  people: '<circle cx="110" cy="105" r="42"/><circle cx="250" cy="105" r="42"/><path d="M35 285 V245 Q35 168 110 168 Q185 168 185 245 V285 Z M175 285 V245 Q175 168 250 168 Q325 168 325 245 V285 Z"/>',
  document: '<path d="M72 35 H230 L290 95 V315 H72 Z M230 35 V95 H290 M105 140 H250 M105 180 H250 M105 220 H220 M105 260 H195"/>',
  compass: '<circle cx="180" cy="180" r="130"/><path d="M180 65 L218 180 L180 295 L142 180 Z M65 180 H105 M255 180 H295 M180 75 V110 M180 250 V285"/>',
  heart: '<path d="M180 292 C135 250 44 193 44 120 C44 52 130 38 180 101 C230 38 316 52 316 120 C316 193 225 250 180 292 Z"/>',
};
const palettes: Record<string, string[]> = {
  Illustration: ['#f5ead3','#473b30','#a95e41','#648579'],
  'Print & Surface': ['#eee0c9','#302c28','#b34d38','#867558'],
  'Shapes & Typography': ['#f1f0e9','#202b37','#2166a5','#db7942'],
  'Film & Motion': ['#172029','#f3e8d5','#e0ad63','#718d9c'],
  '3D Worlds': ['#252640','#f1e8ff','#b19ae8','#72bbbc'],
  'Data & Places': ['#edf0df','#283c31','#487e61','#b68242'],
  'Screens & Interfaces': ['#14212d','#e4f1fa','#4ca5cf','#a9c97d'],
  'Light & Signal': ['#151224','#f5e9ff','#db71e0','#53cddd'],
  Documentary: ['#e5ded0','#302c27','#b66e3e','#657c76'],
  'Characters & Panels': ['#f7edda','#41312e','#cb6946','#65799b'],
  'Handmade Materials': ['#eadbc0','#4d392e','#a2623b','#71876a'],
  'Science & Instruments': ['#142b36','#e4f2ec','#4fc5b5','#ddae65'],
  'Retro Play': ['#282340','#fce6bd','#f17676','#65c6bd'],
  'Product & Space': ['#e9e9e5','#292e35','#467d9c','#ab8a63'],
  'Abstract Motion': ['#191925','#f2edf6','#d75b9b','#65b8ce'],
};

function lines(text: string, width: number, limit: number): string[] {
  const result: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = result.length - 1;
    if (last < 0 || result[last].length + word.length + 1 > width) result.push(word);
    else result[last] += ' ' + word;
  }
  return result.slice(0, limit);
}

/** Produce a regular motion graphic from a scene description using the editor's component contract. */
export function styledSceneCode(scene: Scene, styleId: string): string {
  const style = VIDEO_STYLES.find((s) => s.id === styleId);
  const [paper, ink, accent, secondary] = palettes[style?.category ?? 'Illustration'];
  const drawing = drawings[scene.illustration] ?? drawings.compass;
  const data = JSON.stringify({
    title: lines(scene.title, 24, 3),
    caption: lines(scene.caption, 42, 3),
    paper, ink, accent, secondary,
    pencil: style?.category === 'Illustration' || style?.category === 'Handmade Materials' || style?.category === 'Print & Surface',
    seed: [...styleId].reduce((n, c) => n + c.charCodeAt(0), 0) % 13,
  }).replace(/</g, '\\u003c');
  return 'const Scene = ({ item }) => {' +
    'const d = ' + data + ';' +
    'const frame = useCurrentFrame(); const cfg = useVideoConfig();' +
    'const t = Math.min(1, frame / Math.max(1, cfg.fps * 0.7));' +
    'const motion = "translate(" + (22 * (1-t)) + " " + (10 * (1-t)) + ")";' +
    'const rootStyle = {position:"absolute",inset:0,backgroundColor:d.paper,overflow:"hidden"};' +
    'return <div style={rootStyle}><svg viewBox="0 0 1280 720" width="100%" height="100%">' +
    '<defs><pattern id="grain" width="11" height="13" patternUnits="userSpaceOnUse"><path d="M0 2 L11 8 M-3 9 L5 13" stroke={d.ink} strokeWidth="0.8" opacity="0.12"/></pattern></defs>' +
    '<rect width="1280" height="720" fill={d.paper}/>' +
    '<rect width="1280" height="720" fill="url(#grain)" opacity={d.pencil ? 1 : 0.28}/>' +
    '<path d="M64 64 H1216 M64 656 H1216" stroke={d.ink} strokeWidth="2" opacity="0.45"/>' +
    '<path d="M64 64 H310" stroke={d.accent} strokeWidth="7"/>' +
    '<g transform={motion}><rect x="66" y="130" width="475" height="450" rx={8 + d.seed} fill={d.secondary} opacity="0.19"/>' +
    '<circle cx="302" cy="354" r="180" fill={d.accent} opacity="0.18"/>' +
    '<g transform="translate(122 174)" stroke={d.ink} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none">' + drawing + '</g>' +
    '<path d="M96 551 H220 M96 562 H174" stroke={d.accent} strokeWidth="4"/>' +
    '{d.title.map((s,i)=><text key={i} x="596" y={220+i*68} fontFamily="Georgia, serif" fontSize="56" fontWeight="bold" fill={d.ink}>{s}</text>)}' +
    '{d.caption.map((s,i)=><text key={i} x="598" y={455+i*35} fontFamily="Arial, sans-serif" fontSize="26" fill={d.ink}>{s}</text>)}' +
    '</g></svg></div>};';
}

export async function createStyledVideoScenes(args: Record<string, unknown>, ctx: AgentContext): Promise<unknown> {
  const styleId = String(args.styleId ?? '');
  if (!VIDEO_STYLES.some((s) => s.id === styleId)) return { error: 'Choose a valid styleId from the selected style.' };
  if (!Array.isArray(args.scenes) || args.scenes.length < 1 || args.scenes.length > 12) return { error: 'Provide 1 to 12 scenes.' };
  const scenes: Scene[] = [];
  for (const value of args.scenes) {
    if (!value || typeof value !== 'object') return { error: 'Invalid scene.' };
    const s = value as Record<string, unknown>;
    const title = String(s.title ?? '').trim();
    const caption = String(s.caption ?? '').trim();
    const illustration = String(s.illustration ?? '');
    const seconds = Number(s.seconds);
    if (!title || title.length > 65 || !caption || caption.length > 125 || !drawings[illustration] || !Number.isFinite(seconds) || seconds < 1 || seconds > 15) return { error: 'Each scene needs a short title, caption, valid illustration and 1 to 15 seconds.' };
    scenes.push({ title, caption, illustration, seconds });
  }
  if (ctx.getState().items.length) return { error: 'Use an empty timeline for a new styled video. Existing clips were preserved.' };
  const fps = ctx.getState().fps || 30;
  let startFrame = 0;
  const placed: string[] = [];
  for (const scene of scenes) {
    const durationInFrames = Math.round(scene.seconds * fps);
    const result = await execMgCodeTool('create_motion_graphic_from_code', {
      code: styledSceneCode(scene, styleId), name: scene.title, width: 1280, height: 720, durationInFrames,
    }, ctx) as { ok?: boolean; assetId?: string; error?: string };
    if (!result.ok || !result.assetId) return { error: result.error ?? 'Could not create scene.', placed };
    const asset = ctx.getDoc().assets.find((a) => a.id === result.assetId);
    if (!asset) return { error: 'Scene asset missing.', placed };
    placed.push(ctx.commands.addMediaItem(asset, { startFrame }));
    startFrame += durationInFrames;
  }
  return { ok: true, placed, durationSeconds: startFrame / fps, next: 'Call submit_render_job with format video and saveToMediaPool true, then track_export.' };
}

