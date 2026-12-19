import { Icon } from '../../components/icons';
import { useLayoutEffect, useRef, useState } from 'react';
import type { EditorCommands } from '../../editor/store';
import type { TimelineItem, TimelineState } from '../../editor/types';
import { sourceSpanForSpeed } from '../../editor/sourceLimit';
import { getLocale, useT } from '../../i18n/locale';
import { importMedia } from '../../media/upload';
import { ScreenPanel } from './ScreenPanel';
import { assertCurrent, type ScreenSession } from './render';
import { screenActions } from './apply';

interface Props { item: TimelineItem; state: TimelineState; commands: EditorCommands; onClose: () => void }

export function ScreenDialog({ item, state, commands, onClose }: Props) {
  const live = useRef(state);
  useLayoutEffect(() => { live.current = state; }, [state]);
  const t = useT();
  const zh = getLocale() === 'zh';
  const [session] = useState<ScreenSession>(() => {
    const start = (item.srcInFrame ?? 0) / state.fps;
    const job: ScreenSession = {
      start, end: start + sourceSpanForSpeed(item) / state.fps, zh, keepAudio: true,
      current: () => live.current === state && state.items.includes(item) && !state.tracks?.[item.track]?.locked,
      open: async () => {
        if (!item.src || !item.src.startsWith('/media/uploads/')) throw new Error(t('视频尚未导入'));
        if (item.denoisedSrc || item.multicamGroupId) throw new Error(t('请先解除降噪或多机位关联，再替换屏幕。'));
        return { source: new URL(item.src, location.href).href };
      },
      commit: async (file, signal) => {
        const asset = await importMedia(file, state.fps);
        assertCurrent(job, signal);
        const actions = screenActions(state, item, asset);
        if (!actions.length) throw new Error(t('替换视频时长不符或片段已锁定'));
        commands.batch(actions, 'Replace tracked screen');
      },
    };
    return job;
  });
  return <section className="cc-tracking-dialog" style={{ width: 'min(760px, calc(100vw - 48px))' }}>
    <header className="cc-tracking-header">
      <div><h2 id="cc-tracking-title">{t('四角平面跟踪与屏幕替换')}</h2>
        <p>{item.name}</p></div>
      <button type="button" autoFocus onClick={onClose} aria-label={t('关闭')}><Icon name="x" size={17} /></button>
    </header>
    <ScreenPanel session={session} onClose={onClose} />
  </section>;
}
