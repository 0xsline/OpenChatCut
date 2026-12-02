// DreamAPI vendor page, split out of settingsSchema.ts to respect the
// 500-line source ceiling.
import { dreamApiModelsByKind, type DreamApiKind } from '../../../shared/dreamapi-models';
import { secret, type SettingsVendorPage } from './settingsFields';

export const DREAMAPI_NOTE = 'DreamAPI。密钥只保存在本机服务里，请到 DreamAPI 控制台自行注册充值后填写。聊天里指定的模型优先于这里的默认值。';
export const dreamApiPage = (cap: DreamApiKind): SettingsVendorPage => ({
  key: `${cap}/dreamapi`, vendor: 'dreamapi', title: 'DreamAPI',
  note: DREAMAPI_NOTE,
  fields: [
    secret('DREAMAPI_API_KEY', 'API Key'),
    {
      name: cap === 'image' ? 'DREAMAPI_IMAGE_MODEL' : cap === 'video' ? 'DREAMAPI_VIDEO_MODEL' : 'DREAMAPI_VOICE_MODEL',
      label: '默认模型', kind: 'select',
      options: [
        { value: '', label: '每次询问（默认）' },
        ...dreamApiModelsByKind(cap).map(({ id, label }) => ({ value: id, label })),
      ],
    },
  ],
});

