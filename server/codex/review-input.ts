import type { CodexTurnRequest } from '../../shared/codex-agent.ts';
import { CodexAppServerClient } from './app-server.ts';
import { canReadMedia } from './media.ts';
import { readVersion } from './installation.ts';

type ReviewInput = NonNullable<CodexTurnRequest['reviewInput']>;

// Only a tool-free review may carry inline bytes. Never turn model strings into URLs or paths.
export function reviewInput(value: unknown): ReviewInput | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, data, audio: extra } = value as Partial<ReviewInput>;
  if (kind !== 'vision' && kind !== 'listen') return;
  const audio = kind === 'listen';
  if (!Array.isArray(data) || !data.length || data.length > (audio ? 3 : 9)) return;
  let seconds = 0;
  for (const item of data) {
    if (typeof item !== 'string' || item.length > (audio ? 513000 : 300000)
      || !/^[a-zA-Z0-9+/]+={0,2}$/.test(item)) return;
    const bytes = Buffer.from(item, 'base64');
    if (bytes.toString('base64') !== item) return;
    if (audio) {
      if (bytes.length <= 44 || bytes.length % 2 || bytes.toString('ascii', 0, 4) !== 'RIFF'
        || bytes.toString('ascii', 8, 16) !== 'WAVEfmt ' || bytes.readUInt32LE(16) !== 16
        || bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 || bytes.readUInt32LE(24) !== 16000
        || bytes.readUInt16LE(34) !== 16 || bytes.toString('ascii', 36, 40) !== 'data'
        || bytes.readUInt32LE(40) !== bytes.length - 44 || bytes.readUInt32LE(4) !== bytes.length - 8) return;
      seconds += (bytes.length - 44) / 32000;
    } else if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) return;
  }
  if (seconds > 12.00001) return;
  if (extra !== undefined) {
    if (audio || !reviewInput({ kind: 'listen', data: extra })) return;
    return { kind, data, audio: extra };
  }
  return { kind, data };
}

// Some Macs have an older standalone CLI and a newer ChatGPT-bundled CLI.
// Keep the same isolated Codex home, requested model, and explicit CLI pin.
export class UnsupportedReviewAudio extends Error {}

export async function reviewClient(client: CodexAppServerClient, request: CodexTurnRequest, signal: AbortSignal) {
  const media = request.reviewInput;
  if (!media || (media.kind !== 'listen' && !media.audio)) return client;
  if (await canReadMedia(client, request.model, signal, !!media.audio)) return client;
  const bundled = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
  if (process.platform === 'darwin' && !process.env.OPENCHATCUT_CODEX_PATH?.trim() && client.executablePath !== bundled) {
    signal.throwIfAborted();
    const version = await readVersion(bundled);
    if (version) {
      const alternate = new CodexAppServerClient(bundled, [], version);
      if (await canReadMedia(alternate, request.model, signal, !!media.audio)) return alternate;
      alternate.stop();
    }
  }
  throw new UnsupportedReviewAudio('No audio input support for the selected Codex model');
}
