import { useContext, useMemo, type ReactNode } from 'react';
import { Internals, getRemotionEnvironment } from 'remotion';

// In the live player a video that cannot produce its next frame in time puts the
// whole player into buffering, which pauses every <audio>: on a busy timeline the
// voice and music kept going silent. Inside this wrapper a late video layer just
// holds its last frame while sound plays on, like any NLE. Renders/exports are
// unaffected (they wait via delayRender, not the buffer state).
const NEVER_BLOCK = () => ({ unblock: () => {} });

export function NonBlockingVideoBuffer({ children }: { children: ReactNode }) {
  const buffer = useContext(Internals.BufferingContextReact);
  const value = useMemo(() => (buffer ? { ...buffer, addBlock: NEVER_BLOCK } : null), [buffer]);
  if (!value || getRemotionEnvironment().isRendering) return <>{children}</>;
  return <Internals.BufferingContextReact.Provider value={value}>{children}</Internals.BufferingContextReact.Provider>;
}
