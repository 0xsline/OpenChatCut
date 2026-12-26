import { t } from '../../i18n/locale';

/** Keep the actual render failure readable instead of Remotion's tiny warning icon. */
export function PreviewRenderError({ error }: { error: Error }) {
  return <div role="alert" style={{
    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24,
    boxSizing: 'border-box', color: '#fca5a5', background: '#171717',
    font: '14px/1.5 system-ui, sans-serif', overflow: 'auto',
  }}>
    <strong>{t('预览渲染失败')}</strong>
    <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{error.message}</span>
  </div>;
}
