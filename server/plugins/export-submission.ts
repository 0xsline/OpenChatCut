import type { ProjectDoc, TimelineState } from '../../src/editor/types.ts';
import { isSequenceGraphError } from '../../src/editor/sequenceGraph.ts';
import { createExportFailure, createSequenceGraphExportFailure, ExportFailureError } from '../../src/export/exportFailure.ts';
import { estimateExportDiskBytes, insufficientDiskMessage } from '../../src/export/diskEstimate.ts';
import { resolveVideoBitrateBps } from '../../src/export/bitrate.ts';
import { statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { planExport, type ExportPlan, type ExportRequest } from './export-plan.ts';
import {
  materializeServerExportMedia,
  type ServerExportMediaOptions,
} from './export-media-plan.ts';

export interface AcceptedExportSubmission {
  readonly plan: ExportPlan;
  readonly materializedPaths: readonly string[];
  cleanup(): Promise<void>;
}

/** Free bytes on the disk that holds the render's temp frames and output. */
export async function freeTempDiskBytes(): Promise<number | null> {
  try {
    const stats = await statfs(tmpdir());
    return stats.bavail * stats.bsize;
  } catch {
    return null; // unknown: don't block an export on a failed probe
  }
}

/**
 * Refuse an export the disk cannot hold, before any rendering. A long 4K export
 * writes every frame to a temp folder when the renderer cannot stream them to the
 * encoder; one filled the disk at 81% after 80 minutes and took the server down.
 */
export function assertExportDiskSpace(plan: ExportPlan, freeBytes: number | null): void {
  if (freeBytes === null) return;
  const width = Math.round(plan.state.width * plan.scale);
  const height = Math.round(plan.state.height * plan.scale);
  const fps = plan.retimeFps ?? plan.state.fps;
  const estimate = estimateExportDiskBytes({
    format: plan.format,
    width,
    height,
    totalFrames: plan.totalFrames,
    durationSeconds: plan.durationSeconds,
    videoBitrateBps: plan.videoBitrate ?? resolveVideoBitrateBps({ mode: 'auto', width, height, fps, customMbps: 0 }),
  });
  if (estimate.totalBytes <= freeBytes) return;
  throw new ExportFailureError(createExportFailure({
    stage: 'preflight',
    code: 'insufficient_disk_space',
    retryable: false,
    message: insufficientDiskMessage(estimate, freeBytes),
  }));
}

/** The sole server-render acceptance boundary: all render-visible media is local before return. */
export async function acceptExportSubmission(
  body: ExportRequest | null,
  mediaOptions: ServerExportMediaOptions = {},
): Promise<AcceptedExportSubmission> {
  mediaOptions.signal?.throwIfAborted();
  let plan: ExportPlan;
  try {
    plan = planExport(body);
  } catch (error) {
    if (!isSequenceGraphError(error)) throw error;
    throw new ExportFailureError(createSequenceGraphExportFailure(error), { cause: error });
  }
  mediaOptions.signal?.throwIfAborted();
  assertExportDiskSpace(plan, await freeTempDiskBytes());
  const mediaSnapshot = plan.project && plan.timelineId
    ? { ...plan.project, activeTimelineId: plan.timelineId }
    : plan.state;
  const materialized = await materializeServerExportMedia(mediaSnapshot, mediaOptions);
  try {
    mediaOptions.signal?.throwIfAborted();
    let state: TimelineState;
    let project: ProjectDoc | undefined;
    if (plan.project && plan.timelineId) {
      project = materialized.snapshot as ProjectDoc;
      const selected = project.timelines.find((timeline) => timeline.id === plan.timelineId);
      if (!selected) throw new Error(`materialized timeline ${plan.timelineId} not found in project`);
      state = selected;
    } else {
      state = materialized.snapshot as TimelineState;
    }
    mediaOptions.signal?.throwIfAborted();
    return Object.freeze({
      plan: Object.freeze({ ...plan, state, project }),
      materializedPaths: materialized.localPaths,
      cleanup: materialized.cleanup,
    });
  } catch (error) {
    await materialized.cleanup();
    throw error;
  }
}
