// Verify the 3D MG starter, its prop contract, determinism and the unchanged
// template sandbox. Run: npx tsx src/mg/scene3dStarter.verify.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLibraryItems } from '../agent/tools/library-catalog';
import { TEMPLATES } from '../editor/initial';
import { prepareTemplate, validateTemplate } from '../template-host';
import type { Tpl } from '../types';
import {
  SCENE3D_DEFAULTS,
  SCENE3D_MAX_BARS,
  resolveScene3DProps,
  scene3DStateAtFrame,
  type Scene3DVector3,
} from './scene3dModel';
import {
  THREE_D_STARTER,
  THREE_D_STARTER_CODE,
  THREE_D_STARTER_ID,
  THREE_D_STARTER_PROPS,
  THREE_D_STARTER_PROP_SCHEMA,
} from './three3dStarter';

const readSource = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. Starter registration + Tpl shape
// ---------------------------------------------------------------------------
const registered = TEMPLATES.filter((template) => template.id === THREE_D_STARTER_ID);
assert.equal(registered.length, 1, '3D starter must be registered exactly once in TEMPLATES');
const starter: Tpl = registered[0]!;
assert.equal(starter, THREE_D_STARTER);
assert.equal(starter.code, THREE_D_STARTER_CODE);
assert.equal(starter.name, '3D Bar Chart - Orbit');
assert.equal(starter.category, 'data-visualization');
assert.equal(starter.width, 1920);
assert.equal(starter.height, 1080);
assert.equal(starter.fps, 30);
assert.equal(starter.durationInFrames, 90);
assert.equal(starter.thumb, null);
const catalogEntry = buildLibraryItems(TEMPLATES).find((entry) => entry.id === `library:motion-graphic:${THREE_D_STARTER_ID}`);
assert.ok(catalogEntry, '3D starter must be discoverable through the agent library catalog');
assert.equal(catalogEntry.name, THREE_D_STARTER.name);
assert.equal(catalogEntry.category, 'motion-graphics');
assert.match(catalogEntry.usage ?? '', /library:motion-graphic:mg-3d-bars-orbit/);

// ---------------------------------------------------------------------------
// 2. Editable props / propSchema contract
// ---------------------------------------------------------------------------
const schemaKeys = THREE_D_STARTER_PROP_SCHEMA.map((entry) => entry.key);
assert.equal(new Set(schemaKeys).size, schemaKeys.length, 'propSchema keys must be unique');
assert.deepEqual(new Set(schemaKeys), new Set(Object.keys(THREE_D_STARTER_PROPS)), 'propSchema and props must describe the same keys');
for (const entry of THREE_D_STARTER_PROP_SCHEMA) {
  assert.ok(['text', 'number', 'color', 'boolean'].includes(entry.type), `unsupported PropSpec type: ${entry.type}`);
  assert.ok(Object.prototype.hasOwnProperty.call(THREE_D_STARTER_PROPS, entry.key), `propSchema key missing from props: ${entry.key}`);
  assert.deepEqual(entry.defaultValue, THREE_D_STARTER_PROPS[entry.key], `default mismatch for ${entry.key}`);
  assert.ok(entry.label && entry.label.length > 0, `label missing for ${entry.key}`);
  assert.ok(THREE_D_STARTER_CODE.includes(`props.${entry.key}`), `starter code does not read props.${entry.key}`);
}
assert.deepEqual(starter.propSchema, THREE_D_STARTER_PROP_SCHEMA);
for (const requiredKey of ['title', 'accentColor', 'secondaryColor', 'backgroundColor', 'cameraAngle', 'cameraOrbit', 'speed']) {
  assert.ok(schemaKeys.includes(requiredKey), `starter must expose ${requiredKey}`);
}
const numericKeys = THREE_D_STARTER_PROP_SCHEMA.filter((entry) => entry.type === 'number');
for (const entry of numericKeys) {
  assert.equal(typeof entry.defaultValue, 'number');
  assert.equal(entry.min === undefined, entry.max === undefined, `${entry.key} needs both or neither range hint`);
  if (entry.min !== undefined && entry.max !== undefined) {
    assert.ok(Number(entry.defaultValue) >= Number(entry.min) && Number(entry.defaultValue) <= Number(entry.max));
  }
}
for (const key of ['cameraAngle', 'cameraTilt', 'cameraDistance', 'cameraOrbit', 'speed', 'barHeight']) {
  const entry = THREE_D_STARTER_PROP_SCHEMA.find((candidate) => candidate.key === key);
  assert.ok(entry && entry.min !== undefined && entry.max !== undefined, `${key} should expose a numeric range`);
}

// ---------------------------------------------------------------------------
// 3. Sandbox contract unchanged: whitelisted Scene3D, no new globals/rules
// ---------------------------------------------------------------------------
await prepareTemplate(THREE_D_STARTER_CODE); // must pass static checks + Babel evaluation
const probeCode = `const SandboxProbe = ({ item }) => {
  return [
    typeof window,
    typeof document,
    typeof requestAnimationFrame,
    typeof Worker,
    typeof fetch,
    typeof require,
    typeof process,
    typeof Scene3D,
  ].join('|');
};`;
const Probe = await prepareTemplate(probeCode);
const probeResult = Probe({ item: { props: {}, width: 100, height: 100 } }) as unknown;
assert.equal(probeResult, 'undefined|undefined|undefined|undefined|undefined|undefined|undefined|function');
const forbiddenSamples = [
  'import fs from "fs"',
  'const X = ({item}) => { return document.body; };',
  'const X = ({item}) => { return window.location; };',
  'const X = ({item}) => { return require("fs"); };',
  'const X = ({item}) => { return eval("1"); };',
  'const X = ({item}) => { return new Function("return 1")(); };',
  'const X = ({item}) => { return globalThis; };',
  'const X = ({item}) => { return fetch("https://example.com"); };',
  'const X = ({item}) => { setTimeout(() => {}, 1); return null; };',
];
for (const sample of forbiddenSamples) {
  assert.throws(() => validateTemplate(sample), `sandbox should still reject: ${sample}`);
}
assert.throws(() => validateTemplate('const X = ({item}) => { return document.body; };'));
// The built-in surface itself must never read clock/random/imperative frame APIs.
const sceneSource = readSource('./Scene3D.ts');
const modelSource = readSource('./scene3dModel.ts');
for (const source of [sceneSource, modelSource]) {
  for (const pattern of [/\buseFrame\s*\(/, /Date\.now\s*\(/, /performance\.now\s*\(/, /Math\.random\s*\(/, /requestAnimationFrame\s*\(/, /setInterval\s*\(/, /setTimeout\s*\(/]) {
    assert.equal(pattern.test(source), false, `3D built-in must stay frame-driven, found ${pattern}`);
  }
}

// ---------------------------------------------------------------------------
// 4. Prop normalization + deterministic frame state
// ---------------------------------------------------------------------------
const starterSceneProps = {
  ...THREE_D_STARTER_PROPS,
  labels: [
    THREE_D_STARTER_PROPS.label1,
    THREE_D_STARTER_PROPS.label2,
    THREE_D_STARTER_PROPS.label3,
    THREE_D_STARTER_PROPS.label4,
  ],
  values: [
    THREE_D_STARTER_PROPS.value1,
    THREE_D_STARTER_PROPS.value2,
    THREE_D_STARTER_PROPS.value3,
    THREE_D_STARTER_PROPS.value4,
  ],
};
const resolved = resolveScene3DProps(starterSceneProps);
assert.equal(resolved.title, SCENE3D_DEFAULTS.title);
assert.deepEqual(resolved.values, [42, 68, 54, 92]);
assert.deepEqual(resolved.labels, ['Q1', 'Q2', 'Q3', 'Q4']);
assert.equal(resolved.cameraOrbit, SCENE3D_DEFAULTS.cameraOrbit);
assert.equal(resolved.accentColor, SCENE3D_DEFAULTS.accentColor);
// Inspector edits arrive as strings; bad colors must fall back instead of crashing the shader/material.
const coerced = resolveScene3DProps({
  values: ['10', 'not-a-number', 30],
  labels: 'A,B,C',
  accentColor: 'not a color',
  secondaryColor: '#123456',
  cameraTilt: '999',
  speed: '0',
  cameraAngle: '4000',
  transparentBackground: true,
});
assert.deepEqual(coerced.values, [10, 68, 30]); // invalid entries fall back to that slot's default
assert.deepEqual(coerced.labels, ['A', 'B', 'C']);
assert.equal(coerced.accentColor, SCENE3D_DEFAULTS.accentColor);
assert.equal(coerced.secondaryColor, '#123456');
assert.equal(coerced.cameraTilt, 70);
assert.equal(coerced.speed, 0.1);
assert.equal(coerced.cameraAngle, 720);
assert.equal(coerced.transparentBackground, true);
const clampedBars = resolveScene3DProps({
  values: Array.from({ length: SCENE3D_MAX_BARS + 5 }, (_, index) => index + 1),
});
assert.equal(clampedBars.values.length, SCENE3D_MAX_BARS);

const frameA = scene3DStateAtFrame(resolved, 45, 30);
const frameB = scene3DStateAtFrame(resolved, 45, 30);
assert.deepEqual(frameA, frameB);
assert.equal(frameA.bars.length, 4);
assert.equal(frameA.bars[3]!.height, SCENE3D_DEFAULTS.barHeight); // max value reaches configured bar height at frame 45

// Wall-clock time must not influence the frame state.
await new Promise((resolvePromise) => setTimeout(resolvePromise, 25));
const frameLater = scene3DStateAtFrame(resolveScene3DProps(starterSceneProps), 45, 30);
assert.deepEqual(frameLater, frameA);

const frameStart = scene3DStateAtFrame(resolved, 0, 30);
const frameEnd = scene3DStateAtFrame(resolved, 89, 30);
assert.notDeepEqual(frameStart.cameraPosition, frameEnd.cameraPosition, 'camera orbit must advance per frame');
assert.notEqual(frameStart.emblemRotationY, frameEnd.emblemRotationY, 'emblem spin must advance per frame');
assert.ok(frameStart.titleReveal < frameEnd.titleReveal);
assert.ok(frameStart.legendReveal < frameEnd.legendReveal);
assert.ok(frameStart.bars[0]!.height < frameEnd.bars[0]!.height, 'bars must grow from frame 0');
assert.equal(frameA.bars[3]!.progress, 1);
assert.ok(frameA.particles.length > 0);

// Camera pose must actually look at the scene target from the configured radius.
const [px, py, pz] = frameA.cameraPosition;
const target: Scene3DVector3 = [-1.05, 1.35, 0];
const toTarget = [target[0] - px, target[1] - py, target[2] - pz] as const;
const distance = Math.hypot(toTarget[0], toTarget[1], toTarget[2]);
assert.ok(Math.abs(distance - resolved.cameraDistance) < 1e-9, 'orbit radius must match cameraDistance');
const [rx, ry] = frameA.cameraRotation;
const forward = [-Math.cos(rx) * Math.sin(ry), Math.sin(rx), -Math.cos(rx) * Math.cos(ry)] as const;
const dot = (forward[0] * toTarget[0] + forward[1] * toTarget[1] + forward[2] * toTarget[2]) / distance;
assert.ok(dot > 0.999999, `camera forward must point at the scene target (dot=${dot})`);

// Speed multiplier changes timing deterministically, not the end pose formula.
const fast = resolveScene3DProps({ ...starterSceneProps, speed: 2 });
assert.ok(scene3DStateAtFrame(fast, 10, 30).bars[0]!.height >= scene3DStateAtFrame(resolved, 10, 30).bars[0]!.height);
assert.deepEqual(scene3DStateAtFrame(fast, 10, 30), scene3DStateAtFrame(fast, 10, 30));

console.log('scene3dStarter.verify: ok');
