import { drawings, palettes, lines } from '../../library/styledSceneArtwork';
import { VIDEO_STYLES } from '../../library/videoStyleCatalog';
import type { AgentContext } from '../context';
import { execMgCodeTool } from './mg-code-tools';

type Scene = { title: string; caption: string; illustration: string; seconds: number };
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
      properties: [{ key: "__styledScene", defaultValue: { ...scene, styleId } }],
    }, ctx) as { ok?: boolean; assetId?: string; error?: string };
    if (!result.ok || !result.assetId) return { error: result.error ?? 'Could not create scene.', placed };
    const asset = ctx.getDoc().assets.find((a) => a.id === result.assetId);
    if (!asset) return { error: 'Scene asset missing.', placed };
    placed.push(ctx.commands.addMediaItem(asset, { startFrame }));
    startFrame += durationInFrames;
  }
  return { ok: true, placed, durationSeconds: startFrame / fps, next: 'Call submit_styled_video_render.' };
}



/** Export the structured scene sequence using the local software renderer. */
export async function renderStyledVideo(ctx: AgentContext): Promise<unknown> {
  const projectId = ctx.getProjectId?.();
  if (!projectId) return { error: 'Open a project before rendering.' };
  const items = [...ctx.getState().items].sort((a,b) => a.startFrame - b.startFrame);
  const scenes = items.map(item => item.props?.__styledScene as (Scene & { styleId: string }) | undefined);
  if (!scenes.length || scenes.some(s => !s)) return { error: 'The timeline must contain only the selected styled scenes.' };
  const startedAt = Date.now();
  try {
    const response = await fetch('/generate/video-local', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes }),
    });
    const result = await response.json() as { ok?: boolean; url?: string; durationSeconds?: number; sizeBytes?: number; error?: string };
    if (!response.ok || !result.ok || !result.url?.startsWith('/media/uploads/') || !result.durationSeconds) {
      return { error: result.error ?? 'Local video rendering failed.' };
    }
    const check = await fetch(result.url, { headers: { Range: 'bytes=0-15' } });
    const signature = new Uint8Array(await check.arrayBuffer());
    if (!check.ok || !check.headers.get('content-type')?.includes('video/mp4') ||
        String.fromCharCode(...signature.slice(4,8)) !== 'ftyp') return { error: 'Rendered file is not a valid MP4.' };
    const fps = ctx.getState().fps || 30;
    const asset = { id: crypto.randomUUID(), name: '99 Style.mp4', kind: 'video' as const,
      src: result.url, durationInFrames: Math.round(result.durationSeconds * fps), width: 1280, height: 720 };
    ctx.commands.addAsset(asset);
    const { appendCreationLog } = await import('../../export/creationLog');
    const finishedAt = Date.now();
    appendCreationLog(projectId, { jobId: asset.id, projectId, label: asset.name, targetPath: result.url,
      phase: 'completed', startedAt, finishedAt, elapsedMs: finishedAt-startedAt,
      detail: '99 Style · 16:9 · ' + result.durationSeconds + 's', renderEngine: 'local-code',
      engineLabel: 'FFmpeg software', outputSize: result.sizeBytes ?? null,
      processedFrames: asset.durationInFrames, totalFrames: asset.durationInFrames,
      progressDetail: null, qaStatus: 'MP4 signature verified', error: null, costUsd: 0,
      costNote: 'Render trên VPS — không phát sinh phí API video' });
    return { ok: true, status: 'completed', downloadUrl: result.url, durationSeconds: result.durationSeconds,
      mediaAssetId: asset.id, note: 'MP4 saved in My Media and Results.' };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
