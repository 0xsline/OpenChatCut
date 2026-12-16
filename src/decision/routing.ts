import type { AgentToolSchema } from '../agent/tool-schema';
import { jevEnabled, requestScores } from './client';

// Fixed, public descriptions disambiguate the multi-step tools. Never send user-installed
// tool descriptions, attachments, project context, or previous messages.
const toolHints: Record<string, string> = {
  find_highlights: 'Extract multiple short clips from a recording, optionally by topic',
  clean_script: 'Tighten pauses and remove filler words in speech',
  multicam_sync: 'Align several recordings by matching sound or timecode',
  change_cam: 'Switch the active angle in a synchronized camera group',
  redo_last_change: 'Restore a change that was undone',
  undo_last_change: 'Undo the most recent edit',
  edit_captions: 'Style, translate or correct subtitles',
  auto_reframe: 'Follow the subject when changing aspect ratio',
  apply_script: 'Apply transcript edits to a timeline',
  read_transcript: 'Read the words spoken in a clip',
};

export async function suggestTools(
  request: string, eligible: readonly AgentToolSchema[], signal?: AbortSignal,
): Promise<AgentToolSchema[]> {
  if (!jevEnabled('routing') || !eligible.length || !request.trim() || request.length > 2000) return [];
  const candidates = eligible.map(({ name }) => toolHints[name] ? name + ' — ' + toolHints[name] : name);
  try {
    const scores = await requestScores({ task: 'routing', request, candidates }, signal);
    return eligible.map((tool, i) => ({ tool, p: scores[i].match }))
      .filter(entry => entry.p >= 0.6).sort((a, b) => b.p - a.p)
      .slice(0, 4).map(entry => entry.tool);
  } catch {
    signal?.throwIfAborted();
    return []; // Tool discovery remains available through the original catalog.
  }
}
