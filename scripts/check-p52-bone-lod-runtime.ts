import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { previewAnimationBoneLod } from '../studio/animation/animation-bone-lod-authoring.ts';
import { prepareAnimationBoneLodRuntime } from '../studio/animation/animation-bone-lod-runtime.ts';
import { parseAnimationBoneLodBinding } from '../studio/resource-validation/animation-bone-lod-binding.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const root = mkdtempSync(resolve('artifacts/p52-bone-lod-runtime-'));
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const files = new Map<string, string>();
for (const path of [
  'animations/strip.animation.json',
  'models/strip.model.json',
  'assets/asset-manifest.json',
])
  files.set(path, readFileSync(join(fixture.root, path), 'utf8'));
const read = (path: string) => {
  const source = files.get(path);
  return source === undefined ? null : { path, source, hash: hash(source) };
};
const path = 'animations/strip.animation.json',
  resourcePath = 'animations/lod/strip.bone-lod.json';
const plan = previewAnimationBoneLod(
  {
    resourcePath,
    expectedResourceHash: null,
    id: 'bone-lod:strip',
    inspection: {
      path,
      expectedSourceHash: hash(files.get(path)!),
      skeletonId: 'skeleton:chain',
      keepBoneIds: [],
      maxPositionError: 1e-10,
      sampleStepTicks: 0.25,
    },
  },
  read,
);
files.set(resourcePath, plan.content);
const lod = {
  schemaVersion: '1.0.0' as const,
  resourcePath,
  resourceHash: hash(plan.content),
  minimumDistance: 10,
};
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:strip',
  animationId: 'animation:deformation-strip',
  clipId: 'clip:exercise',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: true,
};
const host = {
  schemaVersion: '1.3.0',
  descriptorPath: null,
  sourcePath: path,
  skinId: 'skin:chain',
  state,
};
const before = JSON.stringify({ state, host, files: [...files] });
const runtime = prepareAnimationBoneLodRuntime(
  host,
  'model:analytic-strip',
  lod,
  read,
);
const restored = prepareAnimationBoneLodRuntime(
  JSON.parse(JSON.stringify(host)),
  'model:analytic-strip',
  JSON.parse(JSON.stringify(lod)),
  read,
);
function positions(skin: ReturnType<typeof runtime.sample>['skin']) {
  const vertices = new DataView(skin.vertexBytes.buffer),
    palette = new DataView(skin.paletteBytes.buffer),
    result: number[] = [];
  for (let v = 0; v < skin.vertexCount; v++)
    for (let row = 0; row < 3; row++) {
      let sum = 0;
      for (let influence = 0; influence < 8; influence++) {
        const base = v * 128 + (influence < 4 ? 64 : 96),
          slot = influence % 4;
        const weight = vertices.getFloat32(base + 16 + slot * 4, true);
        if (!weight) continue;
        const joint = vertices.getUint32(base + slot * 4, true);
        assert(joint < skin.paletteBytes.length / 64);
        for (let column = 0; column < 4; column++)
          sum +=
            weight *
            palette.getFloat32(joint * 64 + (column * 4 + row) * 4, true) *
            (column === 3
              ? 1
              : vertices.getFloat32(v * 128 + column * 4, true));
      }
      result.push(sum);
    }
  return result;
}
let maxError = 0;
const samples = [];
for (const control of [
  state,
  { ...state, playing: false, positionTick: 17 },
  { ...state, speed: { numerator: 0, denominator: 1 } },
  {
    ...state,
    speed: { numerator: 1, denominator: 2 },
    anchorTick: 5,
    positionTick: 11,
  },
]) {
  for (let tick = 5; tick <= 65; tick++) {
    const near = runtime.sample(control, tick, 9.999),
      far = runtime.sample(control, tick, 10);
    assert.equal(near.level, 'full');
    assert.equal(far.level, 'reduced');
    assert.equal(near.sourceTick, far.sourceTick);
    assert.equal(near.skin.paletteBytes.length, 128);
    assert.equal(far.skin.paletteBytes.length, 64);
    const a = positions(near.skin),
      b = positions(far.skin);
    a.forEach((v, i) => {
      maxError = Math.max(maxError, Math.abs(v - b[i]));
    });
    assert.deepEqual(restored.sample(control, tick, 10), far);
    if (control === state && [5, 30, 60].includes(tick))
      samples.push({ tick, full: near, reduced: far });
  }
}
assert(maxError < 1e-6);
const damaged = runtime.sample(state, 20, 10);
runtime.binding.minimumDistance = 1000;
damaged.skin.vertexBytes.fill(255);
damaged.skin.paletteBytes.fill(255);
assert.deepEqual(runtime.sample(state, 20, 10), restored.sample(state, 20, 10));
for (const distance of [-1, NaN, Infinity])
  assert.throws(() => runtime.sample(state, 20, distance));
assert.throws(() =>
  runtime.sample({ ...state, clipId: 'clip:missing' }, 20, 10),
);
assert.throws(() =>
  prepareAnimationBoneLodRuntime(host, 'model:wrong', lod, read),
);
assert.throws(() => parseAnimationBoneLodBinding({ ...lod, extra: true }));
assert.throws(() =>
  parseAnimationBoneLodBinding({ ...lod, minimumDistance: 0 }),
);
files.set(resourcePath, plan.content + '\n');
assert.throws(
  () => prepareAnimationBoneLodRuntime(host, 'model:analytic-strip', lod, read),
  /STALE/,
);
files.set(resourcePath, plan.content);
assert.equal(JSON.stringify({ state, host, files: [...files] }), before);
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      cases: 244,
      paletteBytes: { full: 128, reduced: 64 },
      maxError,
      sourceAndStateUnchanged: true,
      reconstructExact: true,
      resultIsolation: true,
      samples,
    },
    (_, v) => (v instanceof Uint8Array ? Array.from(v) : v),
    2,
  ),
);
console.log(
  'PASS bone LOD runtime 244 near/far samples, palette reduction, packet deformation, restoration and isolation: ' +
    root,
);
