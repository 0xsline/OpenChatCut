import { drawings } from '../../library/styledSceneArtwork';
import { VIDEO_STYLES } from '../../library/videoStyleCatalog';
import type { AgentContext } from '../context';

type Scene = { title: string; caption: string; visualDirection: string; narration: string; soundCue?: string; language?: string; illustration: string; seconds: number };
type StyledScene = Scene & { styleId: string; sourceGroup?: string };

function selectedStyle(styleId: string) {
  return VIDEO_STYLES.find((style) => style.id === styleId) as (typeof VIDEO_STYLES)[number] & { sourceGroup?: string; sourceDetails?: unknown } | undefined;
}

/** Validate an LLM-authored scene plan without touching the user's timeline. */
export async function createStyledVideoScenes(args: Record<string, unknown>, _ctx: AgentContext): Promise<unknown> {
  const styleId = String(args.styleId ?? '');
  const style = selectedStyle(styleId);
  if (!style) return { error: 'Choose a valid styleId from the selected style.' };
  const sourceGroup = style.sourceGroup;
  if (args.sourceGroup != null && String(args.sourceGroup) !== String(sourceGroup ?? 'original-99')) return { error: 'The selected source group does not match this style. Recreate the scene plan from the selected style.' };
  if (!Array.isArray(args.scenes) || args.scenes.length < 1 || args.scenes.length > 12) return { error: 'Provide 1 to 12 scenes.' };
  const durationSeconds = Number(args.durationSeconds);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 180) return { error: 'Provide the exact requested video duration in whole seconds (1 to 180).' };
  const scenes: StyledScene[] = [];
  for (const value of args.scenes) {
    if (!value || typeof value !== 'object') return { error: 'Invalid scene.' };
    const scene = value as Record<string, unknown>;
    const title = String(scene.title ?? '').trim();
    const caption = String(scene.caption ?? '').trim();
    const illustration = String(scene.illustration ?? '');
    const visualDirection = String(scene.visualDirection ?? '').trim();
    const narration = String(scene.narration ?? '').trim();
    const soundCue = String(scene.soundCue ?? '').trim();
    const language = String(scene.language ?? 'vi');
    if (!['vi','en','zh','ja','ko','es','fr','de'].includes(language)) return { error: 'Choose a supported narration language.' };
    const seconds = Number(scene.seconds);
    if (!title || title.length > 65 || !caption || caption.length > 125 || !visualDirection || visualDirection.length > 180 || !narration || narration.length > 220 || soundCue.length > 100 || !drawings[illustration]
      || !Number.isFinite(seconds) || seconds < 1 || seconds > 15) {
      return { error: 'Each scene needs a short title, caption, valid illustration and 1 to 15 seconds.' };
    }
scenes.push({ title, caption, visualDirection, narration, ...(soundCue ? { soundCue } : {}), language, illustration, seconds, styleId, sourceGroup });
  }
  const sceneDuration = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  if (sceneDuration !== durationSeconds) return { error: 'Scene durations total ' + sceneDuration + 's; the requested duration is ' + durationSeconds + 's. Adjust the scenes and retry.' };
  return {
    ok: true,
    styleId,
    sourceGroup: sourceGroup ?? 'original-99',
    sourceStyleId: style.sourceDetails && typeof style.sourceDetails === 'object' ? String((style.sourceDetails as Record<string, unknown>).id ?? styleId) : styleId,
    scenes,
    durationSeconds,
    next: 'Call submit_styled_video_render with this exact styleId, sourceGroup, and scenes array.',
  };
}


/** Render the supplied scene plan locally and save the verified MP4 as a media asset. */
export async function renderStyledVideo(args: Record<string, unknown>, ctx: AgentContext): Promise<unknown> {
  const projectId = ctx.getProjectId?.();
  const styleId = String(args.styleId ?? '');
  const style = selectedStyle(styleId);
  if (!style) return { error: 'The selected style is invalid. Select a style again.' };
  const sourceGroup = style.sourceGroup;
  if (args.sourceGroup != null && String(args.sourceGroup) !== String(sourceGroup ?? 'original-99')) return { error: 'The selected source group does not match this style. Recreate the scene plan before rendering.' };
  if (!Array.isArray(args.scenes) || args.scenes.length < 1 || args.scenes.length > 12) return { error: 'The scene plan is missing or invalid. Create the styled scenes first.' };
  const durationSeconds = Number(args.durationSeconds);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 180) return { error: 'The exact requested duration is missing or invalid.' };
  const scenes: StyledScene[] = args.scenes.map((value) => {
    const scene = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    return {
      title: String(scene.title ?? '').trim(),
      caption: String(scene.caption ?? '').trim(),
      visualDirection: String(scene.visualDirection ?? '').trim(),
      narration: String(scene.narration ?? '').trim(),
      language: String(scene.language ?? 'vi'),
      ...(String(scene.soundCue ?? '').trim() ? { soundCue: String(scene.soundCue).trim() } : {}),
      illustration: String(scene.illustration ?? ''),
      seconds: Number(scene.seconds),
      styleId,
      sourceGroup,
    };
  });
  if (scenes.some((scene) => !scene.title || scene.title.length > 65 || !scene.caption || scene.caption.length > 125
    || !scene.visualDirection || scene.visualDirection.length > 180 || !scene.narration || scene.narration.length > 220 || (scene.soundCue?.length ?? 0) > 100 || !drawings[scene.illustration] || !Number.isFinite(scene.seconds) || scene.seconds < 1 || scene.seconds > 15)) {
    return { error: 'The scene plan contains invalid details. Recreate the scenes before rendering.' };
  }
  const plannedDuration = scenes.reduce((sum, scene) => sum + scene.seconds, 0);
  if (plannedDuration !== durationSeconds) return { error: 'Scene durations total ' + plannedDuration + 's, but the requested video is ' + durationSeconds + 's.' };
  const startedAt = Date.now();
  try {
    ctx.onToolProgress?.('Rendering this style on the VPS CPU…');
    // Bound the renderer request and response body so a broken local renderer
    // settles the Agent tool instead of leaving its run pending indefinitely.
    const renderTimeoutMs = Math.min(8 * 60_000, Math.max(120_000, durationSeconds * 4_000));
    const renderController = new AbortController();
    const renderTimer = setTimeout(() => renderController.abort(
      new DOMException('Local renderer timed out', 'TimeoutError'),
    ), renderTimeoutMs);
    let response: Response;
    let result: { ok?: boolean; url?: string; renderer?: string; durationSeconds?: number; sizeBytes?: number; error?: string };
    try {
      response = await fetch('/generate/video-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ styleId, sourceGroup: sourceGroup ?? 'original-99', scenes }),
        signal: renderController.signal,
      });
      result = await response.json() as typeof result;
    } finally {
      clearTimeout(renderTimer);
    }
    if (!response.ok || !result.ok || !result.url?.startsWith('/media/uploads/') || !result.durationSeconds) {
      return { error: result.error ?? 'Local video rendering failed.' };
    }
    if (Math.abs(result.durationSeconds - durationSeconds) > 0.25) {
      return { error: 'Renderer output duration mismatch: requested ' + durationSeconds + 's, got ' + result.durationSeconds + 's.' };
    }
    ctx.onToolProgress?.('Checking the MP4 and saving it to Results…');
    const verifyController = new AbortController();
    const verifyTimer = setTimeout(() => verifyController.abort(
      new DOMException('MP4 verification timed out', 'TimeoutError'),
    ), 15_000);
    let check: Response;
    let signature: Uint8Array;
    try {
      check = await fetch(result.url, {
        headers: { Range: 'bytes=0-15' },
        signal: verifyController.signal,
      });
      signature = new Uint8Array(await check.arrayBuffer());
    } finally {
      clearTimeout(verifyTimer);
    }
    if (!check.ok || !check.headers.get('content-type')?.includes('video/mp4') ||
        String.fromCharCode(...signature.slice(4,8)) !== 'ftyp') return { error: 'Rendered file is not a valid MP4.' };
    const styleName = VIDEO_STYLES.find((style) => style.id === styleId)!.name;
    const renderer = result.renderer ?? 'OpenChatCut local renderer';
    const finishedAt = Date.now();
    if (projectId) {
      const { appendCreationLog } = await import('../../export/creationLog');
      try {
        appendCreationLog(projectId, { jobId: crypto.randomUUID(), projectId, label: styleName + '.mp4', targetPath: result.url,
          phase: 'completed', startedAt, finishedAt, elapsedMs: finishedAt-startedAt,
          detail: (sourceGroup ?? 'original-99') + ' · ' + styleId + ' · 16:9 · ' + result.durationSeconds + 's', renderEngine: 'local-code',
          engineLabel: renderer + ' · ' + (sourceGroup ?? 'original-99') + ' style rules', outputSize: result.sizeBytes ?? null,
          processedFrames: Math.round(result.durationSeconds * 30), totalFrames: Math.round(result.durationSeconds * 30),
          progressDetail: null, qaStatus: 'MP4 signature verified', error: null, costUsd: 0,
          costNote: 'Render trên VPS — không phát sinh phí API video' });
      } catch { /* A local history write must not hide a verified server result. */ }
    }
    return { ok: true, status: 'completed', styleId, styleName, sourceGroup: sourceGroup ?? 'original-99', renderer,
      downloadUrl: result.url, durationSeconds: result.durationSeconds,
      sizeBytes: result.sizeBytes ?? null,
      note: 'Verified MP4 saved in server Results. The project timeline was not changed.' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      return { error: message.includes('MP4 verification')
        ? 'MP4 was rendered, but file verification timed out. Check Results before retrying.'
        : 'Local style renderer timed out. Check Results before retrying to avoid creating a duplicate video.' };
    }
    return { error: message };
  }
}
