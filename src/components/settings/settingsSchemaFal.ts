// Fal.ai vendor page, split out of settingsSchema.ts to respect the 500-line
// source ceiling.
import { FAL_MODELS } from '../../../shared/fal-models';
import { secret, type SettingsVendorPage } from './settingsFields';

export const falPage = (cap: 'image' | 'video'): SettingsVendorPage => ({
  key: `${cap}/fal`, vendor: 'fal', title: 'Fal.ai',
  note: '选择 Fal.ai 作为默认厂商，然后选择模型。聊天中指定的模型优先于此默认值。',
  fields: [
    secret('FAL_KEY', 'API Key'),
    {
      name: cap === 'image' ? 'FAL_IMAGE_MODEL' : 'FAL_VIDEO_MODEL',
      label: cap === 'image' ? '生图模型' : '视频模型', kind: 'select',
      options: [
        { value: '', label: '每次询问（默认）' },
        ...FAL_MODELS.filter((model) => model.kind === cap).map(({ id, label }) => ({ value: id, label })),
      ],
    },
  ],
});
