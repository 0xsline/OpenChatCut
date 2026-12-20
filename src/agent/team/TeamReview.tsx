import { Icon } from '../../components/icons';
import { WorkflowDialog } from '../../components/WorkflowDialog';
import { useT } from '../../i18n/locale';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { duties, runTeam, type Ask, type Role, type Review, type TeamTimeline } from './review';
import { connectTeamPanel, type TeamPlan } from './automatic';
import './team-review.css';

const formatValue = (value: string | number) => typeof value === 'number' ? Number(value.toFixed(4)) : value;
const roles = Object.keys(duties) as Role[];
interface Props {
  busy: boolean;
  projectId: string;
  capture(selected: boolean): TeamTimeline;
  model(): Ask | null;
}
type Issue = 'model' | 'stale' | 'invalid';
type States = Partial<Record<Role, Review>>;

export function TeamReview({ busy, projectId, capture, model }: Props) {
  const t = useT();
  const labels = {
    title: t('多 Agent 协作方案'),
    button: t('协作方案'),
    close: t('关闭'),
    notice: t('按需分析原片画面或原声片段。每个分工单独调用当前模型，最多两路并行。只应用勾选的修改。'),
    brief: t('剪辑要求'),
    selected: t('仅选中的片段'),
    clips: t('分析范围（片段）'),
    copy: t('文案校对'),
    layout: t('画面参数'),
    vision: t('原片画面'),
    listen: t('原始声音'),
    sound: t('混音'),
    pace: t('节奏与裁剪'),
    running: t('分析中'),
    cancelled: t('已取消'),
    failed: t('未得到有效方案，请检查模型连接或重试'),
    timeout: t('分析超时'),
    done: t('已完成'),
    cancel: t('停止这项'),
    retry: t('重试这项'),
    all: t('全选'),
    clear: t('清空选择'),
    apply: t('应用勾选项'),
    applied: t('已应用所选修改，可一次撤销。'),
    stale: t('工程已变化，请在聊天中重新提出要求。'),
    invalid: t('方案未通过检查，无法应用。'),
    model: t('请先选择 Codex 或 API 模型。'),
    durationSec: t('从尾部缩短至（秒），后续片段不移动'),
    gainDb: t('音量 (dB)'),
    opacity: t('不透明度'),
    scale: t('缩放倍率'),
    fontSize: t('字号'),
    text: t('文字'),
  };
  const autoOpen = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const batch = useRef<AbortController | null>(null);
  const [brief, setBrief] = useState('');
  const [snapshot, setSnapshot] = useState<TeamTimeline | null>(null);
  const [selected, setSelected] = useState(false);
  const [results, setResults] = useState<States>({});
  const [running, setRunning] = useState(false);
  const [checked, setChecked] = useState(new Set<string>());
  const [issue, setIssue] = useState<Issue>();
  const [applied, setApplied] = useState(false);

  const all = Object.values(results);
  const keys = all.flatMap(r => r.edits.map(e => e.id + ':' + e.field));

  function stop() {
    batch.current?.abort();
    batch.current = null;
  }
  useEffect(() => () => stop(), []);

  const callbacks = useRef({ model, capture });
  useLayoutEffect(() => { callbacks.current = { model, capture }; }, [model, capture]);
  useEffect(() => {
    const panel = {
      capture: (selected: boolean) => callbacks.current.capture(selected),
      model: () => callbacks.current.model(),
      present(plan: TeamPlan) {
        stop();
        setRunning(false);
        setIssue(undefined);
        setChecked(new Set());
        setApplied(false);
        setBrief(plan.brief);
        setSelected(plan.selected);
        setSnapshot(plan.snapshot);
        setResults(Object.fromEntries(plan.reviews.map(review => [review.role, review])));
        autoOpen.current = true;
      },
    };
    return connectTeamPanel(projectId, panel);
  }, [projectId]);

  async function retryRole(role: Role) {
    if (busy || !snapshot || batch.current) return;
    if (!snapshot.current()) return setIssue('stale');
    const ask = model();
    if (!ask) return setIssue('model');
    setIssue(undefined);
    const controller = new AbortController();
    batch.current = controller;
    setRunning(true);
    try {
      await runTeam({
        readMedia: snapshot.readMedia,
        clips: snapshot.clips, roles: [role], brief, signal: controller.signal, ask,
        onChange(review) {
          if (batch.current !== controller) return;
          setResults(old => ({ ...old, [review.role]: review }));
        },
      });
      if (batch.current === controller && !snapshot.current()) setIssue('stale');
    } catch {
      if (batch.current === controller) setIssue('invalid');
    } finally {
      if (batch.current === controller) {
        batch.current = null;
        setRunning(false);
      }
    }
  }

  function apply() {
    if (!snapshot || !checked.size || busy || running || applied) return;
    try {
      if (!snapshot.apply(all, checked)) return setIssue('stale');
      setApplied(true);
    } catch {
      setIssue('invalid');
    }
  }
  useEffect(() => {
    if (!busy && snapshot && autoOpen.current && dialog.current) {
      autoOpen.current = false;
      dialog.current.showModal();
    }
  }, [busy, snapshot]);

  if (!snapshot) return null;
  return <>
    <button className="cc-team-open cc-tip cc-tip-r" type="button" disabled={busy} aria-label={labels.button} data-tip={labels.title}
      onClick={() => dialog.current?.showModal()}>
      <Icon name="users" size={14} />
    </button>
    <WorkflowDialog ref={dialog} className="cc-team-review" title={labels.title}
      hint={labels.notice} closeLabel={labels.close} dismiss={() => dialog.current?.close()}
      onClose={() => { batch.current?.abort(); if (applied || issue === 'stale') setSnapshot(null); }}>
      <section>
        <p aria-label={labels.brief}>{brief}</p>
        <div className="cc-team-controls">
          <span>{selected ? labels.selected : labels.clips} · {snapshot.clips.length}</span>
        </div>
        {roles.map(role => {
          const result = results[role];
          if (!result) return null;
          return <div key={role} className="cc-team-result">
            <div className="cc-team-controls" role="status">
              <strong>{labels[role]}</strong><span>{labels[result.state]}</span>
              {!running && !applied && result.state !== 'done' && <button type="button" disabled={busy || issue === 'stale'} onClick={() => void retryRole(role)}>{labels.retry}</button>}
            </div>
            {result.summary && <p>{result.summary}</p>}
            {result.edits.map(edit => {
              const id = edit.id + ':' + edit.field;
              const clip = snapshot.clips.find(c => c.id === edit.id);
              return <label className="cc-team-change" key={id}>
                <input type="checkbox" checked={checked.has(id)} disabled={running || applied || issue === 'stale'}
                  onChange={() => { const next = new Set(checked); if (next.has(id)) next.delete(id); else next.add(id); setChecked(next); }} />
                <span>{snapshot.label?.(edit.id) || edit.id} · {clip?.start.toFixed(2)}s · {labels[edit.field]}<br />
                  <del>{formatValue(edit.before)}</del> → <b>{formatValue(edit.value)}</b></span>
              </label>;
            })}
          </div>;
        })}
      </section>
      <footer>
        {issue && <p role="alert">{labels[issue]}</p>}
        {applied && <p role="status">{labels.applied}</p>}
        {running ? <button type="button" onClick={() => batch.current?.abort()}>{labels.cancel}</button> : <>
          {!!keys.length && !applied && <>
            <button type="button" onClick={() => setChecked(new Set(checked.size === keys.length ? [] : keys))}>{checked.size === keys.length ? labels.clear : labels.all}</button>
            <button type="button" className="cc-team-primary primary" disabled={busy || !checked.size || issue === 'stale' || issue === 'invalid'}
              onClick={apply}>{labels.apply} · {checked.size}/{keys.length}</button>
          </>}
        </>}
      </footer>
    </WorkflowDialog>
  </>;
}
