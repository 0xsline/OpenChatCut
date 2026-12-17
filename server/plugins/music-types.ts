export type MusicProvider = 'mureka' | 'minimax' | 'atlas' | 'sonilo';
export type MusicMode = 'instrumental' | 'song' | 'prompt-song' | 'soundtrack' | 'track' | 't2m' | 'cover' | 'v2m';
export type MusicAudioFormat = 'mp3' | 'wav' | 'pcm' | 'flac';
export type MurekaStyle = 'pop' | 'rock' | 'jazz' | 'r&b' | 'edm' | 'ambient' | 'folk'
  | 'latin' | 'k-pop' | 'j-pop' | 'house' | 'gospel' | 'lo-fi';
export type MurekaTrackType = 'Vocals' | 'Instrumental' | 'Drums' | 'Bass' | 'Guitar'
  | 'Keyboard' | 'Percussion' | 'Strings' | 'Synth' | 'FX' | 'Brass' | 'Woodwinds';

export interface MusicOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  minimaxBaseUrl: string;
  minimaxApiKey: string;
  minimaxModel: string;
  atlasBaseUrl: string;
  atlasApiKey: string;
  atlasModel: string;
  soniloBaseUrl: string;
  soniloApiKey: string;
  baoWan2gpApiKey: string;
}

export interface MusicRequest {
  operationId?: string;
  sourceRevisions?: string[];
  prompt?: string;
  name?: string;
  provider?: string;
  mode?: MusicMode;
  lyrics?: string;
  isInstrumental?: boolean;
  lyricsOptimizer?: boolean;
  sampleRate?: number;
  bitrate?: number;
  audioFormat?: MusicAudioFormat;
  referenceAudioPath?: string;
  coverFeatureId?: string;
  count?: number;
  stream?: boolean;
  styles?: MurekaStyle[];
  gender?: 'female' | 'male';
  referenceId?: string;
  instrumentalId?: string;
  vocalId?: string;
  melodyId?: string;
  sourceAssetPath?: string;
  sourceAssetKind?: 'audio' | 'image' | 'video';
  audioStartMs?: number;
  audioEndMs?: number;
  songId?: string;
  trackType?: MurekaTrackType;
  generateStartMs?: number;
  generateEndMs?: number;
  vocalGender?: 'female' | 'male';
  wanGpModelType?: string;
  wanGpSettings?: Record<string, unknown>;
}

export interface ValidMusicRequest extends MusicRequest {
  provider: MusicProvider;
  mode: MusicMode;
  prompt: string;
  name: string;
  isInstrumental: boolean;
  lyricsOptimizer: boolean;
  sampleRate: number;
  bitrate: number;
  audioFormat: MusicAudioFormat;
  count: number;
  stream: boolean;
  coverMode: boolean;
}

export interface MurekaChoice {
  index?: number;
  audio_url?: string;
  url?: string;
  wav_url?: string;
  flac_url?: string;
}

export interface MurekaTask {
  id?: string;
  status?: string;
  failed_reason?: string;
  choices?: MurekaChoice[];
}
