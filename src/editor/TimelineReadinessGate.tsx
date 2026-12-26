import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { AbsoluteFill, cancelRender, continueRender, delayRender, getRemotionEnvironment } from 'remotion';
import { loadTimelineFonts } from '../fonts/projectFonts';
import { previewFontReadiness } from '../fonts/previewFontReadiness';
import { t } from '../i18n/locale';
import { prepareTemplate } from '../template-host';
import type { TimelineState } from './types';

interface TimelineReadinessGateProps {
  state: TimelineState;
  dependencies?: readonly TimelineState[];
  children: () => ReactNode;
}

function prepareTimelineTemplates(state: TimelineState): Promise<void> {
  const templates = state.items.filter((item) => item.kind === 'motion-graphic' && item.code);
  return Promise.all(templates.map(async (item) => {
    try {
      await prepareTemplate(item.code as string);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${item.name} — compile error:\n${message}`);
    }
  })).then(() => undefined);
}

export function TimelineReadinessGate({ state, dependencies = [], children }: TimelineReadinessGateProps) {
  const [readinessStates] = useState(() => [state, ...dependencies]);
  const [handle] = useState(() => delayRender('Preparing project fonts and templates'));
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fontWarning, setFontWarning] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let continued = false;
    const release = () => {
      if (continued) return;
      continued = true;
      continueRender(handle);
    };
    const fail = (reason: unknown) => {
      if (continued) return;
      continued = true;
      const readinessError = reason instanceof Error ? reason : new Error(String(reason));
      if (active) setError(readinessError.message);
      try {
        cancelRender(readinessError);
      } catch {
        // The Player keeps the explicit error UI above; headless rendering is already cancelled.
      }
    };
    Promise.resolve()
      .then(() => {
        const fonts = Promise.all(readinessStates.map(loadTimelineFonts));
        const fontReadiness = getRemotionEnvironment().isRendering ? fonts : previewFontReadiness(fonts).then((warning) => {
          if (active) setFontWarning(warning);
          if (warning) void fonts.then(() => { if (active) setFontWarning(null); }, () => undefined);
        });
        return Promise.all([fontReadiness, ...readinessStates.map(prepareTimelineTemplates)]);
      })
      .then(
      () => { if (active) setReady(true); release(); },
      (reason: unknown) => fail(reason),
    );
    return () => { active = false; release(); };
  }, [handle, readinessStates]);

  if (error) return <AbsoluteFill style={{ color: '#f88', fontFamily: 'monospace', fontSize: 20, padding: 40, whiteSpace: 'pre-wrap' }}>{error}</AbsoluteFill>;
  return ready ? <>
    {children()}
    {fontWarning && <div role="status" title={fontWarning} style={{
      position: 'absolute', top: 12, left: 12, right: 12, zIndex: 100_000,
      padding: '10px 14px', color: '#92400e', background: '#fffbeb',
      fontFamily: 'system-ui, sans-serif', fontSize: 20, lineHeight: 1.4,
      pointerEvents: 'none',
    }}>{t('预览字体加载失败，正在使用系统回退字体。导出前请检查字体。')}</div>}
  </> : null;
}
