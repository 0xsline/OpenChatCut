import { materializeTimelineExport } from '../export/materializeBlobMedia';
import type { ProjectDoc, TimelineState } from '../editor/types';

export interface SubmitMediaExportArgs {
  format: 'video' | 'audio';
  codec?: 'h264' | 'vp8' | 'mp3' | 'wav';
  name?: string;
  startFrame?: number;
  endFrameExclusive?: number;
  startSeconds?: number;
  endSeconds?: number;
  /** Video output cadence. Frame ranges and all timeline items use the edit timebase. */
  fps?: number;
  /** Target max-height ladder: 480p | 720p | 1080p. */
  resolution?: '480p' | '720p' | '1080p';
  /** Exact video bitrate in bits per second. */
  videoBitrate?: number;
}

export interface MediaExportResult {
  status: 'completed';
  format: 'video' | 'audio';
  codec: 'h264' | 'vp8' | 'mp3' | 'wav';
  name: string;
  sizeBytes: number;
  startFrame?: number;
  endFrameExclusive?: number;
  startSeconds?: number;
  endSeconds?: number;
  fps?: number;
  resolution?: string;
  width?: number;
  height?: number;
}

const RES_HEIGHT: Record<NonNullable<SubmitMediaExportArgs['resolution']>, number> = {
  '480p': 480,
  '720p': 720,
  '1080p': 1080,
};

/** Scale canvas to fit resolution ladder while preserving aspect ratio. */
export function applyExportGeometry(
  state: TimelineState,
  opts: { resolution?: SubmitMediaExportArgs['resolution'] },
): TimelineState {
  let next: TimelineState = { ...state };
  if (opts.resolution && RES_HEIGHT[opts.resolution]) {
    const targetH = RES_HEIGHT[opts.resolution];
    const aspect = state.width / Math.max(1, state.height);
    const height = targetH;
    const width = Math.max(2, Math.round(height * aspect / 2) * 2); // even
    next = { ...next, width, height };
  }
  return next;
}

export async function submitMediaExport(
  args: SubmitMediaExportArgs,
  project: ProjectDoc,
  timelineId: string,
): Promise<MediaExportResult> {
  const codec = args.codec ?? (args.format === 'video' ? 'h264' : 'mp3');
  const ext = codec === 'h264' ? 'mp4' : codec === 'vp8' ? 'webm' : codec;
  const selected = project.timelines.find((timeline) => timeline.id === timelineId);
  if (!selected) throw new Error(`timeline not found: ${timelineId}`);
  // Preserve the project clock for source trims, audio, nested sequences and range selection.
  // The render service resamples only the encoded video, like submit_render_job.
  const outputFps = args.format === 'video' ? args.fps : undefined;
  const geometry = applyExportGeometry(selected, { resolution: args.resolution });
  const exportProject: ProjectDoc = {
    ...project,
    timelines: project.timelines.map((timeline) =>
      timeline.id === timelineId ? { ...timeline, ...geometry } : timeline),
  };
  const snapshot = await materializeTimelineExport(exportProject, timelineId);
  const exportState = snapshot.state;
  const response = await fetch('/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      state: exportState,
      project: snapshot.project,
      timelineId: snapshot.timelineId,
      format: args.format,
      fps: outputFps,
      codec: args.codec,
      name: args.name,
      startFrame: args.startFrame,
      endFrameExclusive: args.endFrameExclusive,
      startSeconds: args.startSeconds,
      endSeconds: args.endSeconds,
      videoBitrate: args.format === 'video' ? args.videoBitrate : undefined,
    }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(result.error ?? `media export failed (${response.status})`);
  }
  const blob = await response.blob();
  // The client already has the correct UTF-8 name, and it can be used directly as anchor.download (anchor uses JS strings,
  // Chinese security); no longer parse the Content-Disposition header of the server (headers.get will be garbled according to ISO-8859-1).
  const base = (args.name ?? 'export').replace(/\.(?:mp4|webm|mp3|wav)$/i, '');
  const name = `${base}.${ext}`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Delayed revoke: revoking synchronously after click() can cut the download
  // off before the browser starts reading the blob (same pattern as exportFiles.ts).
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return {
    status: 'completed',
    format: args.format,
    codec,
    name,
    sizeBytes: blob.size,
    startFrame: args.startFrame,
    endFrameExclusive: args.endFrameExclusive,
    startSeconds: args.startSeconds,
    endSeconds: args.endSeconds,
    fps: outputFps ?? exportState.fps,
    resolution: args.resolution,
    width: exportState.width,
    height: exportState.height,
  };
}
