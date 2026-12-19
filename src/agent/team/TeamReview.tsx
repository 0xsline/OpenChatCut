import { Icon } from '../../components/icons';
import { WorkflowDialog } from '../../components/WorkflowDialog';
import { useT } from '../../i18n/locale';
import { useEffect, useRef, useState } from 'react';
import { duties, roleClips, runTeam, teamLimit, type Ask, type Role, type Review, type TeamTimeline } from './review';
import './team-review.css';

const formatValue = (value: string | number) => typeof value === 'number' ? Number(value.toFixed(4)) : value;
const roles = Object.keys(duties) as Role[];
interface Props {
  busy: boolean;
  draft: string;
  capture(selected: boolean): TeamTimeline;
  model(): Ask | null;
}
type Issue = 'model' | 'empty' | 'size' | 'stale' | 'invalid';
type States = Partial<Record<Role, Review>>;

export function TeamReview({ busy, draft, capture, model }: Props) {
  const t = useT();
  const labels = {
    title: t('多 Agent 协作方案'),
    button: t('协作方案'),
    close: t('关闭'),
    notice: t('助手只读取时间、文字和参数，不读取原始音视频。每个分工单独调用当前模型，最多同时运行两个。只应用勾选的修改。'),
    brief: t('剪辑要求'),
    example: t('例如，把标题改得更简洁，增大字号，背景音乐调到 −18 dB，再检查节奏。'),
    selected: t('仅选中的片段'),
    clips: t('分析范围（片段）'),
    copy: t('文案校对'),
    layout: t('画面参数'),
    sound: t('混音'),
    pace: t('节奏与裁剪'),
    running: t('分析中'),
    queued: t('排队中'),
    cancelled: t('已取消'),
    failed: t('未得到有效方案，请检查模型连接或重试'),
    timeout: t('分析超时'),
    done: t('已完成'),
    cancel: t('停止这项'),
    retry: t('重试这项'),
    stop: t('停止全部'),
    all: t('全选'),
    clear: t('清空选择'),
    apply: t('应用勾选项'),
    refresh: t('重新读取时间线'),
    start: t('生成方案'),
    applied: t('已应用所选修改，可一次撤销。'),
    stale: t('工程已变化，请重新读取时间线后再生成。'),
    invalid: t('方案未通过检查，无法应用。'),
    empty: t('没有可分析的片段，请检查选择范围。'),
    size: t('一次最多分析 80 个片段，请缩小选择范围。'),
    model: t('请先选择 Codex 或 API 模型。'),
    durationSec: t('从尾部缩短至（秒），后续片段不移动'),
    gainDb: t('音量 (dB)'),
    opacity: t('不透明度'),
    scale: t('缩放倍率'),
    fontSize: t('字号'),
    text: t('文字'),
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const batch = useRef<AbortController | null>(null);
  const workers = useRef<Partial<Record<Role, AbortController>>>({});
  const [brief, setBrief] = useState('');
  const [snapshot, setSnapshot] = useState<TeamTimeline | null>(null);
  const [selected, setSelected] = useState(false);
  const [enabled, setEnabled] = useState<Role[]>([]);
  const [results, setResults] = useState<States>({});
  const [pending, setPending] = useState<Role[]>([]);
  const [checked, setChecked] = useState(new Set<string>());
  const [issue, setIssue] = useState<Issue>();
  const [applied, setApplied] = useState(false);
  const running = pending.length > 0;
  const all = Object.values(results);
  const keys = all.flatMap(r => r.edits.map(e => e.id + ':' + e.field));

  function stop() {
    batch.current?.abort();
    batch.current = null;
    workers.current = {};
  }
  useEffect(() => () => stop(), []);

  function reset(onlySelected: boolean) {
    stop();
    setChecked(new Set());
    setPending([]);
    setApplied(false);
    setResults({});
    setSelected(onlySelected);
    setSnapshot(null);
    setEnabled([]);
    try {
      const shot = capture(onlySelected);
      setSnapshot(shot);
      setIssue(!shot.clips.length ? 'empty' : shot.clips.length > teamLimit ? 'size' : undefined);
      setEnabled(roles.filter(role => roleClips(shot.clips, role).length > 0));
    } catch {
      setIssue('empty');
    }
  }

  async function submit(jobs: Role[], retry = false) {
    if (busy || !snapshot || !jobs.length || !brief.trim() || batch.current) return;
    if (!snapshot.current()) return setIssue('stale');
    const ask = model();
    if (!ask) return setIssue('model');
    setIssue(undefined);
    const controller = new AbortController();
    batch.current = controller;
    const roleSignals: Partial<Record<Role, AbortSignal>> = {};
    for (const role of jobs) {
      const child = new AbortController();
      workers.current[role] = child;
      roleSignals[role] = child.signal;
    }
    if (!retry) {
      setResults({});
      setChecked(new Set());
    }
    setPending(jobs);
    try {
      await runTeam({
        clips: snapshot.clips, roles: jobs, brief, signal: controller.signal, ask, roleSignals,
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
        setPending([]);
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
  const canStart = enabled.length > 0 && !!brief.trim() && !!snapshot && snapshot.clips.length <= teamLimit;
  return <>
    <button className="cc-team-open cc-tip cc-tip-r" type="button" disabled={busy} aria-label={labels.button} data-tip={labels.title}
      onClick={() => { setBrief(draft.slice(0, 1200)); reset(false); dialog.current?.showModal(); }}>
      <Icon name="users" size={14} />
    </button>
    <WorkflowDialog ref={dialog} className="cc-team-review" title={labels.title}
      hint={labels.notice} closeLabel={labels.close} dismiss={() => dialog.current?.close()}
      onClose={() => { stop(); setSnapshot(null); setResults({}); setBrief(''); }}>
      <section>
        <textarea maxLength={1200} aria-label={labels.brief} placeholder={labels.example}
          value={brief} disabled={running || !!all.length} onChange={e => setBrief(e.target.value)} />
        <div className="cc-team-controls">
          <label><input type="checkbox" disabled={running} checked={selected} onChange={e => reset(e.target.checked)} />{labels.selected}</label>
          <span>{labels.clips} · {snapshot?.clips.length ?? 0}</span>
        </div>
        <div className="cc-team-controls">
          {roles.map(role => <label key={role}>
            <input type="checkbox" checked={enabled.includes(role)}
              disabled={running || !!all.length || !snapshot || !roleClips(snapshot.clips, role).length}
              onChange={e => setEnabled(e.target.checked ? [...enabled, role] : enabled.filter(r => r !== role))} />
            {labels[role]}
          </label>)}
        </div>
        {roles.map(role => {
          const result = results[role];
          if (!result && !pending.includes(role)) return null;
          const waiting = !result || result.state === 'running';
          return <div key={role} className="cc-team-result">
            <div className="cc-team-controls" role="status">
              <strong>{labels[role]}</strong><span>{labels[result?.state ?? 'queued']}</span>
              {running && waiting && <button type="button" onClick={() => workers.current[role]?.abort()}>{labels.cancel}</button>}
              {!running && !applied && result && result.state !== 'done' && <button type="button" disabled={busy || issue === 'stale'} onClick={() => void submit([role], true)}>{labels.retry}</button>}
            </div>
            {result?.summary && <p>{result.summary}</p>}
            {result?.edits.map(edit => {
              const id = edit.id + ':' + edit.field;
              const clip = snapshot?.clips.find(c => c.id === edit.id);
              return <label className="cc-team-change" key={id}>
                <input type="checkbox" checked={checked.has(id)} disabled={running || applied || issue === 'stale'}
                  onChange={() => { const next = new Set(checked); if (next.has(id)) next.delete(id); else next.add(id); setChecked(next); }} />
                <span>{snapshot?.label?.(edit.id) || edit.id} · {clip?.start.toFixed(2)}s · {labels[edit.field]}<br />
                  <del>{formatValue(edit.before)}</del> → <b>{formatValue(edit.value)}</b></span>
              </label>;
            })}
          </div>;
        })}
      </section>
      <footer>
        {issue && <p role="alert">{labels[issue]}</p>}
        {applied && <p role="status">{labels.applied}</p>}
        {running ? <button type="button" onClick={() => batch.current?.abort()}>{labels.stop}</button> : <>
          <button type="button" onClick={() => reset(selected)}>{labels.refresh}</button>
          {!all.length && <button type="button" className="cc-team-primary primary" disabled={!canStart || busy}
            onClick={() => void submit(enabled)}>{labels.start} · {enabled.length}</button>}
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
