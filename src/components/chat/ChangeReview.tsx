import { lazy, Suspense, useMemo, useState } from 'react';
import { changeRanges } from '../../agent/change-review';
import type { ProjectDoc } from '../../editor/types';
import { useT } from '../../i18n/locale';
const ReviewPlayer = lazy(() => import('./ReviewPlayer'));

export function ChangeReview({ before, after, pause }: {
  before: ProjectDoc; after: ProjectDoc; pause: () => void;
}) {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [side, setSide] = useState<'before' | 'after' | null>(null);
  const ranges = useMemo(() => changeRanges(before, after), [before, after]);
  const range = ranges[index];
  if (!range) return null;
  return <div style={{ marginTop: 8 }}>
    <select aria-label={t('修改位置')} style={{ maxWidth: '100%' }} value={index}
      onChange={event => { setSide(null); setIndex(Number(event.target.value)); }}>
      {ranges.map((r, i) => <option key={i} value={i}>
        {i+1}/{ranges.length} · {r.name} · {r.before?.toFixed(2) ?? '—'} → {r.after?.toFixed(2) ?? '—'} s
      </option>)}
    </select>
    {(['before','after'] as const).map(which => <button type="button" key={which}
      className="cc-tx-btn sm" disabled={range[which] === undefined}
      onClick={() => { pause(); setSide(which === side ? null : which); }}>
      {side === which ? t('停止') : which === 'before' ? t('修改前') : t('修改后')}
    </button>)}
    {side && range[side] !== undefined && <Suspense fallback={null}>
      <ReviewPlayer key={index + side} project={side === 'before' ? before : after}
        timelineId={range.timelineId} at={range[side]} length={range.length} />
    </Suspense>}
  </div>;
}
