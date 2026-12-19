import { useRef, useState } from 'react';
import type { EditorCommands } from '../../editor/store';
import type { TimelineItem, TimelineState } from '../../editor/types';
import { sourceSpanForSpeed } from '../../editor/sourceLimit';
import { getLocale } from '../../i18n/locale';
import { importMedia } from '../../media/upload';
import { ScreenPanel } from './ScreenPanel';
import { assertCurrent, type ScreenSession } from './render';
import { screenActions } from './apply';

interface Props { item: TimelineItem; state: TimelineState; commands: EditorCommands; onClose: () => void }

export function ScreenDialog({ item, state, commands, onClose }: Props) {
  const live = useRef(state);
  live.current = state;
  const zh = getLocale() === 'zh';
  const [session] = useState<ScreenSession>(() => {
    const start = (item.srcInFrame ?? 0) / state.fps;
    const job: ScreenSession = {
      start, end: start + sourceSpanForSpeed(item) / state.fps, zh, keepAudio: true,
      current: () => live.current === state && state.items.includes(item) && !state.tracks?.[item.track]?.locked,
      open: async () => {
        if (!item.src || !item.src.startsWith('/media/uploads/')) throw new Error(zh ? '视频尚未导入' : 'Video is not ready');
        if (item.denoisedSrc || item.multicamGroupId) throw new Error(zh
          ? '请先解除降噪或多机位关联，再替换屏幕。' : 'Remove denoising or multicam links before replacing the screen.');
        return { source: new URL(item.src, location.href).href };
      },
      commit: async (file, signal) => {
        const asset = await importMedia(file, state.fps);
        assertCurrent(job, signal);
        const actions = screenActions(state, item, asset);
        if (!actions.length) throw new Error(zh ? '替换视频时长不符或片段已锁定' : 'Duration mismatch or locked clip');
        commands.batch(actions, 'Replace tracked screen');
      },
    };
    return job;
  });
  return <section className="cc-tracking-dialog" style={{ width: 'min(760px, calc(100vw - 48px))' }}>
    <header className="cc-tracking-header">
      <div><h2 id="cc-tracking-title">{zh ? '四角平面跟踪与屏幕替换' : 'Planar tracking and screen replacement'}</h2>
        <p>{item.name}</p></div>
    </header>
    <ScreenPanel session={session} onClose={onClose} />
  </section>;
}
