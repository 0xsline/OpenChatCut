// Model text input, picker, and the retirement warning shared by provider pages.
import { useT } from '../../i18n/locale';
import { isRetiredModel, retirementFor } from '../../../shared/model-retirements';
import { fieldPlaceholder, type SettingsField } from './settingsSchema';
import { theme } from '../../theme';
import type { SettingsDirectory } from './useModelDirectory';
import { WARN, input, select, clearBtn } from './settingsVendorPane.styles';

interface TextInputProps {
  suggestions?: readonly string[]; field: SettingsField; shown: string; reveal: boolean; configured: boolean; stagedClear: boolean;
  onStage: (field: SettingsField, raw: string) => void;
}

export function TextInput({ field, suggestions, shown, reveal, configured, stagedClear, onStage }: TextInputProps) {
  const ids = suggestions ?? field.options?.map(option => option.value);
  const listId = field.kind === 'text' && ids?.length ? `cc-dl-${field.name}` : undefined;
  const displayValue = stagedClear ? shown : shown || field.defaultValue || '';
  return (
    <>
      <input
        type={field.kind === 'secret' && !reveal ? 'password' : 'text'}
        autoComplete="off" spellCheck={false} list={listId}
        value={displayValue}
        onChange={(e) => onStage(field, e.target.value)}
        placeholder={fieldPlaceholder(field, configured, stagedClear)}
        style={stagedClear ? { ...input, border: `0.5px solid ${WARN}` } : input}
      />
      {listId && (
        <datalist id={listId}>
          {ids?.map(id => <option key={id} value={id} />)}
        </datalist>
      )}
    </>
  );
}

/** A saved model the provider has shut down (or will shut down) is warned about, never rewritten. */
export function RetirementHint({ model }: { readonly model: string }) {
  const t = useT();
  const retirement = retirementFor(model);
  if (!retirement) return null;
  return (
    <span style={{ fontSize: 10.5, color: WARN }}>
      {isRetiredModel(model)
        ? t('该模型已于 {date} 停用', { date: retirement.retiredAt })
        : t('该模型将于 {date} 停用', { date: retirement.retiredAt })}
      {retirement.replacement && <> {t('建议改用 {model}', { model: retirement.replacement })}</>}
    </span>
  );
}

export function ModelInput({ field, shown, models, reveal, loading, configured, stagedClear, onStage }: {
  field: SettingsField;
  shown: string;
  models: readonly string[];
  reveal: boolean;
  loading?: boolean;
  configured: boolean;
  stagedClear: boolean;
  onStage: (field: SettingsField, raw: string) => void;
}) {
  const t = useT();
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', gap: 7 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <TextInput field={field} suggestions={models} shown={shown} reveal={reveal} configured={configured}
          stagedClear={stagedClear} onStage={onStage} />
      </div>
      <select
        value=""
        aria-label={t('选择模型')}
        title={t('选择模型')}
        disabled={models.length === 0}
        aria-busy={loading === true}
        onChange={(event) => {
          if (event.target.value) onStage(field, event.target.value);
        }}
        style={{ ...select, width: 118, flex: '0 0 118px' }}
      >
        <option value="">{loading ? t('读取中…') : t('选择模型')}</option>
        {[...new Set(models)].map((model) => <option key={model} value={model}>{model}</option>)}
      </select>
    </div>
  );
}

export function DirectoryStatus({ directory }: { directory: SettingsDirectory }) {
  const t = useT();
  const { source, pending, failed, refresh, models, draft } = directory;
  const label = source === 'preview' ? t('测试目录') : source === 'live' ? t('接口目录') : t('内置目录');
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 10.5, color: theme.textDim }}>
      <span role="status">
        {label} · {t('{n} 个模型', { n: models.length })}
        {pending ? ' · ' + t('读取中…') : failed
          ? <span style={{ color: theme.danger }}> · {source === 'live' ? t('更新失败，沿用上次结果') : t('未读取到可用模型')}</span>
          : draft && source !== 'preview' ? ' · ' + t('测试连接以读取当前配置') : null}
      </span>
      {refresh && <button type="button" disabled={pending}
        onClick={event => { event.preventDefault(); refresh(); }}
        style={{ ...clearBtn, color: theme.textDim, opacity: pending ? 0.6 : 1 }}>
        {t('刷新目录')}
      </button>}
    </span>
  );
}
