import {
  modelText,
  routeSelect,
  localSecret,
  text,
  type SettingsField,
  type SettingsGroup,
  type SettingsVendorPage,
} from './settingsFields';


const COMMON_TRANSCRIPTION_FIELDS: readonly SettingsField[] = [
  {
    name: 'TRANSCRIPTION_LANGUAGE',
    label: '转写语言',
    kind: 'select',
    defaultLabel: '中文（zh）',
    options: [
      { value: 'zh', label: '中文（zh）' },
      { value: 'en', label: '英语（en）' },
      { value: 'it', label: '意大利语（it）' },
      { value: 'ja', label: '日语（ja）' },
      { value: 'ko', label: '韩语（ko）' },
      { value: 'es', label: '西班牙语（es）' },
      { value: 'fr', label: '法语（fr）' },
      { value: 'de', label: '德语（de）' },
      { value: 'ru', label: '俄语（ru）' },
    ],
  },
  {
    name: 'TRANSCRIPTION_DIARIZATION',
    label: '说话人分离',
    kind: 'select',
    defaultLabel: '启用',
    options: [
      { value: '1', label: '启用' },
      { value: '0', label: '停用' },
    ],
  },
  {
    name: 'AUTO_TRANSCRIBE_INGEST',
    label: '导入后自动转写',
    kind: 'select',
    defaultLabel: '仅本地引擎（免费）',
    note: '素材进入媒体池后是否立即转写。本地 Whisper 免费且在本机运行；云端付费供应商建议保持关闭或手动转写。',
    options: [
      { value: 'off', label: '关闭（手动转写）' },
      { value: 'local', label: '仅本地引擎（免费）' },
      { value: 'all', label: '全部引擎（含云端付费）' },
    ],
  },
];

const transcriptionPage = (
  provider: string,
  vendor: SettingsVendorPage['vendor'],
  title: string,
  fields: readonly SettingsField[],
  note?: string,
): SettingsVendorPage => ({
  key: `transcription/${provider}`,
  vendor,
  title,
  note,
  fields: [...fields, ...COMMON_TRANSCRIPTION_FIELDS],
});

const localTranscriptionPage = transcriptionPage('local', 'localasr', '本地模型（whisper）', [
  {
    name: 'LOCAL_ASR_MODEL',
    label: '默认模型',
    kind: 'select',
    defaultLabel: '自动（按设备内存选择）',
    note: '选中的模型需已下载；未选择时按设备内存自动挑选（内存 ≥6GB 用 Small，否则 Base）。',
    options: [
      { value: 'tiny', label: 'Whisper Tiny（约 100MB · 最快）' },
      { value: 'base', label: 'Whisper Base（约 80MB · 均衡）' },
      { value: 'small', label: 'Whisper Small（约 250MB · 推荐）' },
      { value: 'medium', label: 'Whisper Medium（约 1.1GB · 精度最高）' },
      { value: 'large-v3-turbo', label: 'Whisper Large v3 Turbo（约 1.1GB · 多语言最强）' },
    ],
  },
], '转写在本机完成：免费、离线、素材不出本机。模型需先下载，下载与删除在 本地模型 → 本地转写 页（点下方按钮前往）。自动选择设备优势后端：WebGPU 不可用时回退 CPU。本地转写不含说话人分离（全部归为同一位说话人）。');

/** The page with the local Whisper model list (download / delete). */
export const LOCAL_ASR_SETTINGS_ROUTE = 'local/asr';

// The model list lives on 本地模型 → 本地转写. This page used to promise it
// "below" with no way to get there, while runtime errors sent users here (#126).
export const localAsrPage: SettingsVendorPage = {
  ...localTranscriptionPage,
  noteAction: { label: '下载 / 管理本地模型', route: LOCAL_ASR_SETTINGS_ROUTE },
};

export const VOICE_SETTINGS_GROUP: SettingsGroup = {
  key: 'voice',
  title: '配音 / TTS',
  hint: 'submit_voice · 文字转配音，任一厂商即可。',
  route: routeSelect('PREFERRED_VOICE_VENDOR', [{ value: 'vieneu', label: 'VieNeu TTS · VPS riêng' }]),
  vendors: [
    {
      key: 'voice/vieneu', vendor: 'vieneu', title: 'VieNeu TTS · VPS riêng',
      note: 'Tạo key ở Bao Studio → API của tôi → VieNeu. Key được lưu riêng trong trình duyệt này, không ghi vào cấu hình chung trên VPS; chỉ gửi khi tạo giọng đọc.',
      fields: [
        localSecret('VIENEU_TTS_API_KEY', 'VieNeu API Key', 'Dán key vừa tạo trong API của tôi. Key chỉ nằm trong trình duyệt hiện tại.'),

        modelText('VIENEU_TTS_MODEL', 'Model', 'vieneu-v3-turbo'),
        text('VIENEU_TTS_VOICE', 'Giọng mặc định', 'Hải Đăng'),
      ],
    },
  ],
};

export const TRANSCRIPTION_SETTINGS_GROUP: SettingsGroup = {
  key: 'transcription',
  title: '转写 / 口播剪辑',
  hint: 'transcribe_track · 词级字幕、清口水、删词。',
  route: routeSelect('PREFERRED_TRANSCRIPTION_PROVIDER', [{ value: 'local', label: '本地模型（免费 · 离线）' }]),
  vendors: [
    localAsrPage,
  ],
};

export const ROUTE_NEEDS: Record<string, readonly (readonly string[])[]> = {
  fal: [['FAL_KEY']],
  'gpt-image-2': [['IMAGE_API_KEY'], ['OPENAI_API_KEY']],
  'nano-banana': [['GEMINI_API_KEY']],
  'image-01': [['MINIMAX_API_KEY']],
  'grok-imagine': [['LLM_XAI_OAUTH_API_KEY'], ['LLM_XAI_API_KEY']],
  'grok-imagine-video': [['LLM_XAI_OAUTH_API_KEY'], ['LLM_XAI_API_KEY']],
  ofox: [['LLM_OFOX_API_KEY']],
  elevenlabs: [['ELEVENLABS_API_KEY']],
  doubao: [['DOUBAO_TTS_API_KEY']],
  minimax: [['MINIMAX_API_KEY']],
  openai: [['OPENAI_API_KEY']],
  gemini: [['GEMINI_API_KEY']],
  mistral: [['LLM_MISTRAL_API_KEY']],
  cartesia: [['CARTESIA_API_KEY']],
  assemblyai: [['ASSEMBLYAI_API_KEY']],
  local: [[]],
  deepgram: [['DEEPGRAM_API_KEY']],
  groq: [['GROQ_API_KEY']],
  seedance2: [['SEEDANCE_API_KEY']],
  kling: [['KLING_API_KEY']],
  hailuo: [['MINIMAX_API_KEY']],
  mureka: [['MUREKA_API_KEY']],
  atlas: [['ATLASCLOUD_API_KEY']],
  sonilo: [['SONILO_API_KEY']],
};
