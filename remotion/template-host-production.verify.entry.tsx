// Deliberately import the production Remotion chunk before template-host.
import { useCurrentFrame } from 'remotion';
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import { prepareTemplate } from '../src/template-host';
import { TimelineComposition } from '../src/editor/TimelineComposition';
import type { TimelineState } from '../src/editor/types';

const win = window as unknown as Record<string, unknown>;
try {
  if (typeof useCurrentFrame !== 'function') throw new Error('Remotion hook unavailable');
  const Probe = await prepareTemplate(`const Probe = ({ item }) => [typeof useCurrentFrame, typeof useVideoConfig, typeof Easing, typeof AbsoluteFill].join('|');`);
  const bindings = Probe({ item: { props: {}, width: 640, height: 360 } });
  if (bindings !== 'function|function|function|object') throw new Error(`Broken template globals: ${bindings}`);
  const state = await fetch('/fixture.json').then((response) => response.json()) as TimelineState;
  function Preview() {
    const player = useRef<PlayerRef>(null);
    useEffect(() => {
      win.__productionPreview = {
        play: () => player.current?.play(),
        frame: () => player.current?.getCurrentFrame(),
        async checkTransition(src: string) {
          player.current?.pause();
          const { checkTransition } = await import('./transition-preview-probe');
          return checkTransition(src);
        },
      };
    }, []);
    return <Player ref={player} component={TimelineComposition} inputProps={{ state }}
      durationInFrames={Math.max(60, ...state.items.map((item) => item.startFrame + item.durationInFrames))}
      fps={state.fps} compositionWidth={state.width} compositionHeight={state.height}
      initialFrame={Math.min(210, Math.floor((state.items[0]?.durationInFrames ?? 1) / 2))}
      numberOfSharedAudioTags={8} acknowledgeRemotionLicense
      errorFallback={({ error }) => { win.__productionError = error.message; return <pre>{error.message}</pre>; }}
      style={{ width: 960, height: 540 }} />;
  }
  createRoot(document.getElementById('root')!).render(<Preview />);
} catch (error) { win.__productionError = error instanceof Error ? error.message : String(error); }
