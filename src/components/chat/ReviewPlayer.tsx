import { Player } from '@remotion/player';
import { useMemo } from 'react';
import { reviewBounds } from '../../agent/change-review';
import { TimelineComposition } from '../../editor/TimelineComposition';
import type { ProjectDoc } from '../../editor/types';
import { usePreviewProjectDoc } from '../../media/previewMedia';
import { useT } from '../../i18n/locale';

/** Isolated player. Neither side writes to the project, the undo stack or the main playhead. */
export default function ReviewPlayer({ project, timelineId, at, length }: {
  project: ProjectDoc; timelineId: string; at: number; length: number;
}) {
  const t = useT();
  const preview = usePreviewProjectDoc(project, timelineId);
  const { state, plan } = preview;
  const inputProps = useMemo(() => ({ state, project: preview.project, timelineId }),
    [state, preview.project, timelineId]);
  const bounds = reviewBounds(state.fps, plan.durationInFrames, at, length);
  if (!bounds) return <span>{t('时间线为空')}</span>;
  return <div data-review-range={[bounds.first, bounds.last].join('-')}>
    <Player component={TimelineComposition} inputProps={inputProps}
      durationInFrames={plan.durationInFrames} fps={state.fps}
      compositionWidth={state.width} compositionHeight={state.height}
      inFrame={bounds.first} outFrame={bounds.last} initialFrame={bounds.first}
      autoPlay controls spaceKeyToPlayOrPause={false} acknowledgeRemotionLicense
      style={{ width: '100%', height: 220, background: '#000' }} />
  </div>;
}
