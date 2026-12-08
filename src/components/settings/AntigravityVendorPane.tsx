import type { ReactNode } from 'react';
import { antigravityProviderForModel } from '../../../shared/model-capabilities';
import { useT } from '../../i18n/locale';
import { theme } from '../../theme';
import { AntigravityAccountCard } from './AntigravityAccountCard';
import { ModelCapabilityEditor } from './ModelCapabilityEditor';
import { SettingsNoteAction } from './SettingsNoteAction.tsx';
import { modelValue, vendorConfigured, type SettingsVendorPage } from './settingsSchema';
import { fieldCardBox, ON, pageNote, pane } from './settingsVendorPane.styles';
import type { FieldCtx } from './settingsVendorPane';
import { VendorIcon } from './vendorIcons';

/** Antigravity ACP backend page: local CLI/account status, model selection, and
 * capability overrides. Split out of settingsVendorPane.tsx to stay under the
 * 500-line file gate. */
export function AntigravityVendorPane({ page, hint, ctx, children, rawOverrides, onOverridesChange }: {
  page: SettingsVendorPage; hint: string; ctx: FieldCtx; children: ReactNode;
  rawOverrides: string; onOverridesChange: (value: string) => void;
}) {
  const t = useT();
  const status = ctx.antigravity.status;
  const statusLabel = ctx.antigravity.loading && !status ? 'Checking...'
    : !status ? 'Status unknown'
      : !status.installed ? 'CLI not found'
        : status.account?.loggedIn ? 'Signed in'
          : status.error || ctx.antigravity.error ? 'Connection error' : 'Not signed in';
  const on = vendorConfigured(
    ctx.status, page, ctx.codex.status, ctx.copilot.status, ctx.claudeCode.status, status,
  );
  const capabilityModelId = (ctx.values.ANTIGRAVITY_MODEL ?? modelValue(ctx.status, 'ANTIGRAVITY_MODEL'))
    || ctx.antigravity.models.find((model) => model.isDefault)?.id
    || '';
  const capabilityProvider = capabilityModelId
    ? antigravityProviderForModel(capabilityModelId)
    : 'gemini';
  return (
    <div style={pane}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <VendorIcon vendor={page.vendor} size={18} />
          <b style={{ fontSize: 13 }}>{page.title}</b>
          <span style={{ fontSize: 11, color: on ? ON : theme.textDim }}>{statusLabel}</span>
        </div>
        <div style={{ fontSize: 11.5, color: theme.textDim, marginTop: 3, paddingLeft: 26 }}>{t(hint)}</div>
      </div>
      <AntigravityAccountCard controller={ctx.antigravity} />
      <section style={fieldCardBox}>
        {page.note && <div style={pageNote}>{page.note}</div>}
        {page.noteAction && <SettingsNoteAction config={page.noteAction} onOpenPage={ctx.openPage} />}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: page.note ? 9 : 0 }}>
          {children}
        </div>
        {capabilityModelId && (
          <ModelCapabilityEditor
            backend="antigravity"
            provider={capabilityProvider}
            modelId={capabilityModelId}
            rawOverrides={rawOverrides}
            onChange={onOverridesChange}
          />
        )}
      </section>
    </div>
  );
}
