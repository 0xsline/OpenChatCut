// Verification entry for the 3D MG starter (issue #216). Not part of the app
// bundle: remotion/mg-3d-render.verify.mjs bundles this entry, renders frames
// through the real headless Chrome pipeline and checks frame determinism.
//
// It deliberately renders the starter through template-host (not by importing
// Scene3D directly) so the verification covers: sandbox compile -> whitelisted
// Scene3D -> ThreeCanvas -> WebGL render.
import { useEffect, useState } from 'react';
import { Composition, cancelRender, continueRender, delayRender, registerRoot } from 'remotion';
import { prepareTemplate, type MgComponent } from '../src/template-host';
import { THREE_D_STARTER } from '../src/mg/three3dStarter';

type EntryProps = {
  /** Partial starter prop overrides, used by the verifier to prove props drive the scene. */
  sceneProps?: Record<string, unknown>;
};

function SandboxedThreeDStarter({ sceneProps }: EntryProps) {
  const [Template, setTemplate] = useState<MgComponent | null>(null);
  const [handle] = useState(() => delayRender('Compiling the 3D MG starter in the sandbox'));

  useEffect(() => {
    let alive = true;
    prepareTemplate(THREE_D_STARTER.code).then(
      (component) => {
        if (!alive) return;
        setTemplate(() => component);
        continueRender(handle);
      },
      (error: unknown) => {
        if (!alive) return;
        continueRender(handle);
        cancelRender(error instanceof Error ? error : new Error(String(error)));
      },
    );
    return () => { alive = false; };
  }, [handle]);

  if (!Template) return null;
  return (
    <Template
      item={{
        props: { ...THREE_D_STARTER.props, ...(sceneProps ?? {}) },
        width: THREE_D_STARTER.width,
        height: THREE_D_STARTER.height,
      }}
    />
  );
}

function Root() {
  return (
    <Composition
      id="mg-3d-starter"
      component={SandboxedThreeDStarter}
      defaultProps={{ sceneProps: {} }}
      durationInFrames={THREE_D_STARTER.durationInFrames}
      fps={THREE_D_STARTER.fps}
      width={THREE_D_STARTER.width}
      height={THREE_D_STARTER.height}
    />
  );
}

registerRoot(Root);
