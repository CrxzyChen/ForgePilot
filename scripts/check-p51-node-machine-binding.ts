import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { loadProjectNodeMachineBinding } from '../studio/animation/animation-node-machine-project-runtime.ts';
import { loadProjectNodeMeshBinding } from '../studio/animation/animation-node-project-runtime.ts';
import { createAnimationMachineState, stepAnimationMachine, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
import { parseAnimationNodeMachineBinding } from '../studio/resource-validation/animation-node-machine-binding-parser.js';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-node-machine-binding-'));
const root = join(output, 'project');
cpSync(fixture.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.git' || s === '.aigame'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const mesh = JSON.parse(
  read('scenes/main.game.json'),
).objects[0].components.find(
  (c: { type: string }) => c.type === 'render:mesh3d',
).data;
const source = JSON.parse(read(mesh.animation.sourcePath));
const machine: AnimationMachine = {
  schemaVersion: '1.0.0',
  id: 'machine:node',
  entryStateId: 'state:a',
  parameters: [{ id: 'next', default: false }],
  states: [
    { id: 'state:a', clipId: source.clips[0].id, loop: false },
    { id: 'state:b', clipId: source.clips[0].id, loop: false },
  ],
  transitions: [
    {
      id: 'transition:next',
      from: 'state:a',
      to: 'state:b',
      priority: 0,
      durationTicks: 20,
      conditions: [{ parameterId: 'next', operator: 'eq', value: true }],
    },
  ],
};
const path = 'animations/machines/node.machine.json';
mkdirSync(join(root, 'animations/machines'), { recursive: true });
writeFileSync(join(root, path), JSON.stringify(machine));
let state = createAnimationMachineState(
  machine,
  source,
  'animation-instance:node-machine',
  60,
);
for (let t = 1; t <= 20; t++)
  state = stepAnimationMachine(machine, state, t, { next: t >= 10 });
const binding = parseAnimationNodeMachineBinding({
  schemaVersion: '1.7.0',
  descriptorPath: null,
  sourcePath: mesh.animation.sourcePath,
  meshBindingId: mesh.animation.meshBindingId,
  machine: {
    path,
    sourceHash: hash(read(mesh.animation.sourcePath)),
    machineHash: hash(read(path)),
    state,
  },
});
const runtime = loadProjectNodeMachineBinding(
  root,
  binding,
  mesh.mesh,
  mesh.morph,
);
const sampled = runtime.sample(20);
const endpoints = [20, 10].map((positionTick) =>
  loadProjectNodeMeshBinding(
    root,
    {
      ...mesh.animation,
      state: { ...mesh.animation.state, playing: false, positionTick },
    },
    mesh.mesh,
    mesh.morph,
  ).sample(0),
);
for (const v of sampled.vertices) {
  const a = endpoints[0].vertices.find((p) => p.id === v.id)!.position;
  const b = endpoints[1].vertices.find((p) => p.id === v.id)!.position;
  v.position.forEach((n, i) => assert(Math.abs(n - (a[i] + b[i]) / 2) < 1e-9));
}
assert.deepEqual(
  loadProjectNodeMachineBinding(
    root,
    JSON.parse(JSON.stringify(binding)),
    mesh.mesh,
    mesh.morph,
  ).sample(20),
  sampled,
);
runtime.state.playback.positionTick = 999;
runtime.definition.states.length = 0;
runtime.binding.machine.state.tick = 999;
assert.deepEqual(runtime.sample(20), sampled);
assert.throws(() => runtime.sample(21), /CHECKPOINT_TICK/);
assert.throws(
  () => loadProjectNodeMachineBinding(root, binding, 'mesh:wrong', mesh.morph),
  /REFERENCE/,
);
const invalid = structuredClone(binding);
invalid.machine.state.transition!.blend.durationTicks = 99;
assert.throws(() =>
  loadProjectNodeMachineBinding(root, invalid, mesh.mesh, mesh.morph),
);
assert.throws(() =>
  parseAnimationNodeMachineBinding({ ...binding, skinId: 'skin:fake' }),
);
assert.throws(() =>
  parseAnimationNodeMachineBinding({
    ...binding,
    machine: {
      ...binding.machine,
      path: 'animations/machines/../node.machine.json',
    },
  }),
);
const guards = [];
for (const guard of runtime.guards) {
  const old = read(guard.path);
  try {
    writeFileSync(join(root, guard.path), old + ' ');
    assert.throws(() => runtime.assertCurrent());
    guards.push(guard.path);
  } finally {
    writeFileSync(join(root, guard.path), old);
  }
}
runtime.assertCurrent();
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      binding,
      midpointExact: true,
      metadataIsolated: true,
      guards,
    },
    null,
    2,
  ),
);
console.log('PASS node machine resource closure: ' + output);
