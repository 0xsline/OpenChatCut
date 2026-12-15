// Framework-owned 3D surface for Motion Graphics (issue #216, option A).
//
// This component is the ONLY thing the MG sandbox gains: agents pass plain
// serializable props (text, numbers, colors, dataset) and never scene code.
// All scene objects, lights, camera motion and geometry live here, outside the
// sandbox, while every visible change is derived from useCurrentFrame() so the
// Player preview and the headless exporter produce the same pixels per frame.
//
// Deliberate determinism rules for this file:
//   - no useFrame, no requestAnimationFrame, no Date/performance.now, no Math.random
//   - no state, no effects that schedule rendering, no user-provided callbacks
//   - fixed devicePixelRatio (1) so preview and export rasterize the same canvas
//
// Written with React.createElement instead of JSX because template-host.ts is
// also type-checked by the Node CLI tsconfig, which has no JSX transform.
import * as React from 'react';
import { interpolateColors, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import * as THREE from 'three';
import {
  SCENE3D_DEFAULTS,
  formatScene3DValue,
  resolveScene3DProps,
  scene3DStateAtFrame,
  type ResolvedScene3DProps,
  type Scene3DFrameState,
  type Scene3DVector3,
} from './scene3dModel';

export interface Scene3DProps {
  /** Natural box size of the owning MG (also the WebGL canvas size). */
  width?: number;
  height?: number;
  title?: string;
  subtitle?: string;
  labels?: readonly unknown[];
  values?: readonly unknown[];
  accentColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  textColor?: string;
  fontFamily?: string;
  transparentBackground?: boolean;
  /** Initial camera azimuth in degrees. */
  cameraAngle?: number;
  /** Camera elevation in degrees. */
  cameraTilt?: number;
  /** Orbit radius in world units. */
  cameraDistance?: number;
  /** Camera orbit speed in degrees per second. */
  cameraOrbit?: number;
  /** Multiplier for bar growth / title reveal timing. */
  speed?: number;
  /** Height of the tallest bar in world units. */
  barHeight?: number;
}

function positiveSize(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
}

function vector3(value: Scene3DVector3): [number, number, number] {
  return [value[0], value[1], value[2]];
}

/** Hexagonal extruded ring used as the floating emblem. Memoized geometry, never time-based. */
function useEmblemGeometry(): THREE.ExtrudeGeometry {
  const shape = React.useMemo(() => {
    const outerRadius = 0.62;
    const innerRadius = 0.42;
    const polygon = (radius: number, clockwise: boolean): THREE.Shape => {
      const path = new THREE.Shape();
      for (let corner = 0; corner < 6; corner += 1) {
        const step = clockwise ? -corner : corner;
        const angle = (Math.PI / 3) * step - Math.PI / 2;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (corner === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      path.closePath();
      return path;
    };
    const outer = polygon(outerRadius, false);
    outer.holes.push(polygon(innerRadius, true));
    return outer;
  }, []);

  const geometry = React.useMemo(
    () => new THREE.ExtrudeGeometry(shape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelSize: 0.03,
      bevelThickness: 0.03,
      bevelSegments: 2,
      curveSegments: 1,
    }),
    [shape],
  );
  React.useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

function SceneContent({
  resolved,
  state,
  barColors,
}: {
  resolved: ResolvedScene3DProps;
  state: Scene3DFrameState;
  barColors: readonly string[];
}) {
  const h = React.createElement;
  const emblemGeometry = useEmblemGeometry();
  const count = state.bars.length;

  const bars = state.bars.map((bar, index) => {
    const color = barColors[index] ?? resolved.accentColor;
    const x = (index - (count - 1) / 2) * 1.06;
    return h(
      'group',
      { key: `${bar.label}-${index}`, position: [x, 0, 0] },
      h(
        'mesh',
        { position: [0, bar.height / 2, 0], scale: [1, bar.height, 1], name: `mg3d-bar-${index}` },
        h('boxGeometry', { args: [0.6, 1, 0.6] }),
        h('meshStandardMaterial', {
          color,
          metalness: 0.42,
          roughness: 0.26,
          emissive: color,
          emissiveIntensity: 0.16,
        }),
      ),
      h(
        'mesh',
        { position: [0, bar.height + 0.026, 0], name: `mg3d-bar-cap-${index}` },
        h('boxGeometry', { args: [0.64, 0.052, 0.64] }),
        h('meshStandardMaterial', {
          color,
          metalness: 0.2,
          roughness: 0.3,
          emissive: color,
          emissiveIntensity: 1.05,
        }),
      ),
      h(
        'mesh',
        { rotation: [-Math.PI / 2, 0, 0], position: [0, 0.016, 0] },
        h('ringGeometry', { args: [0.5, 0.56, 48] }),
        h('meshBasicMaterial', { color, transparent: true, opacity: 0.38 * bar.progress }),
      ),
    );
  });

  const particles = state.particles.map((position, index) => h(
    'mesh',
    { key: `particle-${index}`, position: vector3(position) },
    h('sphereGeometry', { args: [0.032 + (index % 3) * 0.012, 8, 8] }),
    h('meshBasicMaterial', {
      color: index % 2 === 0 ? resolved.accentColor : resolved.secondaryColor,
      transparent: true,
      opacity: 0.55,
    }),
  ));

  return h(
    React.Fragment,
    null,
    h('ambientLight', { intensity: 0.55 }),
    h('directionalLight', { position: [5, 8, 6], intensity: 2.3, color: '#ffffff' }),
    h('directionalLight', { position: [-6, 4, -4], intensity: 1.2, color: resolved.secondaryColor }),
    h('pointLight', {
      position: [0, 2.6, 2.4],
      intensity: 22,
      color: resolved.accentColor,
      distance: 14,
      decay: 2,
    }),

    // Floor platform + rings
    h(
      'mesh',
      { position: [0, -0.065, 0], name: 'mg3d-floor' },
      h('cylinderGeometry', { args: [3.9, 3.9, 0.13, 96] }),
      h('meshStandardMaterial', { color: '#0b1324', metalness: 0.7, roughness: 0.35 }),
    ),
    h('gridHelper', { args: [12, 24, '#22314a', '#121b2c'], position: [0, 0.008, 0] }),
    h(
      'mesh',
      {
        rotation: [-Math.PI / 2, 0, 0],
        position: [0, 0.014, 0],
        scale: [state.ringPulse, state.ringPulse, 1],
        name: 'mg3d-ring',
      },
      h('ringGeometry', { args: [3.36, 3.43, 128] }),
      h('meshBasicMaterial', { color: resolved.accentColor, transparent: true, opacity: 0.5 }),
    ),
    h(
      'mesh',
      { rotation: [-Math.PI / 2, 0, 0], position: [0, 0.013, 0] },
      h('ringGeometry', { args: [3.54, 3.57, 128] }),
      h('meshBasicMaterial', { color: resolved.secondaryColor, transparent: true, opacity: 0.24 }),
    ),

    ...bars,

    // Floating extruded emblem + gem
    h(
      'group',
      { position: [0, 3.15, 0] },
      h(
        'group',
        { rotation: [0.35, state.emblemRotationY, 0.08] },
        h(
          'mesh',
          { geometry: emblemGeometry, name: 'mg3d-emblem' },
          h('meshStandardMaterial', {
            color: resolved.accentColor,
            metalness: 0.78,
            roughness: 0.2,
            emissive: resolved.accentColor,
            emissiveIntensity: 0.35,
          }),
        ),
      ),
      h(
        'mesh',
        { rotation: vector3(state.gemRotation), name: 'mg3d-gem' },
        h('octahedronGeometry', { args: [0.22, 0] }),
        h('meshStandardMaterial', {
          color: resolved.secondaryColor,
          metalness: 0.82,
          roughness: 0.16,
          emissive: resolved.secondaryColor,
          emissiveIntensity: 0.5,
        }),
      ),
    ),

    // Deterministic decorative particles
    ...particles,
  );
}

const h = React.createElement;

export const Scene3D: React.FC<Scene3DProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const width = positiveSize(props.width, 1920);
  const height = positiveSize(props.height, 1080);
  const resolved = resolveScene3DProps(props as unknown as Record<string, unknown>);
  const state = scene3DStateAtFrame(resolved, frame, fps);
  const barColors = state.bars.map((_, index) => (
    state.bars.length <= 1
      ? resolved.accentColor
      : interpolateColors(
          index,
          [0, state.bars.length - 1],
          [resolved.accentColor, resolved.secondaryColor],
        )
  ));

  // Own camera instance, updated deterministically in a layout effect: after
  // R3F commits props but before @remotion/three advances the renderer for this
  // frame (export) / before the next paint (preview, frameloop "always").
  const cameraRef = React.useRef<THREE.PerspectiveCamera | null>(null);
  if (cameraRef.current === null) {
    cameraRef.current = new THREE.PerspectiveCamera(34, width / height, 0.1, 120);
  }
  const camera = cameraRef.current;
  const [cameraX, cameraY, cameraZ] = state.cameraPosition;
  const [cameraRx, cameraRy, cameraRz] = state.cameraRotation;
  React.useLayoutEffect(() => {
    camera.position.set(cameraX, cameraY, cameraZ);
    camera.rotation.set(cameraRx, cameraRy, cameraRz, 'YXZ');
    camera.fov = 34;
    camera.aspect = width / height;
    camera.near = 0.1;
    camera.far = 120;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }, [camera, cameraX, cameraY, cameraZ, cameraRx, cameraRy, cameraRz, width, height]);

  const rootStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    backgroundColor: resolved.transparentBackground ? 'transparent' : resolved.backgroundColor,
    fontFamily: resolved.fontFamily,
  };
  // Typography/legend are authored against a 1920x1080 layout box and scaled
  // with the natural MG box so non-16:9 assets keep readable proportions.
  const uiScale = Math.max(0.1, Math.min(width / 1920, height / 1080));
  const overlayStyle: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: width / uiScale,
    height: height / uiScale,
    transform: `scale(${uiScale})`,
    transformOrigin: 'top left',
    pointerEvents: 'none',
  };

  const backdrop = resolved.transparentBackground ? null : [
    h('div', {
      key: 'glow-accent',
      style: {
        position: 'absolute',
        inset: 0,
        background: `radial-gradient(55% 70% at 64% 46%, ${resolved.accentColor} 0%, transparent 70%)`,
        opacity: 0.16,
      } satisfies React.CSSProperties,
    }),
    h('div', {
      key: 'glow-secondary',
      style: {
        position: 'absolute',
        inset: 0,
        background: `radial-gradient(55% 65% at 16% 98%, ${resolved.secondaryColor} 0%, transparent 68%)`,
        opacity: 0.14,
      } satisfies React.CSSProperties,
    }),
  ];

  const canvas = h(
    ThreeCanvas,
    {
      width,
      height,
      camera,
      dpr: 1,
      gl: { alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' },
      style: { position: 'absolute', top: 0, left: 0 },
      children: h(SceneContent, { resolved, state, barColors }),
    },
  );

  const titleBlock = h(
    'div',
    {
      style: {
        position: 'absolute',
        left: 96,
        top: 84,
        maxWidth: 820,
        pointerEvents: 'none',
        color: resolved.textColor,
        opacity: state.titleReveal,
        transform: `translateY(${(1 - state.titleReveal) * 18}px)`,
      } satisfies React.CSSProperties,
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 16, marginBottom: 18 } },
      h('div', {
        style: {
          width: 44,
          height: 4,
          borderRadius: 2,
          backgroundColor: resolved.accentColor,
          boxShadow: `0 0 18px ${resolved.accentColor}`,
        },
      }),
      h(
        'div',
        {
          style: {
            fontSize: 22,
            fontWeight: 600,
            letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: resolved.textColor,
            opacity: 0.7,
          },
        },
        resolved.subtitle,
      ),
    ),
    h(
      'div',
      {
        style: {
          fontSize: 94,
          fontWeight: 800,
          lineHeight: 1,
          letterSpacing: '-0.035em',
          textTransform: 'uppercase',
          color: resolved.textColor,
          textShadow: '0 14px 44px rgba(0,0,0,0.5)',
          overflowWrap: 'anywhere',
        },
      },
      resolved.title,
    ),
  );

  const legendRow = h(
    'div',
    {
      style: {
        position: 'absolute',
        left: 96,
        bottom: 72,
        display: 'flex',
        flexWrap: 'wrap',
        gap: '14px 30px',
        maxWidth: 820,
        pointerEvents: 'none',
        opacity: state.legendReveal,
        transform: `translateY(${(1 - state.legendReveal) * 14}px)`,
      } satisfies React.CSSProperties,
    },
    ...state.bars.map((bar, index) => {
      const color = barColors[index] ?? resolved.accentColor;
      return h(
        'div',
        { key: `legend-${bar.label}-${index}`, style: { display: 'flex', alignItems: 'center', gap: 10 } },
        h('div', {
          style: {
            width: 10,
            height: 10,
            borderRadius: 2,
            backgroundColor: color,
            boxShadow: `0 0 12px ${color}`,
          },
        }),
        h(
          'span',
          {
            style: {
              fontSize: 22,
              fontWeight: 500,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: resolved.textColor,
              opacity: 0.68,
            },
          },
          bar.label,
        ),
        h(
          'span',
          {
            style: {
              fontSize: 30,
              fontWeight: 700,
              color: resolved.textColor,
              fontVariantNumeric: 'tabular-nums',
            },
          },
          formatScene3DValue(bar.value),
        ),
      );
    }),
  );

  return h('div', { style: rootStyle }, backdrop, canvas, h('div', { style: overlayStyle }, titleBlock, legendRow));
};

// Framework defaults double as the starter's editable defaults, so importing
// either module keeps a single source of truth for the 3D starter.
export { SCENE3D_DEFAULTS };
