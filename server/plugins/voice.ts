import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { auditionForPath } from '../../shared/voice-auditions.ts';
import { XIAOMI_CLONE_MAX_BASE64, XIAOMI_TTS_VOICECLONE_MODEL } from '../../shared/media-provider-params.ts';

import { generateAiVoice, isAiVoiceProvider } from './voice-ai-sdk.ts';
import { saveVoiceAudio, saveVoiceSubtitle } from './voice-media.ts';
import { doubaoVoice, elevenLabsVoice, fishAudioVoice, inworldVoice, minimaxVoice, speechifyVoice, xiaomiVoice } from './voice-providers.ts';
import type { VoiceOptions, VoiceProvider, VoiceRequest } from './voice-types.ts';
import { validateVoiceRequest } from './voice-validation.ts';

export { validateVoiceRequest };

const VOICE_BODY_LIMIT = 1_000_000;

async function readJson(req: IncomingMessage, xiaomiModel: string): Promise<VoiceRequest & { audition?: unknown; confirmed?: unknown }> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > VOICE_BODY_LIMIT + XIAOMI_CLONE_MAX_BASE64) throw new Error('request body too large');
    chunks.push(bytes);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as VoiceRequest;
  // Only a MiMo clone sample can use the extra space. Keep other requests at 1 MB.
  const sampleBytes = body.provider === 'xiaomi' && (body.modelId || xiaomiModel) === XIAOMI_TTS_VOICECLONE_MODEL
    && typeof body.voiceId === 'string' ? Buffer.byteLength(body.voiceId) : 0;
  if (total - sampleBytes > VOICE_BODY_LIMIT) throw new Error('request body too large');
  return body;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function audioDescriptor(provider: VoiceProvider, outputFormat: string, audioFormat: string, sampleRate: number) {
  if (provider === 'elevenlabs') {
    const [codec, rate] = outputFormat.split('_');
    return { codec, sampleRate: Number(rate) };
  }
  if (provider === 'minimax') return { codec: audioFormat, sampleRate };
  if (provider === 'xiaomi') return { codec: 'wav', sampleRate: 24_000 };
  return { codec: 'mp3', sampleRate: 24_000 };
}

export function voiceGenerationPlugin(options: VoiceOptions): Plugin {
  return {
    name: 'openchatcut-voice-generation',
    configureServer(server) {
      server.middlewares.use('/generate/voice', async (req, res) => {
        if (req.method !== 'POST') { sendJson(res, 405, { error: 'method not allowed — use POST' }); return; }
        try {
          const body = await readJson(req, options.xiaomiModel);
          if (body.audition !== undefined) {
            // Ignore agent/user text and model options. Only a short, fixed phrase
            // and one of the curated voices may be sent for an audition.
            const preset = auditionForPath(body.audition);
            res.setHeader('Cache-Control', 'private, no-store');
            if (!preset || body.confirmed !== true) {
              sendJson(res, 400, { error: 'invalid_audition' });
              return;
            }
            const { provider, voiceId, text } = preset;
            if (!(provider === 'doubao' ? options.doubaoApiKey : options.elevenApiKey)) {
              sendJson(res, 409, { error: 'voice_provider_not_configured' });
              return;
            }
            const input = validateVoiceRequest({ provider, voiceId, text });
            try {
              const synthesize = provider === 'doubao' ? doubaoVoice : elevenLabsVoice;
              const sample = await synthesize(options, input);
              if (!sample.length) throw new Error('Empty audition');
              res.setHeader('Content-Type', 'audio/mpeg');
              res.end(sample);
            } catch {
              sendJson(res, 502, { error: 'audition_failed' });
            }
            return;
          }
          const input = validateVoiceRequest(body);
          if (isAiVoiceProvider(input.provider)) {
            const audio = await generateAiVoice(options, input);
            const saved = await saveVoiceAudio(audio.bytes, audio.codec, audio.sampleRate);
            sendJson(res, 200, saved);
            return;
          }
          let bytes: Buffer;
          let subtitleUrl: string | undefined;
          if (input.provider === 'minimax') {
            const result = await minimaxVoice(options, input);
            bytes = result.audio;
            subtitleUrl = result.subtitleUrl;
          } else if (input.provider === 'elevenlabs') bytes = await elevenLabsVoice(options, input);
          else if (input.provider === 'doubao') bytes = await doubaoVoice(options, input);
          else if (input.provider === 'inworld') bytes = await inworldVoice(options, input);
          else if (input.provider === 'fishaudio') bytes = await fishAudioVoice(options, input);
          else if (input.provider === 'xiaomi') bytes = await xiaomiVoice(options, input);
          else bytes = await speechifyVoice(options, input);
          const audio = audioDescriptor(input.provider, input.outputFormat, input.audioFormat, input.sampleRate);
          const saved = await saveVoiceAudio(bytes, audio.codec, audio.sampleRate);
          const subtitlePath = subtitleUrl ? await saveVoiceSubtitle(subtitleUrl) : undefined;
          sendJson(res, 200, { ...saved, subtitlePath });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          server.config.logger.error(`[generate:voice] ${message}`);
          sendJson(res, 400, { error: message });
        }
      });
    },
  };
}
