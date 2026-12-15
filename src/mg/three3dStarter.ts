// Framework-authored 3D MG starter (issue #216). The template only passes
// serializable props to the whitelisted <Scene3D> built-in; the scene itself,
// Three.js, camera motion and render loop stay in framework code. Registered in
// TEMPLATES (src/editor/initial.ts), so it is visible in the MG library and to
// the agent's template list exactly like the JSON-backed starters.
import type { PropSpec, Tpl } from '../types';
import { SCENE3D_DEFAULTS } from './scene3dModel';

export const THREE_D_STARTER_ID = 'mg-3d-bars-orbit';

export const THREE_D_STARTER_CODE = `const Scene3DBarsStarter = ({ item }) => {
  const props = item.props || {};
  const rootStyle = {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  };
  return (
    <div style={rootStyle}>
      <Scene3D
        width={item.width}
        height={item.height}
        title={props.title}
        subtitle={props.subtitle}
        labels={[props.label1, props.label2, props.label3, props.label4]}
        values={[props.value1, props.value2, props.value3, props.value4]}
        accentColor={props.accentColor}
        secondaryColor={props.secondaryColor}
        backgroundColor={props.backgroundColor}
        textColor={props.textColor}
        fontFamily={props.fontFamily}
        transparentBackground={props.transparentBackground}
        cameraAngle={Number(props.cameraAngle)}
        cameraTilt={Number(props.cameraTilt)}
        cameraDistance={Number(props.cameraDistance)}
        cameraOrbit={Number(props.cameraOrbit)}
        speed={Number(props.speed)}
        barHeight={Number(props.barHeight)}
      />
    </div>
  );
};`;

export const THREE_D_STARTER_PROPS: Record<string, unknown> = {
  title: SCENE3D_DEFAULTS.title,
  subtitle: SCENE3D_DEFAULTS.subtitle,
  label1: 'Q1',
  label2: 'Q2',
  label3: 'Q3',
  label4: 'Q4',
  value1: 42,
  value2: 68,
  value3: 54,
  value4: 92,
  accentColor: SCENE3D_DEFAULTS.accentColor,
  secondaryColor: SCENE3D_DEFAULTS.secondaryColor,
  backgroundColor: SCENE3D_DEFAULTS.backgroundColor,
  textColor: SCENE3D_DEFAULTS.textColor,
  fontFamily: SCENE3D_DEFAULTS.fontFamily,
  transparentBackground: SCENE3D_DEFAULTS.transparentBackground,
  cameraAngle: SCENE3D_DEFAULTS.cameraAngle,
  cameraTilt: SCENE3D_DEFAULTS.cameraTilt,
  cameraDistance: SCENE3D_DEFAULTS.cameraDistance,
  cameraOrbit: SCENE3D_DEFAULTS.cameraOrbit,
  speed: SCENE3D_DEFAULTS.speed,
  barHeight: SCENE3D_DEFAULTS.barHeight,
};

export const THREE_D_STARTER_PROP_SCHEMA: PropSpec[] = [
  { key: 'title', type: 'text', defaultValue: THREE_D_STARTER_PROPS.title, label: 'Title' },
  { key: 'subtitle', type: 'text', defaultValue: THREE_D_STARTER_PROPS.subtitle, label: 'Subtitle' },
  { key: 'label1', type: 'text', defaultValue: THREE_D_STARTER_PROPS.label1, label: 'Bar 1 Label' },
  { key: 'label2', type: 'text', defaultValue: THREE_D_STARTER_PROPS.label2, label: 'Bar 2 Label' },
  { key: 'label3', type: 'text', defaultValue: THREE_D_STARTER_PROPS.label3, label: 'Bar 3 Label' },
  { key: 'label4', type: 'text', defaultValue: THREE_D_STARTER_PROPS.label4, label: 'Bar 4 Label' },
  { key: 'value1', type: 'number', defaultValue: THREE_D_STARTER_PROPS.value1, label: 'Bar 1 Value' },
  { key: 'value2', type: 'number', defaultValue: THREE_D_STARTER_PROPS.value2, label: 'Bar 2 Value' },
  { key: 'value3', type: 'number', defaultValue: THREE_D_STARTER_PROPS.value3, label: 'Bar 3 Value' },
  { key: 'value4', type: 'number', defaultValue: THREE_D_STARTER_PROPS.value4, label: 'Bar 4 Value' },
  { key: 'accentColor', type: 'color', defaultValue: THREE_D_STARTER_PROPS.accentColor, label: 'Accent Color' },
  { key: 'secondaryColor', type: 'color', defaultValue: THREE_D_STARTER_PROPS.secondaryColor, label: 'Secondary Color' },
  { key: 'backgroundColor', type: 'color', defaultValue: THREE_D_STARTER_PROPS.backgroundColor, label: 'Background Color' },
  { key: 'textColor', type: 'color', defaultValue: THREE_D_STARTER_PROPS.textColor, label: 'Text Color' },
  { key: 'fontFamily', type: 'text', defaultValue: THREE_D_STARTER_PROPS.fontFamily, label: 'Font Family' },
  {
    key: 'cameraAngle',
    type: 'number',
    defaultValue: THREE_D_STARTER_PROPS.cameraAngle,
    label: 'Camera Angle (deg)',
    min: -180,
    max: 180,
    step: 1,
  },
  {
    key: 'cameraTilt',
    type: 'number',
    defaultValue: THREE_D_STARTER_PROPS.cameraTilt,
    label: 'Camera Tilt (deg)',
    min: 0,
    max: 60,
    step: 1,
  },
  {
    key: 'cameraDistance',
    type: 'number',
    defaultValue: THREE_D_STARTER_PROPS.cameraDistance,
    label: 'Camera Distance',
    min: 6,
    max: 15,
    step: 0.1,
  },
  {
    key: 'cameraOrbit',
    type: 'number',
    defaultValue: THREE_D_STARTER_PROPS.cameraOrbit,
    label: 'Camera Orbit (deg/sec)',
    min: -60,
    max: 60,
    step: 1,
  },
  {
    key: 'speed',
    type: 'number',
    defaultValue: THREE_D_STARTER_PROPS.speed,
    label: 'Animation Speed',
    min: 0.25,
    max: 3,
    step: 0.05,
  },
  {
    key: 'barHeight',
    type: 'number',
    defaultValue: THREE_D_STARTER_PROPS.barHeight,
    label: 'Max Bar Height',
    min: 1,
    max: 4,
    step: 0.1,
  },
  {
    key: 'transparentBackground',
    type: 'boolean',
    defaultValue: THREE_D_STARTER_PROPS.transparentBackground,
    label: 'Transparent Background',
  },
];

export const THREE_D_STARTER: Tpl = {
  id: THREE_D_STARTER_ID,
  name: '3D Bar Chart - Orbit',
  category: 'data-visualization',
  description: 'Framework-rendered Three.js data story with extruded 3D bars, an orbiting camera and a floating emblem. Editable through props; deterministic per frame for preview and export.',
  tags: ['3d', 'three', 'webgl', 'data', 'starter'],
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 90,
  props: { ...THREE_D_STARTER_PROPS },
  propSchema: THREE_D_STARTER_PROP_SCHEMA.map((entry) => ({ ...entry })),
  thumb: null,
  code: THREE_D_STARTER_CODE,
};
