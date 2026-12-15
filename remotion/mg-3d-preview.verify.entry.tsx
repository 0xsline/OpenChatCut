// Player preview verification page for the 3D MG starter (issue #216).
// Bundled with esbuild by remotion/mg-3d-render.verify.mjs, opened in headless
// Chrome, seeked to frame 45 through the real @remotion/player and compared
// pixel-for-pixel with the renderStill export of the same frame.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import { prepareTemplate, type MgComponent } from '../src/template-host';
import { THREE_D_STARTER } from '../src/mg/three3dStarter';

const PREVIEW_FRAME = 45;

function PreviewHost() {
  const [Template, setTemplate] = useState<MgComponent | null>(null);
  const playerRef = useRef<PlayerRef>(null);

  useEffect(() => {
    let alive = true;
    prepareTemplate(THREE_D_STARTER.code).then(
      (component) => { if (alive) setTemplate(() => component); },
      (error: unknown) => {
        const win = window as unknown as Record<string, unknown>;
        win.__MG3D_PREVIEW_ERROR__ = error instanceof Error ? error.message : String(error);
      },
    );
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!Template) return undefined;
    const player = playerRef.current;
    if (!player) return undefined;
    player.seekTo(PREVIEW_FRAME);
    player.pause();
    // Let ThreeCanvas commit the frame and R3F draw at least once in its
    // preview-only frameloop ('always'), then expose readiness to the verifier.
    let raf = 0;
    let frames = 0;
    const tick = () => {
      frames += 1;
      if (frames >= 12) {
        (window as unknown as Record<string, unknown>).__MG3D_PREVIEW_READY__ = true;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [Template]);

  if (!Template) return <div style={{ width: 1920, height: 1080, background: '#000' }} />;
  return (
    <Player
      ref={playerRef}
      component={Template}
      inputProps={{ item: { props: { ...THREE_D_STARTER.props }, width: 1920, height: 1080 } }}
      durationInFrames={THREE_D_STARTER.durationInFrames}
      compositionWidth={THREE_D_STARTER.width}
      compositionHeight={THREE_D_STARTER.height}
      fps={THREE_D_STARTER.fps}
      initialFrame={PREVIEW_FRAME}
      autoPlay={false}
      loop={false}
      controls={false}
      clickToPlay={false}
      acknowledgeRemotionLicense
      style={{ width: 1920, height: 1080 }}
    />
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('missing #root for the 3D preview verification page');
createRoot(container).render(<PreviewHost />);
