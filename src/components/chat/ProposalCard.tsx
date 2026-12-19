import { replaySelection } from '../../agent/proposal-selection';
import { activeEditorState } from '../../editor/projectTypes';
import type { TimelineState } from '../../editor/types';
import { useEffect, useMemo, useState } from 'react';
import type { Proposal } from '../../agent/proposal';
import { useT } from '../../i18n/locale';
import { Icon } from '../icons';

export function ProposalCard({ proposal, onApply, onReject, onPreview, stale, onForceApply, onRePropose }: {
  proposal: Proposal;
  onApply: (selected: Set<number>) => void;
  onReject: () => void;
  onPreview: (state: TimelineState | null) => void;
  /** Proposal expiration (staleness): Real time footer change, still apply/re-propose/cancel three choices */
  stale?: boolean;
  onForceApply?: (selected: Set<number>) => void;
  onRePropose?: () => void;
}) {
  const t = useT();
  const ops = proposal.options[0].operations;
  const [selected, setSelected] = useState<Set<number>>(() => new Set(ops.map((_, i) => i)));
  const [preview, setPreview] = useState(false);
  const [source, setSource] = useState({ ops, base: proposal.baseDoc });

  const toggle = (i: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  const selectAll = () => setSelected(new Set(ops.map((_, i) => i)));
  const selectNone = () => setSelected(new Set());
  const allOn = selected.size === ops.length;
  const noneOn = selected.size === 0;
  const base = proposal.baseDoc;
  const result = useMemo(() => {
    if (noneOn || stale) return null;
    try {
      return activeEditorState(replaySelection(base, ops.filter((_, i) => selected.has(i))));
    } catch {
      return null;
    }
  }, [base, ops, selected, stale, noneOn]);
  const invalid = !stale && !noneOn && !result;
  if (source.ops !== ops || source.base !== base) {
    setSource({ ops, base });
    setSelected(new Set(ops.map((_, i) => i)));
    setPreview(false);
  } else if (preview && !result) {
    setPreview(false);
  }
  useEffect(() => {
    if (!preview || !result) return;
    onPreview(result);
    return () => onPreview(null);
  }, [onPreview, preview, result]);
  const apply = () => { setPreview(false); onApply(selected); };
  const reject = () => { setPreview(false); onReject(); };

  return (
    <div className="cc-proposal">
      <header className="cc-proposal-head">
        <div className="cc-proposal-head-left">
          <span className="cc-proposal-icon" aria-hidden>
            <Icon name="sparkles" size={14} />
          </span>
          <div className="cc-proposal-titles">
            <div className="cc-proposal-title-row">
              <h3 className="cc-proposal-title">{proposal.title || t('编辑提案')}</h3>
              <span className="cc-proposal-badge">{t('待确认')}</span>
            </div>
            {proposal.summary ? (
              <p className="cc-proposal-summary">{proposal.summary}</p>
            ) : null}
          </div>
        </div>
        {proposal.totalImpact ? (
          <span className="cc-proposal-impact" title={t('影响范围')}>{proposal.totalImpact}</span>
        ) : null}
      </header>

      <div className="cc-proposal-ops-bar">
        <span className="cc-proposal-ops-label">
          {t('将执行')} <strong>{selected.size}</strong> {t('/ {total} 项', { total: ops.length })}
        </span>
        <div className="cc-proposal-ops-actions">
          <button type="button" className="cc-proposal-link" onClick={selectAll} disabled={allOn}>{t('全选')}</button>
          <button type="button" className="cc-proposal-link" onClick={selectNone} disabled={noneOn}>{t('清空')}</button>
        </div>
      </div>

      <ul className="cc-proposal-list">
        {ops.map((op, i) => {
          const on = selected.has(i);
          return (
            <li key={i} className={`cc-proposal-op${on ? '' : ' off'}`}>
              <label className="cc-proposal-op-label">
                <input
                  type="checkbox"
                  className="cc-proposal-check"
                  checked={on}
                  onChange={() => toggle(i)}
                />
                <span className="cc-proposal-check-ui" aria-hidden />
                <span className="cc-proposal-op-body">
                  <span className="cc-proposal-op-main">
                    <span className="cc-proposal-op-action">
                      {op.action}{(op.callCount ?? 1) > 1 ? ` ×${op.callCount}` : ''}
                    </span>
                    <span className="cc-proposal-op-target" title={op.target}>{op.target}</span>
                  </span>
                  <span className="cc-proposal-op-meta">
                    <span className="cc-proposal-tool">{op.tool}</span>
                    {op.impact ? <span className="cc-proposal-op-impact">{op.impact}</span> : null}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      {invalid && <div className="cc-proposal-warning" role="alert">
        {t('所选操作无法应用（可能取消勾选了前置步骤），提案未改动工程。')}
      </div>}
      {stale && (
        <div className="cc-proposal-warning" role="alert">
          {t('工程已在提案生成后发生变化：直接应用可能落错位置。')}
        </div>
      )}
      <footer className="cc-proposal-foot">
        <button
          type="button"
          className={`cc-proposal-preview${preview ? ' on' : ''}`}
          disabled={!result}
          onClick={() => setPreview(on => !on)}
          title={t('在预览窗查看提案结果（不改正式时间线）')}
        >
          <span className="cc-proposal-preview-dot" />
          {preview ? t('预览中') : t('预览结果')}
        </button>
        <div className="cc-proposal-foot-right">
          <button type="button" className="cc-proposal-reject" onClick={reject}>{stale ? t('取消') : t('拒绝')}</button>
          {stale ? (
            <>
              {onRePropose && (
                <button type="button" className="cc-proposal-reject" onClick={() => { setPreview(false); onRePropose(); }}>{t('重新提案')}</button>
              )}
              <button type="button" className="cc-proposal-apply" disabled={noneOn}
                onClick={() => { setPreview(false); onForceApply?.(selected); }}>
                {t('仍然应用')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="cc-proposal-apply"
              disabled={noneOn || invalid}
              onClick={apply}
            >
              {t('应用')}{noneOn ? '' : ` ${selected.size}`}
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
