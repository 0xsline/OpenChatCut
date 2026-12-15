// Pure, DOM-free model for the framework-owned 3D motion-graphic surface.
// Everything here is a deterministic function of (props, frame, fps): no clock,
// no random source and no per-frame mutable state. Scene3D.tsx only feeds the
// result into react-three-fiber primitives, so preview (@remotion/player) and
// export (renderMedia/renderStill) evaluate the exact same numbers for a frame.
import { spring } from 'remotion';

export type Scene3DVector3 = readonly [number, number, number];

export interface Scene3DBarState {
  label: string;
  value: number;
  /** World-space bar height for this frame (already eased in). */
  height: number;
  /** Eased 0..1 growth amount. */
  progress: number;
}

export interface Scene3DFrameState {
  cameraPosition: Scene3DVector3;
  /** Euler angles (radians, 'YXZ' order) for the orbit camera. */
  cameraRotation: Scene3DVector3;
  bars: readonly Scene3DBarState[];
  emblemRotationY: number;
  gemRotation: Scene3DVector3;
  particles: readonly Scene3DVector3[];
  ringPulse: number;
  titleReveal: number;
  legendReveal: number;
  /** Normalized value of the tallest bar, useful for legend/unit helpers. */
  maxValue: number;
}

export interface ResolvedScene3DProps {
  title: string;
  subtitle: string;
  labels: readonly string[];
  values: readonly number[];
  accentColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  transparentBackground: boolean;
  cameraAngle: number;
  cameraTilt: number;
  cameraDistance: number;
  cameraOrbit: number;
  speed: number;
  barHeight: number;
}

export const SCENE3D_MAX_BARS = 8;

const TARGET: Scene3DVector3 = [-1.05, 1.35, 0];
const PARTICLE_COUNT = 18;
const GROWTH_DELAY_FRAMES = 4;
const GROWTH_STAGGER_FRAMES = 4;

export const SCENE3D_DEFAULTS: ResolvedScene3DProps = {
  title: 'GROWTH BY QUARTER',
  subtitle: '3D DATA STORY · 2025',
  labels: ['Q1', 'Q2', 'Q3', 'Q4'],
  values: [42, 68, 54, 92],
  accentColor: '#5eead4',
  secondaryColor: '#818cf8',
  backgroundColor: '#070b16',
  textColor: '#f8fafc',
  fontFamily: 'Inter, sans-serif',
  transparentBackground: false,
  cameraAngle: 24,
  cameraTilt: 15,
  cameraDistance: 9.4,
  cameraOrbit: 14,
  speed: 1,
  barHeight: 2.35,
};

const COLOR_PATTERN = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(?:rgb|hsl)a?\([\d\s.,%/+-]+\))$/i;

export function isScene3DColor(value: unknown): value is string {
  return typeof value === 'string' && COLOR_PATTERN.test(value.trim());
}

function finiteNumber(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function stringList(value: unknown, fallback: readonly string[], count: number): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : fallback;
  return Array.from({ length: count }, (_, index) => {
    const entry = raw[index];
    return entry === undefined || entry === null ? String(index + 1).padStart(2, '0') : String(entry);
  });
}

function numberList(value: unknown, fallback: readonly number[], limit: number): number[] {
  if (!Array.isArray(value)) return [...fallback].slice(0, limit);
  const values = value
    .slice(0, limit)
    .map((entry, index) => Math.max(0, finiteNumber(entry, fallback[index] ?? 0)));
  return values.length ? values : [...fallback].slice(0, limit);
}

/** Coerce arbitrary editable props (inspector values may be strings) into safe values. */
export function resolveScene3DProps(input: Record<string, unknown> = {}): ResolvedScene3DProps {
  const defaults = SCENE3D_DEFAULTS;
  const values = numberList(input.values, defaults.values, SCENE3D_MAX_BARS);
  const labels = stringList(input.labels, defaults.labels, values.length);
  const color = (key: keyof ResolvedScene3DProps): string => {
    const value = input[key];
    return isScene3DColor(value) ? value.trim() : String(defaults[key]);
  };
  const text = (key: keyof ResolvedScene3DProps): string => {
    const value = input[key];
    return typeof value === 'string' && value.trim() ? value : String(defaults[key]);
  };
  const number = (key: keyof ResolvedScene3DProps, min: number, max: number): number =>
    clamp(finiteNumber(input[key], Number(defaults[key])), min, max);

  const cameraAngle = finiteNumber(input.cameraAngle, defaults.cameraAngle);
  const fontFamily = typeof input.fontFamily === 'string' && input.fontFamily.trim()
    ? input.fontFamily.trim()
    : defaults.fontFamily;

  return {
    title: text('title'),
    subtitle: text('subtitle'),
    labels,
    values,
    accentColor: color('accentColor'),
    secondaryColor: color('secondaryColor'),
    backgroundColor: color('backgroundColor'),
    textColor: color('textColor'),
    fontFamily,
    transparentBackground: input.transparentBackground === true,
    // Keep the azimuth bounded but allow full turns (e.g. -360..360) for variety.
    cameraAngle: clamp(cameraAngle, -720, 720),
    cameraTilt: number('cameraTilt', -5, 70),
    cameraDistance: number('cameraDistance', 5, 18),
    cameraOrbit: number('cameraOrbit', -120, 120),
    speed: number('speed', 0.1, 4),
    barHeight: number('barHeight', 0.6, 4.5),
  };
}

function easeOutCubic(value: number): number {
  const clamped = clamp(value, 0, 1);
  return 1 - Math.pow(1 - clamped, 3);
}

function degToRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Spring growth for one bar, clamped so overshoot never inverts the extrusion. */
export function barGrowthAtFrame(frame: number, fps: number, index: number, speed: number): number {
  const safeFps = fps > 0 ? fps : 30;
  const localFrame = Math.max(0, frame * speed - (GROWTH_DELAY_FRAMES + index * GROWTH_STAGGER_FRAMES));
  const grown = spring({
    frame: localFrame,
    fps: safeFps,
    config: { damping: 14, mass: 0.85, stiffness: 82 },
  });
  return clamp(grown, 0, 1);
}

/** Deterministic world position for the decorative particle ring. */
function particlePosition(index: number, timeSeconds: number): Scene3DVector3 {
  const angle = index * 2.399963229728653; // golden angle, fixed per index
  const radius = 3.5 + ((index * 7) % 5) * 0.38;
  const baseHeight = 0.35 + ((index * 11) % 9) * 0.36;
  const float = Math.sin(timeSeconds * 0.9 + index * 1.7) * 0.14;
  return [Math.cos(angle) * radius, baseHeight + float, Math.sin(angle) * radius];
}

/**
 * The single source of truth for what a 3D composition looks like at a frame.
 * Camera orbit, bar growth, emblem spin and particles are all frame-driven.
 */
export function scene3DStateAtFrame(
  resolved: ResolvedScene3DProps,
  frame: number,
  fps: number,
): Scene3DFrameState {
  const safeFps = fps > 0 ? fps : 30;
  const safeFrame = Number.isFinite(frame) ? frame : 0;
  const timeSeconds = safeFrame / safeFps;
  const animationFrame = safeFrame * resolved.speed;

  const azimuth = degToRad(resolved.cameraAngle + resolved.cameraOrbit * timeSeconds);
  const elevation = degToRad(clamp(resolved.cameraTilt, -5, 70));
  const horizontal = Math.cos(elevation) * resolved.cameraDistance;
  const cameraPosition: Scene3DVector3 = [
    TARGET[0] + horizontal * Math.sin(azimuth),
    TARGET[1] + Math.sin(elevation) * resolved.cameraDistance,
    TARGET[2] + horizontal * Math.cos(azimuth),
  ];

  // Look-at rotation for a Y-up camera (Euler 'YXZ'): forward is
  // (-cos(pitch) * sin(yaw), sin(pitch), -cos(pitch) * cos(yaw)).
  const dx = TARGET[0] - cameraPosition[0];
  const dy = TARGET[1] - cameraPosition[1];
  const dz = TARGET[2] - cameraPosition[2];
  const length = Math.hypot(dx, dy, dz) || 1;
  const forward: Scene3DVector3 = [dx / length, dy / length, dz / length];
  const cameraRotation: Scene3DVector3 = [
    Math.asin(clamp(forward[1], -1, 1)),
    Math.atan2(-forward[0], -forward[2]),
    0,
  ];

  const maxValue = Math.max(1e-6, ...resolved.values);
  const bars: Scene3DBarState[] = resolved.values.map((value, index) => {
    const progress = barGrowthAtFrame(safeFrame, safeFps, index, resolved.speed);
    return {
      label: resolved.labels[index] ?? String(index + 1),
      value,
      progress,
      height: Math.max(0.001, (value / maxValue) * resolved.barHeight * progress),
    };
  });

  const particles = Array.from({ length: PARTICLE_COUNT }, (_, index) => particlePosition(index, timeSeconds));

  return {
    cameraPosition,
    cameraRotation,
    bars,
    emblemRotationY: timeSeconds * 0.7,
    gemRotation: [timeSeconds * 0.9 + 0.4, timeSeconds * 1.3, 0.25],
    particles,
    ringPulse: 1 + Math.sin(timeSeconds * 1.6) * 0.035,
    titleReveal: easeOutCubic(animationFrame / (safeFps * 0.45)),
    legendReveal: easeOutCubic((animationFrame - safeFps * 0.5) / (safeFps * 0.45)),
    maxValue,
  };
}

/** Format a value for the legend without trailing float noise. */
export function formatScene3DValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}
