import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { theme } from '../../theme';
import { t, useT } from '../../i18n/locale';
import { Icon } from '../icons';
import { VendorIcon } from './vendorIcons';
import { applyLiveCaps, applyLiveKeyStatus, applyLiveModels, applyLocalVieNeuKeyStatus, applyLocalWanGpMediaKeyStatus } from '../../agent/capabilities';
import { applyAgentModelStatus } from '../../agent/model-selection';
import {
  TRANSCRIPTION_DIARIZATION_KEY,
  TRANSCRIPTION_LANGUAGE_KEY,
  setPreferredTranscriptionProvider,
} from '../../transcript/provider';
import { isTranscriptionProviderId } from '../../transcript/types';
import { isAsrModelTier } from '../../../shared/asr-models';
import { setAutoTranscribeIngest } from '../../transcript/provider';
import { FieldRow, ON, VendorPane, WARN, type FieldCtx } from './settingsVendorPane';
import { useCodexSettings } from './useCodexSettings';
import { useClaudeCodeSettings } from './useClaudeCodeSettings';
import type { CodexAgentStatus } from '../../../shared/codex-agent';
import type { CopilotAgentStatus } from '../../../shared/copilot-agent';
import type { ClaudeCodeAgentStatus } from '../../../shared/claude-code-agent';
import { useCopilotSettings } from './useCopilotSettings';
import { stageFieldValue } from './codexReasoning';
import { SettingsVersionControl } from './SettingsVersionControl';
import {
  CURRENT_APP_VERSION,
  formatDisplayVersion,
  getUpstreamUpdateState,
  hasDesktopUpdateSupport,
  subscribeUpstreamUpdate,
} from '../../ui/upstreamUpdate';
import {
  resolveUpstreamUpdateAction,
  runUpstreamUpdateCommand,
} from '../../ui/upstreamUpdateAction';
import {
  SETTINGS_CATEGORIES, buildPatch, categoryGroupStats, findGroup, groupConfigured,
  modelValue, omitKey, readLocalSecret, savedMessage, vendorConfigured,
  type KeyStatusResponse, type SettingsCategory, type SettingsField, type SettingsGroup,
  type SettingsVendorPage, type StagedValues as Values,
} from './settingsSchema';
import {
  bodyRow, btnGhost, btnPrimary, catRow, chevronBox, dot, foot, footMsg,
  head, iconBtn, licenseLink, navLabel, navRowStyle, overlay, panel, revealLabel,
  routeBox, sidebar, sidebarNote, treeScroll, vendorCol,
} from './SettingsDialog.styles';

// Global settings modal, three columns: left = "Classification → Capability" two-level collapsible tree (capability row = status indicator + name);
// Center = list of providers under the current capability (generating four capabilities with a "default provider" route select at the top);
// Right = Select the provider's configuration page (header = icon + name + configuration status, body = fields).
// The key value only flows to the dev server via POST /api/keys (stored in memory + .env.local, already gitignore),
// Server-side injection; GET only returns Boolean for secret, never backfills. The model/routing field is a non-secret configuration and the current value is
// Echoed through GET's models channel.
// values semantics: field name appearing in values = temporary changes; '' = explicit temporary clearing (sent when saving,
// The backend treats the empty string as deleting the key and deletes the row from .env.local, which means "return to default" for the model field). Temporary baseline:
// Model field = current value on the server, the rest = '' (the echoed value is not temporarily stored, only the actual changes are entered into the values);
// values are shared globally by field name and the switching tree nodes are not cleared (MINIMAX_* instant synchronization across capability pages).
// The right column (vendor configuration page + field rendering + test connection) is in settingsVendorPane.tsx.
const CLOSE_CONFIRM_MS = 2000;

// ── hooks ─────────────────────────────────────────────────────────────────

function useKeyStatus(): {
  status: KeyStatusResponse | null;
  setStatus: (s: KeyStatusResponse) => void;
  loadError: string | null;
} {
  const [status, setStatus] = useState<KeyStatusResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/keys')
      .then(async (r) => {
        const d = (await r.json().catch(() => null)) as KeyStatusResponse | null;
        if (!r.ok || !d || typeof d !== 'object' || !('keys' in d)) throw new Error('keys-unavailable');
        return d;
      })
      .then((d) => { if (alive) setStatus(d); })
      .catch(() => { if (alive) setLoadError(t('无法读取配置（dev 服务未就绪？）')); });
    return () => { alive = false; };
  }, []);
  return { status, setStatus, loadError };
}

/** Keep runtime transcription preferences in sync with server-saved settings. */
function syncTranscriptionPreferences(models: Record<string, string>): void {
  try {
    localStorage.setItem(TRANSCRIPTION_LANGUAGE_KEY, models.TRANSCRIPTION_LANGUAGE?.trim() || 'zh');
    localStorage.setItem(
      TRANSCRIPTION_DIARIZATION_KEY,
      models.TRANSCRIPTION_DIARIZATION === '0' ? '0' : '1',
    );
  } catch {
    // Best-effort; runtime language and diarization defaults remain in effect.
  }
  const provider = models.PREFERRED_TRANSCRIPTION_PROVIDER;
  setPreferredTranscriptionProvider(isTranscriptionProviderId(provider) ? provider : 'assemblyai');
  const ingest = models.AUTO_TRANSCRIBE_INGEST;
  if (ingest === 'off' || ingest === 'local' || ingest === 'all') setAutoTranscribeIngest(ingest);
}

/** Keep the runtime ASR model tier in sync with the saved setting ('' → auto). */
function syncLocalAsrModel(saved: string | undefined): void {
  try {
    // Validate against the catalog, never a hand-written list: a tier missing
    // here is discarded silently and the previous selection stays in force.
    if (isAsrModelTier(saved ?? '')) localStorage.setItem('cc.asrModel', saved ?? '');
  } catch {
    // Best-effort; the auto tier stays in effect.
  }
}

function useSaveKeys(values: Values, fields: readonly SettingsField[], onSaved: (next: KeyStatusResponse | null) => void): {
  save: () => Promise<void>; saving: boolean; msg: string | null; error: string | null;
} {
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async (): Promise<void> => {
    const patch = buildPatch(values, fields);
    if (Object.keys(patch).length === 0) { setMsg(t('没有改动')); return; }
    setSaving(true); setError(null); setMsg(null);
    try {
      const res = await fetch('/api/keys', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      });
      const body = await res.json().catch(() => ({})) as Partial<KeyStatusResponse> & { error?: string };
      if (!res.ok) throw new Error(body.error || t('保存失败 ({n})', { n: res.status }));
      onSaved(body as KeyStatusResponse);
      setMsg(body.restartRequired ? t('已保存 · 重启应用后新的工程存储目录才会生效') : savedMessage());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return { save, saving, msg, error };
}

/** Anti-accidental closing: When there are unsaved changes, Mask/Esc will only warn you for the first time, and it will be truly closed when triggered again within 2 seconds. */
function useCloseGuard(dirty: boolean, onClose: () => void): { requestClose: () => void; warn: string | null } {
  const [warn, setWarn] = useState<string | null>(null);
  const armedAt = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const requestClose = (): void => {
    if (!dirty || Date.now() - armedAt.current < CLOSE_CONFIRM_MS) { onClose(); return; }
    armedAt.current = Date.now();
    setWarn(t('有未保存改动，再按一次关闭将丢弃'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setWarn(null); armedAt.current = 0; }, CLOSE_CONFIRM_MS);
  };
  return { requestClose, warn };
}

function useEscape(handler: () => void): void {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') ref.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function useHover(): [boolean, { onMouseEnter: () => void; onMouseLeave: () => void }] {
  const [hovered, setHovered] = useState(false);
  return [hovered, { onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) }];
}

/** The left tree capability is selected + the middle column provider is selected; when changing capabilities, the middle column is reset to the first provider with the capability. */
function useTreeSelection(initialVendor?: string): {
  group: SettingsGroup; page: SettingsVendorPage;
  selectGroup: (key: string) => void; selectVendor: (key: string) => void;
  openPage: (vendorKey: string) => void;
} {
  const seeded = seedSelection(initialVendor);
  const [groupKey, setGroupKey] = useState<string>(seeded.group.key);
  const [vendorKey, setVendorKey] = useState<string>(seeded.vendor.key);
  const group = findGroup(groupKey);
  const page = group.vendors.find((v) => v.key === vendorKey) ?? group.vendors[0];
  const selectGroup = (key: string): void => {
    const nextGroup = findGroup(key);
    setGroupKey(key);
    setVendorKey(nextGroup.vendors[0].key);
  };
  // Jump to a page in any group, resolved the same way as initialVendor.
  const openPage = (vendorKey: string): void => {
    const target = seedSelection(vendorKey);
    setGroupKey(target.group.key);
    setVendorKey(target.vendor.key);
  };
  return { group, page, selectGroup, selectVendor: setVendorKey, openPage };
}

/** Open on a specific vendor page when the caller routed here (e.g. the chat's missing-model-pack button). */
function seedSelection(initialVendor?: string): { group: SettingsGroup; vendor: SettingsVendorPage } {
  for (const category of SETTINGS_CATEGORIES) {
    for (const group of category.groups) {
      const vendor = group.vendors.find((v) => v.key === initialVendor);
      if (vendor) return { group, vendor };
    }
  }
  const first = SETTINGS_CATEGORIES[0].groups[0];
  return { group: first, vendor: first.vendors[0] };
}

// ── Main component ───────────────────────────────────────────────────────────

/** After successful saving, let the agent side immediately perceive: caps / key Boolean / model routing / LLM interface and model. */
function applySavedToAgent(next: KeyStatusResponse): void {
  applyLiveCaps(next.caps);
  applyLiveKeyStatus(next.keys);
  // VieNeu and WanGP keys now use server keystore (synced across devices).
  // No local-secret re-merge needed.
  if (next.models) applyLiveModels(next.models);
  if (next.models) applyAgentModelStatus(next.keys, next.models);
}


function useFieldContext(
  status: KeyStatusResponse | null,
  values: Values,
  setValues: React.Dispatch<React.SetStateAction<Values>>,
  reveal: boolean,
  refreshStatus: () => Promise<void>,
  copilotEnabled: boolean,
  openPage: (route: string) => void,
): FieldCtx {
  const [modelOptions, setModelOptions] = useState<Record<string, readonly string[]>>({});
  const [autoClearedEffort, setAutoClearedEffort] = useState<string | null>(null);
  const codex = useCodexSettings(
    modelValue(status, 'CODEX_MODEL'),
    modelValue(status, 'CODEX_REASONING_EFFORT'),
  );
  const copilot = useCopilotSettings(copilotEnabled);
  const claudeCode = useClaudeCodeSettings(modelValue(status, 'CLAUDE_CODE_MODEL'));
  const onStage = (field: SettingsField, raw: string): void => {
    const staged = stageFieldValue(values, field, raw, status, codex.models, autoClearedEffort);
    setValues(staged.values);
    setAutoClearedEffort(staged.autoClearedEffort);
  };
  useEffect(() => {
    if (!('CODEX_MODEL' in values) && !('CODEX_REASONING_EFFORT' in values)) {
      setAutoClearedEffort(null);
    }
  }, [values]);
  const onToggleClear = (field: SettingsField): void => {
    if (field.name === 'CODEX_MODEL' || field.name === 'CLAUDE_CODE_MODEL') {
      onStage(field, values[field.name] === '' ? modelValue(status, field.name) : '');
      return;
    }
    setValues((previous) => previous[field.name] === ''
      ? omitKey(previous, field.name)
      : { ...previous, [field.name]: '' });
  };
  return {
    status, values, reveal, onStage, onToggleClear, modelOptions, codex, copilot, claudeCode,
    refreshStatus, openPage,
    onModelsDiscovered: (name, models) => {
      setModelOptions((previous) => ({ ...previous, [name]: [...new Set(models)] }));
    },
  };
}

export function SettingsDialog({ onClose, initialVendor }: { onClose: () => void; initialVendor?: string }) {
  const t = useT();
  const updateState = useSyncExternalStore(
    subscribeUpstreamUpdate,
    getUpstreamUpdateState,
    getUpstreamUpdateState,
  );
  const { status, setStatus, loadError } = useKeyStatus();
  const [values, setValues] = useState<Values>({});
  const { group, page, selectGroup, selectVendor, openPage } = useTreeSelection(initialVendor);
  const [reveal, setReveal] = useState(false);
  const refreshStatus = async (): Promise<void> => {
    try {
      const response = await fetch('/api/keys');
      if (!response.ok) return;
      const next = (await response.json().catch(() => null)) as KeyStatusResponse | null;
      if (!next || typeof next !== 'object' || !('keys' in next)) return;
      setStatus(next);
      applySavedToAgent(next);
    } catch {
      // Keep the stale snapshot; the next save or dialog open refreshes it.
    }
  };
  const ctx = useFieldContext(status, values, setValues, reveal, refreshStatus,
    page.connection === 'copilot', openPage);
  useEffect(() => {
    if (!status?.models) return;
    syncTranscriptionPreferences(status.models);
    syncLocalAsrModel(status.models.LOCAL_ASR_MODEL);
  }, [status]);
  const autoOpenedProvider = useRef(false);
  useEffect(() => {
    if (autoOpenedProvider.current || initialVendor || !status?.models) return;
    autoOpenedProvider.current = true;
    const provider = status.models.LLM_PROVIDER?.trim();
    if (status.keys?.LLM_OPENROUTER_API_KEY?.configured) openPage('llm/openrouter');
    else if (provider) openPage(`llm/${provider}`);
  }, [status, initialVendor, openPage]);
  const { save, saving, msg, error } = useSaveKeys(values, page.fields, (next, localVieNeuConfigured) => {
    if (next) setStatus(next);
    // Desktop: the main process owns the zoom factor; re-apply after the
    // saved UI_SCALE changed so the change is visible immediately.
    void window.openChatCutDesktop?.windowAction('apply-ui-scale');
    if (next) applySavedToAgent(next);
    if (localVieNeuConfigured !== undefined) {
      applyLocalVieNeuKeyStatus(localVieNeuConfigured, Boolean(next?.caps?.voice ?? status?.caps?.voice));
      applyLocalWanGpMediaKeyStatus(Boolean(readLocalSecret('BAO_WANGP_MEDIA_API_KEY')));
    }
    // The status effect synchronizes all transcription runtime preferences.
    setValues({});
  });
  const dirty = Object.keys(values).length > 0;
  const { requestClose, warn } = useCloseGuard(dirty, onClose);
  useEscape(requestClose);

  const updateAction = resolveUpstreamUpdateAction(updateState, hasDesktopUpdateSupport());

  const codexStatus = ctx.codex.status;
  const copilotStatus = ctx.copilot.status;
  const claudeCodeStatus = ctx.claudeCode.status;

  const shownError = error ?? loadError;
  const message = shownError ? { text: shownError, color: WARN }
    : warn ? { text: warn, color: theme.gold }
      : msg ? { text: msg, color: ON } : null;

  return (
    <div className="cc-settings-overlay" style={overlay} onMouseDown={requestClose}>
      <div className="cc-settings-panel" style={panel} onMouseDown={(e) => e.stopPropagation()}>
        <header className="cc-settings-head" style={head}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ color: theme.accent, display: 'inline-flex' }}><Icon name="sliders" size={15} /></span>
            <b style={{ fontSize: 14 }}>{t('设置 · API 密钥')}</b>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <SettingsVersionControl
              versionLabel={t('当前版本号：{version}', { version: formatDisplayVersion(CURRENT_APP_VERSION) })}
              actionLabel={updateAction.label}
              disabled={updateAction.disabled}
              onAction={() => { runUpstreamUpdateCommand(updateAction.command); }}
            />
            <button type="button" onClick={requestClose} title={t('关闭')} style={iconBtn}><Icon name="x" size={15} /></button>
          </div>
        </header>
        <div className="cc-settings-body" style={bodyRow}>
          <CapabilityTree status={status} codexStatus={codexStatus} copilotStatus={copilotStatus}
            claudeCodeStatus={claudeCodeStatus}
            activeGroup={group.key} onSelect={selectGroup} />
          <VendorList group={group} activeVendor={page.key} onSelectVendor={selectVendor} ctx={ctx} />
          <div className="cc-settings-content"><VendorPane page={page} hint={group.hint} ctx={ctx} /></div>
        </div>
        <FooterBar reveal={reveal} onReveal={setReveal} message={message}
          dirty={dirty} saving={saving} onClose={requestClose} onSave={() => { void save(); }} />
      </div>
    </div>
  );
}

// ── Left column (categories can be folded → capabilities can be selected) ──────────────────────────────────────

function CapabilityTree({
  status, codexStatus, copilotStatus, claudeCodeStatus, activeGroup, onSelect,
}: {
  status: KeyStatusResponse | null; codexStatus: CodexAgentStatus | null;
  copilotStatus: CopilotAgentStatus | null;
  claudeCodeStatus: ClaudeCodeAgentStatus | null;
  activeGroup: string; onSelect: (key: string) => void;
}) {
  const t = useT();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <nav className="cc-settings-category" style={sidebar}>
      <div className="cc-settings-tree" style={treeScroll}>
        {SETTINGS_CATEGORIES.map((cat) => (
          <TreeCategory key={cat.key} category={cat} status={status} codexStatus={codexStatus}
            copilotStatus={copilotStatus} claudeCodeStatus={claudeCodeStatus}
            open={!collapsed.has(cat.key)} activeGroup={activeGroup}
            onToggle={() => toggle(cat.key)} onSelect={onSelect} />
        ))}
      </div>
      <p className="cc-settings-sidebar-note" style={sidebarNote}>
        {t('常规服务密钥保存在应用服务器 .env.local（已 gitignore）；VieNeu 客户 key 只留在此浏览器，生成语音时才发送。')}
      </p>
    </nav>
  );
}

interface TreeCategoryProps {
  category: SettingsCategory; status: KeyStatusResponse | null; codexStatus: CodexAgentStatus | null;
  copilotStatus: CopilotAgentStatus | null;
  claudeCodeStatus: ClaudeCodeAgentStatus | null;
  open: boolean; activeGroup: string; onToggle: () => void; onSelect: (key: string) => void;
}

function TreeCategory({
  category, status, codexStatus, copilotStatus, claudeCodeStatus, open, activeGroup, onToggle, onSelect,
}: TreeCategoryProps) {
  const t = useT();
  const { done, total } = categoryGroupStats(status, category, codexStatus, copilotStatus, claudeCodeStatus);
  return (
    <div>
      <button type="button" onClick={onToggle} title={open ? t('收起') : t('展开')} style={catRow}>
        <span style={{ ...chevronBox, transform: open ? 'none' : 'rotate(-90deg)' }}>
          <Icon name="chevronDown" size={12} />
        </span>
        <Icon name={category.icon} size={13} />
        <span style={navLabel}>{t(category.title)}</span>
        <span style={{ fontSize: 10, fontWeight: 400, color: done === total && total > 0 ? ON : theme.textDim }}>
          {done}/{total}
        </span>
      </button>
      {open && category.groups.map((g) => (
        <GroupRow key={g.key} title={g.title}
          on={groupConfigured(status, g, codexStatus, copilotStatus, claudeCodeStatus)}
          active={g.key === activeGroup} onSelect={() => onSelect(g.key)} />
      ))}
    </div>
  );
}

function GroupRow({ title, on, active, onSelect }: {
  title: string; on: boolean; active: boolean; onSelect: () => void;
}) {
  const t = useT();
  const [hovered, hoverProps] = useHover();
  return (
    <button type="button" onClick={onSelect} {...hoverProps}
      style={{ ...navRowStyle(active, hovered), paddingLeft: 19 }}>
      <span style={dot(on)} />
      <span style={navLabel}>{t(title)}</span>
    </button>
  );
}

// ── Middle column (route select + provider list) ────────────────────────────────────────

function VendorList({ group, activeVendor, onSelectVendor, ctx }: {
  group: SettingsGroup; activeVendor: string; onSelectVendor: (key: string) => void; ctx: FieldCtx;
}) {
  return (
    <div className="cc-settings-vendors" style={vendorCol}>
      {group.route && <div className="cc-settings-route" style={routeBox}><FieldRow field={group.route} ctx={ctx} /></div>}
      {group.vendors.map((p) => (
        <VendorRow key={p.key} page={p}
          on={vendorConfigured(ctx.status, p, ctx.codex.status, ctx.copilot.status, ctx.claudeCode.status)}
          active={p.key === activeVendor} onSelect={() => onSelectVendor(p.key)} />
      ))}
    </div>
  );
}

function VendorRow({ page, on, active, onSelect }: {
  page: SettingsVendorPage; on: boolean; active: boolean; onSelect: () => void;
}) {
  const t = useT();
  const [hovered, hoverProps] = useHover();
  return (
    <button type="button" onClick={onSelect} {...hoverProps} data-configured={on ? 'true' : 'false'} style={navRowStyle(active, hovered)}>
      {page.icon ? <Icon name={page.icon} size={15} /> : <VendorIcon vendor={page.vendor} size={15} />}
      <span style={navLabel}>{t(page.title)}</span>
      <span style={dot(on)} />
    </button>
  );
}

interface FooterBarProps {
  reveal: boolean; onReveal: (v: boolean) => void; message: { text: string; color: string } | null;
  dirty: boolean; saving: boolean; onClose: () => void; onSave: () => void;
}

function FooterBar({ reveal, onReveal, message, dirty, saving, onClose, onSave }: FooterBarProps) {
  const t = useT();
  const disabled = saving || !dirty;
  return (
    <footer className="cc-settings-footer" style={foot}>
      <label style={revealLabel}>
        <input type="checkbox" checked={reveal} onChange={(e) => onReveal(e.target.checked)} />
        {t('显示明文')}
      </label>
      <a className="cc-settings-foot-link" href="/fonts/LICENSES.md" target="_blank" rel="noopener noreferrer" style={licenseLink}>
        {t('第三方字体许可')}
      </a>
      <div className="cc-settings-foot-message" style={{ ...footMsg, color: message?.color ?? ON }}>{message?.text ?? ''}</div>
      <button type="button" onClick={onClose} style={btnGhost}>{t('关闭')}</button>
      <button type="button" onClick={onSave} disabled={disabled}
        style={{ ...btnPrimary, opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer' }}>
        {saving ? t('保存中…') : t('保存')}
      </button>
    </footer>
  );
}
