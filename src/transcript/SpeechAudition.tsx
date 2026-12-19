import { lazy, Suspense, useMemo } from 'react';
import type { CleanupReview } from '../decision/cleanup';
import { cleanupActions } from '../decision/cleanup';
import { reduce } from '../editor/reducerTimeline';
import { activeEditorState } from '../editor/projectTypes';
import type { ProjectDoc } from '../editor/types';
import { useT } from '../i18n/locale';
import { msToFrame } from './types';
const ReviewPlayer = lazy(() => import('../components/chat/ReviewPlayer'));

export function SpeechAudition({ project, review, selected, index, edited }: {
  project: ProjectDoc; review: CleanupReview; selected: number[]; index: number; edited: boolean;
}) {
  const t = useT();
  const { item, suggestions, fps } = review;
  const target = suggestions[index]!;
  const result = useMemo(() => {
    if (!edited) return project;
    const state = activeEditorState(project);
    const actions = cleanupActions(state, review, selected);
    if (!actions.length) return null;
    const draft = actions.reduce(reduce, state);
    return { ...project, timelines: project.timelines.map(timeline =>
      timeline.id === project.activeTimelineId ? { ...timeline, ...draft } : timeline) };
  }, [project, review, selected, edited]);
  if (!result) return <span role="alert">{t('无法安全剪掉所选内容，请检查片段、锁定和关联状态。')}</span>;
  const removed = edited ? selected.filter(i => i < index).reduce((frames, i) => {
    const s = suggestions[i]!;
    return frames + msToFrame(s.end, fps) - msToFrame(s.start, fps);
  }, 0) : 0;
  const at = (item.startFrame + msToFrame(target.start, fps) - removed) / fps;
  const crowded = selected.some(i => i !== index && suggestions[i]!.end > target.start - 250
    && suggestions[i]!.start < target.end + 250);
  return <Suspense fallback={null}>
    {crowded && <div role="status">{t('相邻剪点较近，请复听衔接')}</div>}
    <ReviewPlayer project={result} timelineId={project.activeTimelineId} at={at}
      length={edited ? 0 : (target.end - target.start) / 1000} />
  </Suspense>;
}
