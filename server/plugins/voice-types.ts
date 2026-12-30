import type { MinimaxLanguageBoost } from '../../shared/media-provider-params.ts';

export type VoiceProvider =
  | 'elevenlabs' | 'doubao' | 'minimax' | 'inworld' | 'fishaudio' | 'speechify'
  | 'xiaomi' | 'openai' | 'gemini' | 'mistral' | 'cartesia';
export type MinimaxVoiceFormat = 'mp3' | 'pcm' | 'flac' | 'wav' | 'pcmu_raw' | 'pcmu_wav' | 'opus';
export type VoiceEffect = 'spacious_echo' | 'auditorium_echo' | 'lofi_telephone' | 'robotic';

export interface AiVoiceOptions {
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  geminiBaseUrl: string;
  geminiApiKey: string;
  geminiModel: string;
  mistralBaseUrl: string;
  mistralApiKey: string;
  mistralModel: string;
  cartesiaApiKey: string;
  cartesiaModel: string;
}

export interface VoiceOptions {
  elevenBaseUrl: string;
  elevenApiKey: string;
  elevenModel: string;
  doubaoBaseUrl: string;
  doubaoApiKey: string;
  doubaoModel: string;
  /** Settings default for `references[].speaker`; used when a request omits voiceId. */
  doubaoVoiceId: string;
  minimaxBaseUrl: string;
  minimaxApiKey: string;
  minimaxModel: string;
  inworldBaseUrl: string;
  inworldApiKey: string;
  inworldModel: string;
  fishAudioBaseUrl: string;
  fishAudioApiKey: string;
  fishAudioModel: string;
  speechifyBaseUrl: string;
  speechifyApiKey: string;
  speechifyModel: string;
  xiaomiBaseUrl: string;
  xiaomiApiKey: string;
  xiaomiModel: string;
  /** Settings default for `voiceId` on the preset model (e.g. mimo_default / 冰糖). */
  xiaomiVoiceId: string;
  ai: AiVoiceOptions;
}

export interface VoiceRequest {
  provider?: string;
  text?: string;
  voiceId?: string;
  modelId?: string;
  stability?: number;
  speed?: number;
  similarityBoost?: number;
  style?: number;
  useSpeakerBoost?: boolean;
  languageCode?: string;
  seed?: number;
  outputFormat?: string;
  instructions?: string;
  optimizeStreamingLatency?: number;
  enableLogging?: boolean;
  applyTextNormalization?: 'auto' | 'on' | 'off';
  applyLanguageTextNormalization?: boolean;
  pronunciationDictionaryLocators?: Array<{ pronunciationDictionaryId: string; versionId: string }>;
  previousText?: string;
  nextText?: string;
  previousRequestIds?: string[];
  nextRequestIds?: string[];
  speedRatio?: number;
  emotion?: string;
  loudnessRatio?: number;
  pitch?: number;
  volume?: number;
  sampleRate?: number;
  bitrate?: number;
  audioFormat?: MinimaxVoiceFormat;
  channel?: 1 | 2;
  forceCbr?: boolean;
  stream?: boolean;
  excludeAggregatedAudio?: boolean;
  languageBoost?: MinimaxLanguageBoost;
  textNormalization?: boolean;
  latexRead?: boolean;
  pronunciations?: string[];
  timbreWeights?: Array<{ voiceId: string; weight: number }>;
  voiceModify?: { pitch?: number; intensity?: number; timbre?: number; effect?: VoiceEffect };
  subtitleEnable?: boolean;
  subtitleType?: 'sentence' | 'word' | 'word_streaming';
}

export interface ValidVoiceRequest extends VoiceRequest {
  provider: VoiceProvider;
  text: string;
  voiceId: string;
  outputFormat: string;
  sampleRate: number;
  bitrate?: number;
  audioFormat: MinimaxVoiceFormat;
  channel: 1 | 2;
}
