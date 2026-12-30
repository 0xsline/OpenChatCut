import { proxyDispatcher } from '../outbound-proxy.ts';
import { randomUUID } from 'node:crypto';
import {
  isXiaomiVoiceId, XIAOMI_CLONE_MAX_BASE64, XIAOMI_TTS_DEFAULT_MODEL, XIAOMI_TTS_VOICECLONE_MODEL,
} from '../../shared/media-provider-params.ts';

import type { ValidVoiceRequest, VoiceOptions } from './voice-types.ts';
// Proxy-aware fetch: attaches the configured outbound proxy (keystore
// PROXY_URL or HTTPS_PROXY/HTTP_PROXY env) via undici dispatcher.
type FetchInit = Parameters<typeof fetch>[1] & { dispatcher?: unknown };
const fetchWithProxy = (url: RequestInfo | URL, init?: FetchInit): Promise<Response> =>
  fetch(url, { ...init, dispatcher: proxyDispatcher() } as RequestInit);


const DOUBAO_VOICES: Record<string, string> = {
  vivi: 'zh_female_vv_uranus_bigtts', xiaohe: 'zh_female_xiaohe_uranus_bigtts', yunzhou: 'zh_male_m191_uranus_bigtts',
  xiaotian: 'zh_male_taocheng_uranus_bigtts', naiqimengwa: 'zh_male_naiqimengwa_uranus_bigtts',
  yingtaowanzi: 'zh_female_yingtaowanzi_uranus_bigtts', wenroumama: 'zh_female_wenroumama_uranus_bigtts',
  zhixingnv: 'zh_female_zhixingnv_uranus_bigtts', dayi: 'zh_male_dayi_uranus_bigtts', jitangnv: 'zh_female_jitangnv_uranus_bigtts',
  liuchang: 'zh_female_liuchangnv_uranus_bigtts', ruyayichen: 'zh_male_ruyayichen_uranus_bigtts',
  morgan: 'zh_male_cixingjieshuonan_uranus_bigtts', qingcang: 'zh_male_qingcang_uranus_bigtts', huiben: 'zh_female_xiaoxue_uranus_bigtts',
  popo: 'zh_female_popo_uranus_bigtts', yuanboxiaoshu: 'zh_male_yuanboxiaoshu_uranus_bigtts',
  baqiqingshu: 'zh_male_baqiqingshu_uranus_bigtts', shuanglangshaonian: 'saturn_zh_male_shuanglangshaonian_tob',
  tangseng: 'zh_male_tangseng_uranus_bigtts',
};

/** Curated aliases plus raw Volcengine speaker IDs (e.g. S_5wulnA7i2). */
export function resolveDoubaoSpeaker(voiceId: string): string {
  const id = voiceId.trim();
  return DOUBAO_VOICES[id] ?? id;
}

// Xiaomi MiMo TTS built-in preset voices (official IDs are case-sensitive for the
// Latin names), plus a few convenience aliases.
const XIAOMI_VOICES: Record<string, string> = {
  default: 'mimo_default', mimo_default: 'mimo_default',
  bingtang: '冰糖', moli: '茉莉', suda: '苏打', baihua: '白桦',
  mia: 'Mia', chloe: 'Chloe', milo: 'Milo', dean: 'Dean',
};

export function resolveXiaomiVoice(voiceId: string): string {
  const id = voiceId.trim();
  const key = id.toLowerCase();
  return Object.hasOwn(XIAOMI_VOICES, key) ? XIAOMI_VOICES[key]! : id;
}

export const XIAOMI_TTS_DEFAULT_VOICE = 'mimo_default';
export const XIAOMI_TTS_VOICEDESIGN_MODEL = 'mimo-v2.5-tts-voicedesign';
const XIAOMI_VOICE_CLONE_DATA_URL = /^data:audio\/(?:mpeg|mp3|wav);base64,/i;

async function providerError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const data = JSON.parse(text) as { detail?: { message?: string }; error?: { message?: string }; message?: string };
    return data.detail?.message ?? data.error?.message ?? data.message ?? `voice provider failed (${response.status})`;
  } catch {
    return text.slice(0, 300) || `voice provider failed (${response.status})`;
  }
}

async function resolveElevenVoice(baseUrl: string, apiKey: string, voiceId: string): Promise<string> {
  if (/^[A-Za-z0-9]{15,}$/.test(voiceId)) return voiceId;
  const response = await fetchWithProxy(`${baseUrl.replace(/\/$/, '')}/v2/voices?search=${encodeURIComponent(voiceId)}&page_size=100`, {
    headers: { 'xi-api-key': apiKey },
  });
  if (!response.ok) throw new Error(await providerError(response));
  const result = await response.json() as { voices?: Array<{ voice_id?: string; name?: string }> };
  const match = result.voices?.find((voice) => voice.name?.toLowerCase() === voiceId.toLowerCase());
  if (!match?.voice_id) throw new Error(`ElevenLabs voice not found: ${voiceId}`);
  return match.voice_id;
}

export async function elevenLabsVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<Buffer> {
  if (!options.elevenApiKey) throw new Error('ElevenLabs is not configured. Set ELEVENLABS_API_KEY in .env.local.');
  const voiceId = await resolveElevenVoice(options.elevenBaseUrl, options.elevenApiKey, input.voiceId);
  const query = new URLSearchParams({ output_format: input.outputFormat });
  if (input.optimizeStreamingLatency != null) query.set('optimize_streaming_latency', String(input.optimizeStreamingLatency));
  if (input.enableLogging != null) query.set('enable_logging', String(input.enableLogging));
  const body: Record<string, unknown> = {
    text: input.text, model_id: input.modelId || options.elevenModel, language_code: input.languageCode,
    seed: input.seed, previous_text: input.previousText, next_text: input.nextText,
    previous_request_ids: input.previousRequestIds, next_request_ids: input.nextRequestIds,
    apply_text_normalization: input.applyTextNormalization,
    apply_language_text_normalization: input.applyLanguageTextNormalization,
    pronunciation_dictionary_locators: input.pronunciationDictionaryLocators?.map((item) => ({
      pronunciation_dictionary_id: item.pronunciationDictionaryId, version_id: item.versionId,
    })),
    voice_settings: { stability: input.stability ?? 0.5, similarity_boost: input.similarityBoost,
      style: input.style, use_speaker_boost: input.useSpeakerBoost, speed: input.speed ?? 1 },
  };
  const response = await fetchWithProxy(`${options.elevenBaseUrl.replace(/\/$/, '')}/v1/text-to-speech/${voiceId}?${query}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'xi-api-key': options.elevenApiKey }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await providerError(response));
  return Buffer.from(await response.arrayBuffer());
}

interface DoubaoCreateResponse { code?: number; message?: string; audio?: string; url?: string }

async function doubaoAudioBytes(response: Response): Promise<Buffer> {
  const text = await response.text();
  let data: DoubaoCreateResponse;
  try {
    data = JSON.parse(text) as DoubaoCreateResponse;
  } catch {
    throw new Error(text.slice(0, 300) || `Doubao failed (${response.status})`);
  }
  if (data.code != null && data.code !== 0) throw new Error(data.message || `Doubao failed (${data.code})`);
  if (data.audio) return Buffer.from(data.audio, 'base64');
  if (data.url) {
    const audio = await fetchWithProxy(data.url);
    if (!audio.ok) throw new Error(await providerError(audio));
    return Buffer.from(await audio.arrayBuffer());
  }
  throw new Error(data.message || 'Doubao returned no audio');
}

export async function doubaoVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<Buffer> {
  if (!options.doubaoApiKey) throw new Error('Doubao is not configured. Set DOUBAO_TTS_API_KEY in .env.local or 设置面板.');
  const speaker = resolveDoubaoSpeaker(input.voiceId || options.doubaoVoiceId);
  if (!speaker) throw new Error('Doubao voiceId is required: pass a speaker ID or set DOUBAO_TTS_VOICE_ID in Settings → 配音 / TTS → 豆包 TTS.');
  const root = options.doubaoBaseUrl.trim().replace(/\/+$/, '');
  const response = await fetchWithProxy(root.endsWith('/api/v3/tts/create') ? root : `${root}/api/v3/tts/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': options.doubaoApiKey, 'X-Api-Request-Id': randomUUID() },
    body: JSON.stringify({
      model: options.doubaoModel || 'seed-audio-1.0',
      text_prompt: input.text,
      references: [{ speaker }],
      audio_config: { format: 'mp3', sample_rate: 24_000,
        speech_rate: Math.round(((input.speedRatio ?? 1) - 1) * 100),
        loudness_rate: Math.round(((input.loudnessRatio ?? 1) - 1) * 100),
        pitch_rate: input.pitch ?? 0 },
    }),
  });
  if (!response.ok) throw new Error(await providerError(response));
  return doubaoAudioBytes(response);
}

interface MinimaxTtsResponse {
  data?: { audio?: string; subtitle_file?: string; status?: number };
  base_resp?: { status_code?: number; status_msg?: string };
}

export interface MinimaxVoiceResult { audio: Buffer; subtitleUrl?: string }

function minimaxChunks(text: string): MinimaxTtsResponse[] {
  try {
    const parsed = JSON.parse(text) as MinimaxTtsResponse | MinimaxTtsResponse[];
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    const chunks: MinimaxTtsResponse[] = [];
    for (const line of text.split(/\r?\n/)) {
      const payload = line.startsWith('data:') ? line.slice(5).trim() : line.trim();
      if (!payload || payload === '[DONE]') continue;
      try { chunks.push(JSON.parse(payload) as MinimaxTtsResponse); } catch { /* SSE comments / event fields */ }
    }
    if (!chunks.length) throw new Error(`MiniMax returned invalid TTS data: ${text.slice(0, 200)}`);
    return chunks;
  }
}

export function minimaxVoiceResult(text: string, stream: boolean, excludeAggregatedAudio: boolean): MinimaxVoiceResult {
  const chunks = minimaxChunks(text);
  for (const chunk of chunks) {
    if (chunk.base_resp && chunk.base_resp.status_code !== 0) {
      throw new Error(chunk.base_resp.status_msg || `MiniMax TTS failed (${chunk.base_resp.status_code})`);
    }
  }
  const subtitleUrl = chunks.find((chunk) => chunk.data?.subtitle_file)?.data?.subtitle_file;
  const final = chunks.find((chunk) => chunk.data?.status === 2 && chunk.data.audio)?.data?.audio;
  const pieces = chunks.filter((chunk) => chunk.data?.status === 1 && chunk.data.audio).map((chunk) => Buffer.from(chunk.data!.audio!, 'hex'));
  const audio = stream && excludeAggregatedAudio && pieces.length ? Buffer.concat(pieces) : Buffer.from(final ?? chunks[0]?.data?.audio ?? '', 'hex');
  if (!audio.length) throw new Error('MiniMax returned no audio');
  return { audio, subtitleUrl };
}

function validateMinimaxModelOptions(model: string, input: ValidVoiceRequest): void {
  if (/speech-(?:01|02)-/i.test(model) && ['Persian', 'Filipino', 'Tamil'].includes(input.languageBoost ?? '')) {
    throw new Error(`${model} does not support languageBoost=${input.languageBoost}`);
  }
  if (/speech-2\.8-/i.test(model) && input.emotion === 'whisper') throw new Error(`${model} does not support emotion=whisper`);
}

export function minimaxVoiceBody(model: string, input: ValidVoiceRequest): Record<string, unknown> {
  validateMinimaxModelOptions(model, input);
  const audioSetting: Record<string, unknown> = { sample_rate: input.sampleRate, format: input.audioFormat, channel: input.channel };
  if (input.bitrate !== undefined) audioSetting.bitrate = input.bitrate;
  if (input.forceCbr === true) audioSetting.force_cbr = true;
  return {
    model, text: input.text, stream: input.stream ?? false, output_format: 'hex',
    stream_options: input.stream ? { exclude_aggregated_audio: input.excludeAggregatedAudio ?? false } : undefined,
    voice_setting: { voice_id: input.voiceId, speed: input.speed ?? 1, vol: input.volume ?? 1,
      pitch: input.pitch ?? 0, ...(input.emotion ? { emotion: input.emotion } : {}),
      text_normalization: input.textNormalization, latex_read: input.latexRead },
    audio_setting: audioSetting,
    language_boost: input.latexRead ? 'Chinese' : input.languageBoost,
    pronunciation_dict: input.pronunciations ? { tone: input.pronunciations } : undefined,
    timbre_weights: input.timbreWeights?.map((item) => ({ voice_id: item.voiceId, weight: item.weight })),
    voice_modify: input.voiceModify ? { pitch: input.voiceModify.pitch, intensity: input.voiceModify.intensity,
      timbre: input.voiceModify.timbre, sound_effects: input.voiceModify.effect } : undefined,
    subtitle_enable: input.subtitleEnable, subtitle_type: input.subtitleType,
  };
}

export async function inworldVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<Buffer> {
  if (!options.inworldApiKey) throw new Error('Inworld is not configured. Set INWORLD_TTS_API_KEY in .env.local.');
  const response = await fetchWithProxy(`${options.inworldBaseUrl.replace(/\/$/, '')}/tts/v1/voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${options.inworldApiKey}` },
    body: JSON.stringify({
      text: input.text, voiceId: input.voiceId, modelId: input.modelId || options.inworldModel,
      audioConfig: { audioEncoding: 'MP3', sampleRateHertz: 24_000 },
    }),
  });
  if (!response.ok) throw new Error(await providerError(response));
  const result = await response.json() as { audioContent?: string };
  if (!result.audioContent) throw new Error('Inworld returned no audio');
  return Buffer.from(result.audioContent, 'base64');
}

export async function fishAudioVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<Buffer> {
  if (!options.fishAudioApiKey) throw new Error('Fish Audio is not configured. Set FISHAUDIO_TTS_API_KEY in .env.local.');
  const response = await fetchWithProxy(`${options.fishAudioBaseUrl.replace(/\/$/, '')}/v1/tts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.fishAudioApiKey}`,
      model: input.modelId || options.fishAudioModel,
    },
    body: JSON.stringify({ text: input.text, reference_id: input.voiceId, format: 'mp3' }),
  });
  if (!response.ok) throw new Error(await providerError(response));
  return Buffer.from(await response.arrayBuffer());
}

export async function speechifyVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<Buffer> {
  if (!options.speechifyApiKey) throw new Error('Speechify is not configured. Set SPEECHIFY_TTS_API_KEY in .env.local.');
  const response = await fetchWithProxy(`${options.speechifyBaseUrl.replace(/\/$/, '')}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.speechifyApiKey}` },
    body: JSON.stringify({
      input: input.text, voice_id: input.voiceId, audio_format: 'mp3',
      model: input.modelId || options.speechifyModel,
    }),
  });
  if (!response.ok) throw new Error(await providerError(response));
  const result = await response.json() as { audio_data?: string };
  if (!result.audio_data) throw new Error('Speechify returned no audio');
  return Buffer.from(result.audio_data, 'base64');
}

interface XiaomiTtsResponse {
  choices?: Array<{ message?: { audio?: { data?: string } } }>;
}

/**
 * Xiaomi MiMo TTS — OpenAI-compatible chat-completions endpoint.
 * The text to speak goes in an `assistant` message; an optional `user` message
 * carries delivery instructions (required as the voice description for
 * voicedesign). Audio comes back base64-encoded in `choices[0].message.audio.data`.
 */
export async function xiaomiVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<Buffer> {
  if (!options.xiaomiApiKey) throw new Error('Xiaomi MiMo TTS is not configured. Set XIAOMI_TTS_API_KEY in .env.local or 设置面板.');
  const model = (input.modelId || options.xiaomiModel || XIAOMI_TTS_DEFAULT_MODEL).trim();
  const instructions = (input.instructions ?? '').trim();
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  const audio: Record<string, unknown> = { format: 'wav' };
  if (model === XIAOMI_TTS_VOICEDESIGN_MODEL) {
    if (!instructions) {
      throw new Error('Xiaomi MiMo voice design requires instructions: describe the desired voice in natural language.');
    }
    messages.push({ role: 'user', content: instructions });
  } else if (model === XIAOMI_TTS_VOICECLONE_MODEL) {
    const sample = input.voiceId.trim();
    const prefix = XIAOMI_VOICE_CLONE_DATA_URL.exec(sample);
    if (!prefix) {
      throw new Error('Xiaomi MiMo voice clone requires voiceId to be an audio data URL (data:audio/mpeg;base64,... or data:audio/wav;base64,...).');
    }
    const encoded = sample.slice(prefix[0].length);
    if (!encoded || encoded.length > XIAOMI_CLONE_MAX_BASE64 || encoded.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
      throw new Error('Xiaomi MiMo voice clone requires valid base64 audio up to 10 MB encoded.');
    }
    audio.voice = sample;
    if (instructions) messages.push({ role: 'user', content: instructions });
  } else {
    const voice = resolveXiaomiVoice(input.voiceId || options.xiaomiVoiceId || XIAOMI_TTS_DEFAULT_VOICE);
    if (!isXiaomiVoiceId(voice)) throw new Error('Xiaomi MiMo preset synthesis requires a built-in voice ID.');
    audio.voice = voice;
    if (instructions) messages.push({ role: 'user', content: instructions });
  }
  messages.push({ role: 'assistant', content: input.text });
  const root = (options.xiaomiBaseUrl || 'https://api.xiaomimimo.com/v1').trim().replace(/\/+$/, '');
  const response = await fetchWithProxy(`${root}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.xiaomiApiKey}` },
    body: JSON.stringify({ model, messages, audio, stream: false }),
    redirect: 'error',
  });
  // Upstream errors can echo the input, including the audio sample. The route logs errors.
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Xiaomi MiMo TTS failed (HTTP ${response.status})`);
  }
  let data: XiaomiTtsResponse;
  try {
    data = await response.json() as XiaomiTtsResponse;
  } catch {
    throw new Error('Xiaomi MiMo TTS returned an invalid response');
  }
  const encoded = data.choices?.[0]?.message?.audio?.data;
  if (!encoded || typeof encoded !== 'string') throw new Error('Xiaomi MiMo TTS returned no audio');
  return Buffer.from(encoded, 'base64');
}

export async function minimaxVoice(options: VoiceOptions, input: ValidVoiceRequest): Promise<MinimaxVoiceResult> {
  if (!options.minimaxApiKey) throw new Error('MiniMax is not configured. Set MINIMAX_API_KEY in .env.local or 设置面板.');
  const body = minimaxVoiceBody(options.minimaxModel, input);
  const response = await fetchWithProxy(`${options.minimaxBaseUrl.replace(/\/$/, '')}/v1/t2a_v2`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.minimaxApiKey}` }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await providerError(response));
  return minimaxVoiceResult(await response.text(), input.stream === true, input.excludeAggregatedAudio === true);
}
