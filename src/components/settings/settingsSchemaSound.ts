// Sound-effect vendor group, split out of settingsSchema.ts to stay under the
// 500-line source ceiling. Display-only data: no logic lives here.
import { modelPicker, secret, text, type SettingsGroup } from './settingsFields';

export const SOUND_SETTINGS_GROUP: SettingsGroup = {
  key: 'sound',
  title: '音效 / SFX',
  hint: 'submit_sound · 文字生成音效，或按成片生成音效，任一厂商即可。',
  vendors: [
    { key: 'sound/elevenlabs', vendor: 'elevenlabs', title: 'ElevenLabs',
      note: '与「配音 / TTS」共用 ELEVENLABS_API_KEY；eleven_text_to_sound_v2 支持 loop 循环与 0.5–30 秒时长。',
      fields: [
        secret('ELEVENLABS_API_KEY', 'API Key'),
        text('ELEVENLABS_BASE_URL', 'Base URL', '默认 https://api.elevenlabs.io'),
        modelPicker('ELEVENLABS_SOUND_MODEL', '音效模型', 'eleven_text_to_sound_v2',
          ['eleven_text_to_sound_v2']),
      ] },
    { key: 'sound/sonilo', vendor: 'sonilo', title: 'Sonilo',
      note: '按成片生成音效：把渲染好的视频交给 Sonilo，免版税、可商用（以条款为准）；同一个 Key 也用于按成片生成配乐。',
      fields: [
        secret('SONILO_API_KEY', 'API Key'),
        text('SONILO_BASE_URL', 'Base URL', '默认 https://api.sonilo.com'),
      ] },
  ],
};
