import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n/locale';
import { theme } from '../../theme';
import { loadOpenRouterModelCatalog, selectAgentModel } from '../../agent/model-selection';
import { Icon } from '../icons';
import { ComposerPopover } from './ComposerPopover';
import type { ComposerModelView } from './useComposerModelView';
import codexPng from '../../../assets/vendor-icons/codex-color.png';
import copilotSvg from '../../../assets/vendor-icons/copilot.svg?raw';
import claudeSvg from '../../../assets/vendor-icons/claude-color.svg';

function ChoiceLogo({ backend }: { backend: 'api' | 'codex' | 'copilot' | 'claude-code' }) {
  if (backend === 'copilot') {
    return <span aria-hidden style={{ width: 18, height: 18, borderRadius: 5, flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', background: theme.panel, border: `0.5px solid ${theme.borderLight}`, color: theme.text, fontSize: 12 }} dangerouslySetInnerHTML={{ __html: copilotSvg }} />;
  }
  if (backend !== 'codex' && backend !== 'claude-code') return null;
  return <img src={backend === 'codex' ? codexPng : claudeSvg} alt="" aria-hidden style={{ width: 18, height: 18, borderRadius: 5, objectFit: 'contain', flex: '0 0 auto', background: theme.panel, border: `0.5px solid ${theme.borderLight}` }} />;
}

type CatalogFilter = 'all' | 'free' | 'tools';
function isFree(choice: ComposerModelView['modelState']['choices'][number]): boolean {
  return !!choice.openRouter && Number(choice.openRouter.promptPrice) === 0 && Number(choice.openRouter.completionPrice) === 0;
}
function priceLabel(choice: ComposerModelView['modelState']['choices'][number]): string {
  if (!choice.openRouter) return '';
  if (isFree(choice)) return 'Free';
  const input = Number(choice.openRouter.promptPrice) * 1_000_000;
  const output = Number(choice.openRouter.completionPrice) * 1_000_000;
  if (!Number.isFinite(input) || !Number.isFinite(output)) return '';
  const fmt = (n: number) => n < 0.01 ? n.toFixed(4) : n.toFixed(2).replace(/\.00$/, '');
  return `$${fmt(input)} / $${fmt(output)} per 1M`;
}

export function ComposerModelPicker({ anchor, onClose, view }: {
  readonly anchor: HTMLElement | null;
  readonly onClose: () => void;
  readonly view: ComposerModelView;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const openRouterCount = view.modelState.choices.filter((choice) => choice.backend === 'api' && choice.provider === 'openrouter').length;

  useEffect(() => {
    let active = true;
    loadOpenRouterModelCatalog()
      .then(() => { if (active) { setCatalogLoading(false); setCatalogError(''); } })
      .catch((error) => { if (active) { setCatalogLoading(false); setCatalogError(error instanceof Error ? error.message : 'OpenRouter model catalog unavailable'); } });
    return () => { active = false; };
  }, []);

  const filteredChoices = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return view.modelState.choices.filter((choice) => {
      if (filter === 'free' && !isFree(choice)) return false;
      if (filter === 'tools' && choice.openRouter && !choice.openRouter.supportsTools) return false;
      if (!needle) return true;
      return [choice.model, choice.providerLabel, choice.openRouter?.name, choice.openRouter?.upstream]
        .filter(Boolean).join(' ').toLocaleLowerCase().includes(needle);
    });
  }, [filter, query, view.modelState.choices]);

  const filterButton = (value: CatalogFilter, label: string) => (
    <button type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
      style={{ border: `1px solid ${filter === value ? theme.accent : theme.border}`, borderRadius: 999, padding: '4px 9px', background: filter === value ? theme.panel : 'transparent', color: filter === value ? theme.text : theme.textDim, fontSize: 10.5, cursor: 'pointer' }}>{label}</button>
  );

  return (
    <ComposerPopover width={430} anchor={anchor} onClose={onClose}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 10.5, color: theme.textDim, padding: '4px 8px 7px' }}>
        <span>{t('本条对话使用的模型')}</span>
        <span title={view.contextTitle} style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{view.contextLabel}</span>
      </div>
      <div style={{ padding: '2px 7px 7px' }}>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('搜索 OpenRouter 模型或厂商…')}
          aria-label={t('搜索 OpenRouter 模型')} style={{ boxSizing: 'border-box', width: '100%', height: 32, padding: '0 9px', border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 11 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 7 }}>
          {filterButton('all', t('全部'))}{filterButton('free', t('免费'))}{filterButton('tools', t('可调用工具'))}
          <small style={{ marginLeft: 'auto', color: theme.textDim }}>{catalogLoading ? t('正在读取目录…') : `${openRouterCount} ${t('个 OpenRouter 模型')}`}</small>
        </div>
        {catalogError && <small role="status" style={{ display: 'block', paddingTop: 5, color: theme.danger }}>{catalogError} · {t('稍后重试')}</small>}
      </div>
      {view.modelState.choices.length === 0 && (
        <div style={{ padding: '7px 9px 9px', color: theme.textDim, fontSize: 11.5, lineHeight: 1.5 }}>
          {view.modelState.loaded ? t('请先在设置中配置一个模型厂商。') : t('正在读取模型配置…')}
        </div>
      )}
      <div style={{ maxHeight: 'min(52vh, 430px)', overflowY: 'auto', overscrollBehavior: 'contain' }}>
        {filteredChoices.map((choice) => {
          const active = choice.id === view.modelState.activeId;
          const modelName = choice.openRouter?.name || choice.providerLabel;
          const capability = choice.openRouter
            ? `${priceLabel(choice)}${choice.openRouter.supportsTools ? ` · ${t('Gọi công cụ')}` : ` · ${t('Chỉ chat, không gọi công cụ')}`}`
            : choice.model;
          return (
            <button type="button" key={choice.id} aria-pressed={active} title={`${modelName} · ${choice.model}`}
              onClick={() => { selectAgentModel(choice.id); onClose(); }}
              style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '7px 9px', border: 0, borderRadius: 3, background: active ? theme.panel : 'transparent', color: theme.text, cursor: 'pointer', textAlign: 'left' }}>
              <ChoiceLogo backend={choice.backend} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: 11.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{modelName}</strong>
                <small style={{ display: 'block', color: theme.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{choice.openRouter ? `${choice.model} · ${capability}` : choice.model}</small>
              </span>
              {active && <span style={{ color: theme.accent, lineHeight: 0 }}><Icon name="check" size={13} /></span>}
            </button>
          );
        })}
        {filteredChoices.length === 0 && <div style={{ padding: 12, color: theme.textDim, fontSize: 11 }}>{t('Không tìm thấy model phù hợp.')}</div>}
      </div>
    </ComposerPopover>
  );
}