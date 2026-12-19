import { SpeechAudition } from './SpeechAudition';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeDecisionSettings } from '../agent/capabilities';
import { jevEnabled } from '../decision/client';
import { reviewSpeech, type ApplyCleanup, type CleanupReview } from '../decision/cleanup';
import type { TimelineItem } from '../editor/types';
import { useT } from '../i18n/locale';

const enabled = () => jevEnabled('cleanup');

interface Props { project: import('../editor/types').ProjectDoc; pause: () => void; item: TimelineItem; fps: number; apply: ApplyCleanup }

export function SpeechReview(props: Props) {
  const active = useSyncExternalStore(subscribeDecisionSettings, enabled, () => false);
  return active ? <ActiveReview {...props} /> : null;
}

function ActiveReview({ project, pause, item, fps, apply }: Props) {
  const t = useT();
  const [source, setSource] = useState({ item, fps });
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<CleanupReview | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [playing, setAudition] = useState<{
    project: Props['project']; selected: number[]; index: number; edited: boolean;
  } | null>(null);
  const audition = playing?.project === project && playing.selected === selected ? playing : null;
  const listen = (index: number, edited: boolean) => {
    pause();
    setAudition(audition?.index === index && audition.edited === edited ? null : { index, edited, project, selected });
  };
  const [error, setError] = useState('');

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, [item, fps]);

  if (item !== source.item || fps !== source.fps) {
    setSource({ item, fps });
    setReview(null);
    setSelected([]);
    setBusy(false);
    setError('');
  }

  const close = () => {
    pending.current?.abort();
    pending.current = null;
    setReview(null);
    setSelected([]);
    setError('');
    setBusy(false);
  };
  const run = async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const result = await reviewSpeech(item, fps, controller.signal);
      if (!controller.signal.aborted) setReview(result);
    } catch (e) {
      if (controller.signal.aborted) return;
      const code = e instanceof Error ? e.message : '';
      setError(code === 'too_large' || code === 'invalid_candidates'
        ? t('文字稿过长，请拆分后重试。')
        : code === 'authentication' ? t('请检查决策服务凭据。')
        : t('精剪检查未完成，没有修改时间线。'));
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  };
  const confirm = () => {
    if (!review || !enabled() || review.item !== item || review.fps !== fps) return;
    if (apply(review, selected, t('口播精剪'))) close();
    else setError(t('无法安全剪掉所选内容，请检查片段、锁定和关联状态。'));
  };
  const reviewing = review && review.item === item && review.fps === fps;
  return (
    <div className="cc-speech-review">
      <div className="cc-speech-review-bar">
        {!busy && !reviewing && !error
          ? <button type="button" className="cc-tx-btn sm" onClick={() => void run()}>{t('口播精剪')}</button>
          : <button type="button" className="cc-tx-btn sm" onClick={close}>{t('取消')}</button>}
        <span className="cc-tx-muted" role="status">
          {busy ? t('正在检查重复和重说…') : reviewing
            ? review.suggestions.length ? t('只剪已勾选的片段，可一步撤销。') : t('未发现需要精剪的内容。')
            : !error && t('将当前片段文字稿发送给所选决策服务')}
        </span>
      </div>
      {error && <div role="alert" className="cc-tx-muted">{error}</div>}
      {reviewing && review.suggestions.length > 0 && <>
        <div className="cc-speech-review-list">
          {review.suggestions.map((p, i) => (
            <div key={i}><label>
              <input type="checkbox" checked={selected.includes(i)}
                onChange={() => setSelected(prev => prev.includes(i) ? prev.filter(n => n !== i) : [...prev, i])} />
              <span className="cc-tx-muted">{(item.startFrame / fps + p.start / 1000).toFixed(1)}s</span>
              <span>{p.text}</span>
            </label>
              <button className="cc-tx-btn sm" type="button" onClick={() => listen(i, false)}>
                {audition?.index === i && !audition.edited ? t('停止') : t('原句')}
              </button>
              <button className="cc-tx-btn sm" type="button" disabled={!selected.includes(i)} onClick={() => listen(i, true)}>
                {audition?.index === i && audition.edited ? t('停止') : t('剪后试听')}
              </button>
            </div>
          ))}
        </div>
        {audition && <SpeechAudition key={audition.index + String(audition.edited)} project={project}
          review={review} selected={selected} index={audition.index} edited={audition.edited} />}
        <button type="button" className="cc-tx-btn primary"  disabled={!selected.length} onClick={confirm}>
          {t('确认剪掉 {count} 段', { count: selected.length })}
        </button>
      </>}
    </div>
  );
}
