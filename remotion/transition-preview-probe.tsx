import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import { attachPlayheadMediaSync } from '../src/components/timeline/usePlayheadPaint';
import { GlTransition } from '../src/gl/GlTransition';

// Run the actual muted texture inputs in a Player. Reproduce late decoding by
// setting both video clocks 400 ms behind without seeking the composition.
export async function checkTransition(src: string) {
  const fps = 30;
  const duration = 180;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const ref = createRef<PlayerRef>();
  const clip = { kind: 'video', track: 'V1', name: 'test', src, startFrame: 0, durationInFrames: duration } as const;
  const Transition = () => <GlTransition type="cross-dissolve" direction="left" L={duration} windowStart={0}
    outgoing={{ ...clip, id: 'out' }} incoming={{ ...clip, id: 'in' }}
    trimOut={fps} trimIn={0} width={96} height={54} fit="contain" />;
  const waitFor = async (ready: () => boolean) => {
    const deadline = performance.now() + 10_000;
    while (!ready()) {
      if (performance.now() > deadline) throw new Error('Transition preview did not advance');
      await new Promise(requestAnimationFrame);
    }
  };
  try {
    root.render(<Player ref={ref} component={Transition} durationInFrames={duration} fps={fps}
      compositionWidth={96} compositionHeight={54} acknowledgeRemotionLicense />);
    await waitFor(() => !!ref.current && host.querySelectorAll('video').length === 2);
    const player = ref.current!;
    const videos = Array.from(host.querySelectorAll('video'));
    const ready = () => videos.every((video) => video.readyState >= 2 && !video.seeking);
    await waitFor(ready);
    let pauses = 0;
    player.addEventListener('pause', () => { pauses++; });
    const detach = attachPlayheadMediaSync(player, () => player.getCurrentFrame(), () => {});
    try {
      player.play();
      await waitFor(() => player.getCurrentFrame() >= fps && ready());
      const start = player.getCurrentFrame();
      const expected = (index: number) => player.getCurrentFrame() / fps + (index === 0 ? 1 : 0);
      videos.forEach((video, index) => {
        video.currentTime = expected(index) - 0.4;
        video.dispatchEvent(new Event('loadedmetadata'));
      });
      await waitFor(() => player.getCurrentFrame() >= start + 12 && ready());
      return { pauses, drift: videos.map((video, i) => Math.abs(video.currentTime - expected(i))) };
    } finally {
      detach();
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
