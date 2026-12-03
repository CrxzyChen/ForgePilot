import { sampleAnimationCrossfade } from '../studio/animation/animation-crossfade.ts';
import { type AnimationCrossfade } from '../studio/contracts/animation-bindings.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { animationIdentity } from '../studio/engine-math/animation-math.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { createAnimationMachineState, stepAnimationMachine, sampleAnimationMachineSkin, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
const pose = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
};
const inverse = animationIdentity();
inverse[13] = -1;
const source = parseAnimationSource(
  JSON.stringify({
    schemaVersion: '1.0.0',
    animationId: 'animation:gpu-machine',
    ticksPerSecond: 60,
    nodes: [],
    skeletons: [
      {
        id: 'skeleton:arm',
        bones: [
          { id: 'bone:root', parentId: null, pose },
          {
            id: 'bone:elbow',
            parentId: 'bone:root',
            pose: { ...pose, translation: [0, 1, 0] },
          },
        ],
      },
    ],
    skins: [
      {
        id: 'skin:arm',
        skeletonId: 'skeleton:arm',
        meshResourceId: 'mesh:arm',
        meshPartId: 'part:arm',
        bindMatrix: animationIdentity(),
        bindings: [
          { boneId: 'bone:root', inverseBindMatrix: animationIdentity() },
          { boneId: 'bone:elbow', inverseBindMatrix: inverse },
        ],
        vertices: [
          {
            vertexId: 'vertex:tip',
            influences: [{ boneId: 'bone:elbow', weight: 1 }],
          },
        ],
      },
    ],
    clips: [
      {
        id: 'clip:rest',
        durationTicks: 60,
        tracks: [
          {
            id: 'track:rest',
            target: { kind: 'bone', id: 'bone:elbow' },
            path: 'rotation',
            interpolation: 'STEP',
            keys: [{ id: 'key:rest', tick: 0, value: [0, 0, 0, 1] }],
          },
        ],
      },
      {
        id: 'clip:bent',
        durationTicks: 60,
        tracks: [
          {
            id: 'track:bend',
            target: { kind: 'bone', id: 'bone:elbow' },
            path: 'rotation',
            interpolation: 'STEP',
            keys: [
              {
                id: 'key:bend',
                tick: 0,
                value: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
              },
            ],
          },
        ],
      },
    ],
  }),
);
const machine: AnimationMachine = {
  schemaVersion: '1.0.0',
  id: 'machine:arm',
  entryStateId: 'state:rest',
  parameters: [{ id: 'bend', default: false }],
  states: [
    { id: 'state:rest', clipId: 'clip:rest', loop: true },
    { id: 'state:bent', clipId: 'clip:bent', loop: true },
  ],
  transitions: [
    {
      id: 'transition:bend',
      from: 'state:rest',
      to: 'state:bent',
      priority: 0,
      durationTicks: 4,
      conditions: [{ parameterId: 'bend', operator: 'eq', value: true }],
    },
  ],
};
let state = createAnimationMachineState(
  machine,
  source,
  'animation-instance:arm',
  60,
);
const bytes = new Uint8Array(128),
  view = new DataView(bytes.buffer);
// Original analytic point (0,2,0), normal +Z, tangent +X, entirely on elbow.
[0, 2, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0].forEach((v, i) =>
  view.setFloat32(i * 4, v, true),
);
view.setUint32(64, 1, true);
view.setFloat32(80, 1, true);
const samples = [];
const cases: {
  tick: number;
  blend: AnimationCrossfade;
  expected?: ReturnType<typeof sampleAnimationCrossfade>;
  reject?: boolean;
}[] = [];
let blend: AnimationCrossfade | undefined;
for (let tick = 1; tick <= 5; tick++) {
  state = stepAnimationMachine(
    machine,
    state,
    tick,
    tick === 1 ? { bend: true } : {},
  );
  blend ??= state.transition!.blend;
  cases.push({
    tick,
    blend: structuredClone(blend),
    expected: sampleAnimationCrossfade(source, blend, tick),
  });
  const matrices = sampleAnimationMachineSkin(source, state, 'skin:arm');
  const palette = new Float32Array(
    ['bone:root', 'bone:elbow'].flatMap((id) => matrices.get(id)!),
  );
  const angle = (((tick - 1) / 4) * Math.PI) / 2;
  const expected = [-Math.sin(angle), 1 + Math.cos(angle), 0];
  samples.push({
    tick,
    vertexBytes: [...bytes],
    paletteBytes: [...new Uint8Array(palette.buffer)],
    expected: [expected],
  });
  const reopened = JSON.parse(JSON.stringify(state));
  assert.deepEqual(
    [...sampleAnimationMachineSkin(source, reopened, 'skin:arm')],
    [...matrices],
  );
}
const evidence = mkdtempSync(resolve('artifacts/p49-machine-gpu-'));
const path = join(evidence, 'packet.json');
writeFileSync(path, JSON.stringify({ samples }));
writeFileSync(join(evidence, 'source.json'), JSON.stringify(source, null, 2));
writeFileSync(join(evidence, 'machine.json'), JSON.stringify(machine, null, 2));
const result = spawnSync(
  process.execPath,
  ['scripts/check-p48-webgl-skinning.ts', path],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(evidence, 'gpu.log'), result.stdout + result.stderr);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(
  'PASS five machine-blended GPU poses against analytic elbow arc: ' + evidence,
);

for (const variant of [
  { ...blend!, durationTicks: 0 },
  {
    ...blend!,
    from: { ...blend!.from, playing: false },
    to: { ...blend!.to, speed: { numerator: 2, denominator: 1 } },
  },
]) {
  for (const tick of [1, 3, 80])
    cases.push({
      tick,
      blend: variant,
      expected: sampleAnimationCrossfade(source, variant, tick),
    });
}
cases.push(
  { tick: 0, blend: blend!, reject: true },
  {
    tick: 3,
    blend: { ...blend!, to: { ...blend!.to, simulationTicksPerSecond: 30 } },
    reject: true,
  },
);
const nativeFixture = join(evidence, 'crossfade.json');
writeFileSync(nativeFixture, JSON.stringify({ source, cases }));
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_instance::tests::matches_typescript_crossfade',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_CROSSFADE_FIXTURE: nativeFixture },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native/TypeScript crossfade parity ' +
    cases.length +
    ' cases: ' +
    evidence,
);
