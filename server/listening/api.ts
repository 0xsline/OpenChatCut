import type { ModelMessage, UserContent } from 'ai';
import { listenTool } from '../../shared/listening';
import { findModelCapabilityOverride, MODEL_CAPABILITY_OVERRIDES_KEY, parseModelCapabilityOverrides } from '../../shared/model-capabilities';
import type { AgentToolSchema } from '../../src/agent/tool-schema';
import { getKey } from '../keystore';
import type { ServerApiTurnInput } from '../agent-runs/api-turn';
import { mediaTarget, openMediaRead } from './media-delivery';

type Run = ServerApiTurnInput['run'];
type Clip = { id: string; data: string };
type Batch = { index: number; clips: Clip[] };

// Only the next model request gets the audio. Replaying a checkpoint after a
// restart must not persist or silently re-extract sound from a changed draft.
const pending = new WeakMap<Run, Batch>();

export function apiListeningEnabled({ provider, apiMode, run }: Pick<ServerApiTurnInput, 'provider' | 'apiMode' | 'run'>) {
  if (provider !== 'gemini' && !(provider === 'openai' && apiMode === 'chat')) return false;
  const override = findModelCapabilityOverride(parseModelCapabilityOverrides(getKey(MODEL_CAPABILITY_OVERRIDES_KEY)),
    { backend: 'api', provider, modelId: run.model });
  return override?.allowAudioInput === true && override.supportsTools !== false;
}

export const listenSchema: AgentToolSchema = {
  name: listenTool.name, description: listenTool.description, input_schema: listenTool.inputSchema,
};

export function audioMessages(run: Run, index: number, messages: ModelMessage[]): ModelMessage[] {
  const batch = pending.get(run);
  // A parallel image result may already have added a user attachment.
  const last = messages.at(-1)?.role === 'user' ? messages.at(-2) : messages.at(-1);
  if (last?.role !== 'tool') return messages;
  const content: Exclude<UserContent, string> = [];
  for (const part of last.content) {
    if (part.type !== 'tool-result' || part.toolName !== listenTool.name) continue;
    const clip = batch && batch.index === index - 1 && batch.clips.find(item => item.id === part.toolCallId);
    if (!clip || !clip.data) {
      content.push({ type: 'text', text: `No audio for ${part.toolCallId}. Request it again if needed.` });
      continue;
    }
    content.push({ type: 'text', text: `Audio from listen_media (${clip.id}), mono 16 kHz.` },
      { type: 'file', data: { type: 'data', data: clip.data }, mediaType: 'audio/wav' });
  }
  return content.length ? [...messages, { role: 'user', content }] : messages;
}

export async function executeListen(
  input: ServerApiTurnInput, args: Record<string, unknown>, callId: string, signal: AbortSignal,
  dispatch: (name: string, args: Record<string, unknown>) => Promise<unknown>,
) {
  const available = new Map(input.activation.current.allSchemas().map(tool => [tool.name, tool]));
  const target = mediaTarget(args, available);
  const { run, requestIndex } = input;
  const prior = pending.get(run);
  const batch = prior?.index === requestIndex ? prior : { index: requestIndex, clips: [] as Clip[] };
  if (batch.clips.length >= 3) throw Error('Listen to at most three short intervals per turn.');
  pending.set(run, batch);
  const ticket = openMediaRead(target.request, signal);
  const clip = { id: callId, data: '' };
  batch.clips.push(clip);
  try {
    const receipt = await dispatch(target.name, { ...args, audioReadTicket: ticket.key });
    const audio = ticket.close()?.audio;
    if (!audio) throw Error('No sound was delivered. Check the source and range.');
    clip.data = audio.audioUrl.slice(audio.audioUrl.indexOf(',') + 1);
    return receipt;
  } finally {
    ticket.close();
  }
}
