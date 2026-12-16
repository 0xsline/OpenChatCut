import { JEV_FLAGS } from '../../../shared/jev';
import { DECISIONS, decisionServices, defaultDecisionModel } from '../../../shared/decision';
import { decisionCatalog } from '../../../shared/decision-catalog';
import { secret, type SettingsGroup, type SettingsField } from './settingsFields';

function choice(name: string, label: string): SettingsField {
  return { name, label, kind: 'toggle', defaultValue: '0' };
}

export const jevSettings: SettingsGroup = {
  key: 'jev', title: '决策服务',
  hint: '可选增强。只使用左侧指定的服务，功能开关全局生效。未配置时保留原有剪辑流程。',
  route: {
    name: 'DECISION_PROVIDER', label: '当前决策服务', kind: 'select',
    options: [
      { value: 'off', label: '停用' },
      ...decisionServices.map(id => ({ value: id === 'typesafe' ? '' : id, label: DECISIONS[id].title })),
    ],
  },
  vendors: decisionServices.map(id => {
    const service = DECISIONS[id];
    return {
      key: 'jev/' + id, title: service.title, vendor: id,
      note: '高光会发送候选文字稿、主题和筛选要求，精剪会发送当前片段文字稿。工具补选会发送本次请求或工具查询、工具名和简短用途。检索会发送查询、候选说明或口播片段，复查会发送字幕原译文或发布标题与简介。不上传音视频。',
      fields: [
        secret(service.key, id === 'cloudflare' ? 'API Token' : 'API Key'),
        ...(id === 'cloudflare' ? [secret('CLOUDFLARE_DECISION_ACCOUNT_ID', 'Account ID')] : []),
        { name: service.model, label: '决策模型', kind: 'select', defaultLabel: defaultDecisionModel(id),
          options: decisionCatalog[id].map(m => ({ value: m.id, label: m.name })) },
        choice(JEV_FLAGS.highlights, '智能高光筛选'),
        choice(JEV_FLAGS.cleanup, '口播精剪建议'),
        choice(JEV_FLAGS.routing, 'Agent 工具补选'),
        choice(JEV_FLAGS.catalog, '素材与口播检索'),
        choice(JEV_FLAGS.translation, '字幕翻译复查'),
        choice(JEV_FLAGS.publish, '发布文案复查'),
      ],
    };
  }),
};
