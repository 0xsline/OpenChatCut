import { checkPixelRouterInput } from '../../../shared/pixelrouter';
import type { SubmitImageArgs } from '../../generate/image';
import type { SubmitMusicArgs } from '../../generate/music';
import type { SubmitSoundArgs } from '../../generate/sound';
import type { SubmitVideoArgs } from '../../generate/video';
import type { SubmitVoiceArgs, VoiceProvider } from '../../generate/voice';
import { FAL_VIDEO_MODELS } from '../../../shared/fal-models';
import {
  FAL_VIDEO_EDIT_MODELS,
  getFalVideoEditModel,
} from '../../../shared/fal-video-edit-models';

export type GenerateArgs = Record<string, unknown>;
export const shouldAddImageToTimeline = (args: GenerateArgs): boolean => args.addToTimeline !== false;

const str = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  return value.trim() || undefined;
};
const num = (value: unknown): number | undefined => typeof value === 'number' ? value : undefined;
const bool = (value: unknown): boolean | undefined => typeof value === 'boolean' ? value : undefined;
const list = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const items = value.map(String).map((item) => item.trim()).filter(Boolean);
  return items.length ? items : undefined;
};

export function buildSubmitImageArgs(args: GenerateArgs): SubmitImageArgs {
  const model = args.model as SubmitImageArgs['model'];
  const references = list(args.referenceAssetIds);
  const aspectRatio = args.aspectRatio as SubmitImageArgs['aspectRatio'];
  const width = aspectRatio === undefined ? num(args.width) : undefined;
  const height = aspectRatio === undefined ? num(args.height) : undefined;
  const shared: SubmitImageArgs = {
    model, falModel: str(args.falModel), prompt: String(args.prompt ?? ''), name: String(args.name ?? ''), aspectRatio,
    referenceAssetIds: references, count: num(args.count),
  };
  if (model === 'pixelrouter') {
    checkPixelRouterInput('image', args);
    return { ...shared, pixelRouterModel: str(args.pixelRouterModel), imageSize: args.imageSize as SubmitImageArgs['imageSize'] };
  }
  if (model === 'fal') {
    for (const key of ['width', 'height', 'quality', 'maskAssetId', 'background', 'moderation', 'inputFidelity', 'outputFormat', 'outputCompression', 'seed', 'promptOptimizer']) {
      if (args[key] !== undefined) throw new Error(`${key} is not supported by the Fal image integration`);
    }
    return { ...shared, imageSize: args.imageSize as SubmitImageArgs['imageSize'] };
  }
  if (model === 'image-01') {
    return { ...shared, width, height, seed: num(args.seed), promptOptimizer: bool(args.promptOptimizer) };
  }
  if (model === 'nano-banana' || model === 'agnes-image') {
    return { ...shared, imageSize: args.imageSize as SubmitImageArgs['imageSize'] };
  }
  if (model === 'wavespeed' || model === 'byteplus') return { ...shared, imageSize: args.imageSize as SubmitImageArgs['imageSize'], width, height };
  const outputFormat = args.outputFormat as SubmitImageArgs['outputFormat'];
  return {
    ...shared, imageSize: args.imageSize as SubmitImageArgs['imageSize'], width, height,
    quality: args.quality as SubmitImageArgs['quality'], maskAssetId: str(args.maskAssetId),
    background: args.background as SubmitImageArgs['background'], moderation: args.moderation as SubmitImageArgs['moderation'],
    inputFidelity: references?.length ? args.inputFidelity as SubmitImageArgs['inputFidelity'] : undefined,
    outputFormat,
    outputCompression: (outputFormat === 'jpeg' || outputFormat === 'webp') ? num(args.outputCompression) : undefined,
  };
}

const voiceBase = (args: GenerateArgs, provider: SubmitVoiceArgs['provider']): SubmitVoiceArgs => ({
  provider, text: String(args.text ?? ''), voiceId: str(args.voiceId) ?? '', name: str(args.name),
});

function elevenVoice(args: GenerateArgs): SubmitVoiceArgs {
  const dictionaries = Array.isArray(args.pronunciationDictionaryLocators)
    ? args.pronunciationDictionaryLocators.filter((item) => item && typeof item === 'object') as SubmitVoiceArgs['pronunciationDictionaryLocators']
    : undefined;
  return {
    ...voiceBase(args, 'elevenlabs'), modelId: str(args.modelId), stability: num(args.stability), speed: num(args.speed),
    similarityBoost: num(args.similarityBoost), style: num(args.style), useSpeakerBoost: bool(args.useSpeakerBoost),
    languageCode: str(args.languageCode), seed: num(args.seed), outputFormat: str(args.outputFormat),
    optimizeStreamingLatency: num(args.optimizeStreamingLatency), enableLogging: bool(args.enableLogging),
    applyTextNormalization: args.applyTextNormalization as SubmitVoiceArgs['applyTextNormalization'],
    applyLanguageTextNormalization: bool(args.applyLanguageTextNormalization),
    pronunciationDictionaryLocators: dictionaries?.length ? dictionaries : undefined,
    previousText: str(args.previousText), nextText: str(args.nextText),
    previousRequestIds: list(args.previousRequestIds), nextRequestIds: list(args.nextRequestIds),
  };
}

const doubaoVoice = (args: GenerateArgs): SubmitVoiceArgs => ({
  ...voiceBase(args, 'doubao'), speedRatio: num(args.speedRatio),
  loudnessRatio: num(args.loudnessRatio), pitch: num(args.pitch),
});

function minimaxVoice(args: GenerateArgs): SubmitVoiceArgs {
  const stream = bool(args.stream);
  const audioFormat = args.audioFormat as SubmitVoiceArgs['audioFormat'];
  const subtitleEnable = bool(args.subtitleEnable);
  return {
    ...voiceBase(args, 'minimax'), speed: num(args.speed), emotion: str(args.emotion), pitch: num(args.pitch),
    volume: num(args.volume), sampleRate: num(args.sampleRate),
    bitrate: audioFormat === undefined || audioFormat === 'mp3' ? num(args.bitrate) : undefined,
    audioFormat, channel: args.channel === 1 || args.channel === 2 ? args.channel : undefined,
    forceCbr: stream === true && (audioFormat === undefined || audioFormat === 'mp3') ? bool(args.forceCbr) : undefined,
    stream, excludeAggregatedAudio: stream === true ? bool(args.excludeAggregatedAudio) : undefined,
    languageBoost: args.languageBoost as SubmitVoiceArgs['languageBoost'], textNormalization: bool(args.textNormalization),
    latexRead: bool(args.latexRead), pronunciations: list(args.pronunciations),
    timbreWeights: !str(args.voiceId) && Array.isArray(args.timbreWeights) && args.timbreWeights.length
      ? args.timbreWeights as SubmitVoiceArgs['timbreWeights'] : undefined,
    voiceModify: args.voiceModify && typeof args.voiceModify === 'object' ? args.voiceModify as SubmitVoiceArgs['voiceModify'] : undefined,
    subtitleEnable, subtitleType: subtitleEnable === true ? args.subtitleType as SubmitVoiceArgs['subtitleType'] : undefined,
  };
}

type MinimalVoiceProvider = 'inworld' | 'fishaudio' | 'speechify';
const minimalVoice = (provider: MinimalVoiceProvider) => (args: GenerateArgs): SubmitVoiceArgs => ({
  ...voiceBase(args, provider), modelId: str(args.modelId),
});

type GenericVoiceProvider = 'openai' | 'gemini' | 'mistral' | 'cartesia';
function genericVoice(args: GenerateArgs, provider: GenericVoiceProvider): SubmitVoiceArgs {
  const shared = {
    ...voiceBase(args, provider),
    modelId: str(args.modelId),
    outputFormat: str(args.outputFormat),
  };
  if (provider === 'openai') {
    return { ...shared, speed: num(args.speed), instructions: str(args.instructions) };
  }
  if (provider === 'gemini') return { ...shared, instructions: str(args.instructions) };
  if (provider === 'cartesia') {
    return { ...shared, speed: num(args.speed), languageCode: str(args.languageCode) };
  }
  return shared;
}

const VOICE_STRATEGIES = {
  elevenlabs: elevenVoice,
  doubao: doubaoVoice,
  minimax: minimaxVoice,
  inworld: minimalVoice('inworld'),
  fishaudio: minimalVoice('fishaudio'),
  speechify: minimalVoice('speechify'),
  openai: (args) => genericVoice(args, 'openai'),
  gemini: (args) => genericVoice(args, 'gemini'),
  mistral: (args) => genericVoice(args, 'mistral'),
  cartesia: (args) => genericVoice(args, 'cartesia'),
} satisfies Record<VoiceProvider, (args: GenerateArgs) => SubmitVoiceArgs>;

export function buildSubmitVoiceArgs(args: GenerateArgs): SubmitVoiceArgs {
  const requested = args.provider as VoiceProvider;
  const provider = Object.prototype.hasOwnProperty.call(VOICE_STRATEGIES, requested)
    ? requested
    : 'elevenlabs';
  return VOICE_STRATEGIES[provider](args);
}

type MusicMode = NonNullable<SubmitMusicArgs['mode']>;
const musicBase = (args: GenerateArgs, provider: NonNullable<SubmitMusicArgs['provider']>, mode: MusicMode): SubmitMusicArgs => ({
  provider, mode, prompt: str(args.prompt), lyrics: str(args.lyrics),
  audioFormat: args.audioFormat as SubmitMusicArgs['audioFormat'], name: str(args.name),
});

function minimaxMusic(args: GenerateArgs): SubmitMusicArgs {
  const mode = args.mode === 'cover' ? 'cover' : 't2m';
  return {
    ...musicBase(args, 'minimax', mode), isInstrumental: mode === 't2m' ? bool(args.isInstrumental) : undefined,
    lyricsOptimizer: mode === 't2m' ? bool(args.lyricsOptimizer) : undefined,
    sampleRate: num(args.sampleRate), bitrate: num(args.bitrate),
    referenceAssetId: mode === 'cover' ? str(args.referenceAssetId) : undefined,
    coverFeatureId: mode === 'cover' ? str(args.coverFeatureId) : undefined,
  };
}

function atlasMusic(args: GenerateArgs): SubmitMusicArgs {
  return {
    ...musicBase(args, 'atlas', 't2m'),
    isInstrumental: bool(args.isInstrumental),
    sampleRate: num(args.sampleRate),
    bitrate: num(args.bitrate),
  };
}

function murekaMusic(args: GenerateArgs): SubmitMusicArgs {
  const allowed = new Set<MusicMode>(['instrumental', 'song', 'prompt-song', 'soundtrack', 'track']);
  const mode = allowed.has(args.mode as MusicMode) ? args.mode as MusicMode : 'instrumental';
  const common = { ...musicBase(args, 'mureka', mode), count: num(args.count), stream: bool(args.stream) };
  if (mode === 'instrumental') return { ...common, instrumentalId: str(args.instrumentalId) };
  if (mode === 'song') return { ...common, gender: args.gender as SubmitMusicArgs['gender'], referenceId: str(args.referenceId), vocalId: str(args.vocalId), melodyId: str(args.melodyId) };
  if (mode === 'prompt-song') return { ...common, styles: list(args.styles) as SubmitMusicArgs['styles'], referenceId: str(args.referenceId), vocalId: str(args.vocalId) };
  if (mode === 'soundtrack') return { ...common, sourceAssetId: str(args.sourceAssetId), audioStartMs: num(args.audioStartMs), audioEndMs: num(args.audioEndMs) };
  return {
    ...common, sourceAssetId: str(args.sourceAssetId), songId: str(args.songId),
    trackType: args.trackType as SubmitMusicArgs['trackType'], generateStartMs: num(args.generateStartMs),
    generateEndMs: num(args.generateEndMs), vocalGender: args.vocalGender as SubmitMusicArgs['vocalGender'],
  };
}

// Sonilo v2m is video-conditioned: the project video asset (the rendered cut)
// is the input; prompt is a single optional style hint. Everything else is
// provider-specific elsewhere and dropped here.
const soniloMusic = (args: GenerateArgs): SubmitMusicArgs => ({
  provider: 'sonilo', mode: 'v2m', prompt: str(args.prompt), name: str(args.name),
  sourceAssetId: str(args.sourceAssetId),
});

const MUSIC_STRATEGIES = { mureka: murekaMusic, minimax: minimaxMusic, atlas: atlasMusic, sonilo: soniloMusic } as const;
export function buildSubmitMusicArgs(args: GenerateArgs): SubmitMusicArgs {
  const provider = args.provider === 'minimax' || args.provider === 'atlas' || args.provider === 'sonilo' ? args.provider : 'mureka';
  return MUSIC_STRATEGIES[provider](args);
}

const videoBase = (args: GenerateArgs, model: SubmitVideoArgs['model']): SubmitVideoArgs => ({
  model, prompt: str(args.prompt), name: str(args.name),
  durationSeconds: typeof args.durationSeconds === 'number' || typeof args.durationSeconds === 'string' ? args.durationSeconds : undefined,
  resolution: args.resolution as SubmitVideoArgs['resolution'], firstFrame: str(args.firstFrame), lastFrame: str(args.lastFrame),
});

// OFox shares these input fields; its server validator rejects unsupported Ark options.
const seedanceStyleVideo = (model: 'seedance2' | 'byteplus' | 'ofox') => (args: GenerateArgs): SubmitVideoArgs => ({
  ...videoBase(args, model), ratio: str(args.ratio), refImages: list(args.refImages), refVideos: list(args.refVideos),
  refAudios: list(args.refAudios), generateAudio: bool(args.generateAudio), seed: num(args.seed),
  cameraFixed: bool(args.cameraFixed), watermark: bool(args.watermark), returnLastFrame: bool(args.returnLastFrame),
  executionExpiresAfter: num(args.executionExpiresAfter), priority: num(args.priority),
});
const seedanceVideo = seedanceStyleVideo('seedance2');
const byteplusVideo = seedanceStyleVideo('byteplus');
const ofoxVideo = seedanceStyleVideo('ofox');
const klingVideo = (args: GenerateArgs): SubmitVideoArgs => ({
  ...videoBase(args, 'kling'), ratio: str(args.ratio), mode: args.mode as SubmitVideoArgs['mode'],
  refImages: list(args.refImages), refVideos: list(args.refVideos),
  refVideoMode: args.refVideoMode === 'base' || args.refVideoMode === 'feature' ? args.refVideoMode : undefined,
  multiPrompts: Array.isArray(args.multiPrompts) && args.multiPrompts.length ? args.multiPrompts as SubmitVideoArgs['multiPrompts'] : undefined,
  shotType: args.shotType as SubmitVideoArgs['shotType'],
});
const hailuoVideo = (args: GenerateArgs): SubmitVideoArgs => ({
  ...videoBase(args, 'hailuo'), promptOptimizer: bool(args.promptOptimizer), fastPretreatment: bool(args.fastPretreatment),
});
// xAI Grok Imagine Video: text-to-video only — the base fields are the whole surface.
const grokVideo = (args: GenerateArgs): SubmitVideoArgs => videoBase(args, 'grok-imagine-video');
const agnesVideo = (args: GenerateArgs): SubmitVideoArgs => ({
  ...videoBase(args, 'agnes-video'), ratio: str(args.ratio),
  refImages: list(args.refImages), refAudios: list(args.refAudios), seed: num(args.seed),
});

const geminiOmniVideo = (args: GenerateArgs): SubmitVideoArgs => ({
  ...videoBase(args, 'gemini-omni'), ratio: str(args.ratio), refImages: list(args.refImages),
});

const falVideo = (args: GenerateArgs): SubmitVideoArgs => {
  if (args.mode === 'edit') {
    const falModel = str(args.falModel);
    const editModel = getFalVideoEditModel(falModel);
    if (!editModel) {
      const generationModel = FAL_VIDEO_MODELS.find((model) => model.id === falModel);
      if (generationModel) {
        throw new Error(`${generationModel.label} does not support generative video edit; choose an edit model: ${FAL_VIDEO_EDIT_MODELS.map((model) => model.id).join(', ')}`);
      }
      throw new Error(`Choose a Fal video edit model for mode=edit: ${FAL_VIDEO_EDIT_MODELS.map((model) => model.id).join(', ')}`);
    }
    if (!str(args.prompt)) throw new Error('Fal video edit requires a prompt describing the change');
    for (const key of ['refVideoMode', 'promptOptimizer', 'fastPretreatment', 'seed', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority', 'multiPrompts', 'shotType'] as const) {
      if (args[key] !== undefined) throw new Error(`${key} is not supported by the Fal video edit integration`);
    }
    if (args.durationSeconds !== undefined) throw new Error('Fal video edit uses sourceStartSeconds/sourceEndSeconds/sourceDurationSeconds instead of durationSeconds');
    if (str(args.ratio)) throw new Error('Fal video edit preserves the source framing; ratio is not supported');
    if (args.resolution !== undefined) throw new Error('Fal video edit preserves the source framing; resolution is not supported');
    if (str(args.firstFrame) || str(args.lastFrame)) throw new Error('Fal video edit does not accept firstFrame/lastFrame; use sourceAssetId or sourceClipId');
    if (list(args.refVideos)?.length) throw new Error('Fal video edit selects its source through sourceAssetId or sourceClipId');
    if (list(args.refAudios)?.length) throw new Error('Fal video edit does not accept refAudios');
    for (const key of ['sourceStartSeconds', 'sourceEndSeconds', 'sourceDurationSeconds'] as const) {
      if (args[key] !== undefined && (typeof args[key] !== 'number' || !Number.isFinite(args[key]))) {
        throw new Error(`${key} must be a finite number of seconds`);
      }
    }
    if (!str(args.sourceAssetId) && !str(args.sourceClipId)) {
      throw new Error('Fal video edit requires sourceAssetId or sourceClipId');
    }
    if (str(args.sourceAssetId) && str(args.sourceClipId)) {
      throw new Error('Use either sourceAssetId or sourceClipId, not both');
    }
    if (args.sourceEndSeconds !== undefined && args.sourceDurationSeconds !== undefined) {
      throw new Error('Use either sourceEndSeconds or sourceDurationSeconds, not both');
    }
    const editReferences = list(args.refImages);
    if (editReferences?.length && !editModel.supportsReferenceImages) {
      throw new Error(`${editModel.label} does not support reference images`);
    }
    if (editReferences && editReferences.length > editModel.maxReferenceImages) {
      throw new Error(`${editModel.label} supports at most ${editModel.maxReferenceImages} reference image${editModel.maxReferenceImages === 1 ? '' : 's'}`);
    }
    return {
      ...videoBase(args, 'fal'),
      mode: 'edit',
      falModel: editModel.id,
      prompt: str(args.prompt),
      sourceAssetId: str(args.sourceAssetId),
      sourceClipId: str(args.sourceClipId),
      sourceStartSeconds: num(args.sourceStartSeconds),
      sourceEndSeconds: num(args.sourceEndSeconds),
      sourceDurationSeconds: num(args.sourceDurationSeconds),
      keepAudio: bool(args.keepAudio),
      refImages: editReferences,
    };
  }
  for (const key of ['mode', 'refVideoMode', 'promptOptimizer', 'fastPretreatment', 'seed', 'cameraFixed', 'watermark', 'returnLastFrame', 'executionExpiresAfter', 'priority', 'multiPrompts', 'shotType']) {
    if (args[key] !== undefined) throw new Error(`${key} is not supported by the Fal video integration`);
  }
  if (getFalVideoEditModel(str(args.falModel))) {
    throw new Error(`${str(args.falModel)} is an edit-only Fal model; set mode:'edit' to use it`);
  }
  for (const key of ['sourceAssetId', 'sourceClipId', 'sourceStartSeconds', 'sourceEndSeconds', 'sourceDurationSeconds', 'keepAudio'] as const) {
    if (args[key] !== undefined) throw new Error(`${key} is supported by the Fal video edit mode only`);
  }
  return ({
  ...videoBase(args, 'fal'), falModel: str(args.falModel), ratio: str(args.ratio),
  refImages: list(args.refImages), refVideos: list(args.refVideos), refAudios: list(args.refAudios),
  generateAudio: bool(args.generateAudio),
  });
};

const VIDEO_STRATEGIES = {
  pixelrouter: (args: GenerateArgs) => {
    checkPixelRouterInput('video', args);
    return { ...videoBase(args, 'pixelrouter'), pixelRouterModel: str(args.pixelRouterModel), ratio: str(args.ratio) };
  },
  fal: falVideo, seedance2: seedanceVideo, kling: klingVideo, hailuo: hailuoVideo,
  byteplus: byteplusVideo, 'grok-imagine-video': grokVideo, ofox: ofoxVideo,
  'agnes-video': agnesVideo, 'gemini-omni': geminiOmniVideo,
} as const;
export function buildSubmitVideoArgs(args: GenerateArgs): SubmitVideoArgs {
  const model = args.model === undefined ? 'seedance2' : args.model;
  if (model !== 'seedance2' && model !== 'kling' && model !== 'hailuo' && model !== 'byteplus' && model !== 'grok-imagine-video' && model !== 'ofox' && model !== 'agnes-video' && model !== 'pixelrouter' && model !== 'fal' && model !== 'gemini-omni') {
    throw new Error('Unsupported video model; select an available provider before submitting or rerunning.');
  }
  if (args.mode === 'edit' && model !== 'fal') {
    throw new Error(`${String(model)} does not support generative video edit mode; use model:'fal' with an edit falModel (${FAL_VIDEO_EDIT_MODELS.map((editModel) => editModel.id).join(', ')})`);
  }
  return VIDEO_STRATEGIES[model](args);
}

export const buildSubmitSoundArgs = (args: GenerateArgs): SubmitSoundArgs => {
  // Sonilo SFX come from the video itself; ElevenLabs synthesis controls
  // (and the prompt) do not apply and are dropped.
  if (args.provider === 'sonilo') {
    return { provider: 'sonilo', sourceAssetId: str(args.sourceAssetId), name: str(args.name) };
  }
  return {
    provider: 'elevenlabs',
    prompt: String(args.prompt ?? ''), durationSeconds: num(args.durationSeconds), promptInfluence: num(args.promptInfluence),
    loop: bool(args.loop), outputFormat: str(args.outputFormat), name: str(args.name),
  };
};
