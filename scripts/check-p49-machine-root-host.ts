import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { consumeAnimationMachineRootMotion, type AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
import { stepAnimationMachine } from '../studio/animation/animation-state-machine.ts';
const project = resolve(process.argv[2]);
const request = JSON.parse(
  readFileSync(join(project, 'animationScriptTest.json'), 'utf8'),
).request;
const owner = request.scene.objects.find(
  (o: { components: { type: string }[] }) =>
    o.components.some((c) => c.type === 'render:mesh3d'),
);
request.scene.objects = [owner];
const mesh = owner.components.find(
  (c: { type: string }) => c.type === 'render:mesh3d',
);
const binding = mesh.data.animation;
const bytes = readFileSync(join(project, binding.sourcePath));
const source = JSON.parse(bytes.toString('utf8'));
const target = {
  kind: 'bone' as const,
  id: source.skeletons[0].bones.find(
    (b: { parentId: string | null }) => b.parentId === null,
  ).id,
};
const sourceHash = createHash('sha256').update(bytes).digest('hex');
mesh.data.rootMotion = { schemaVersion: '1.0.0', sourceHash, target };
request.animationRootMotion = { [binding.sourcePath]: { sourceHash, source } };
request.startTick = 0;
request.started = false;
request.ticks = 41;
const transform = owner.components.find(
  (c: { type: string }) => c.type === 'core:transform3d',
);
transform.data.position = { x: 0, y: 0, z: 0 };
transform.data.rotation = { x: 0, y: 0, z: 0 };
const machine = request.animationMachines[binding.machine.path].definition;
let state = structuredClone(binding.machine.checkpoint.state);
let actor: AnimationRootMotionDelta = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
};
for (let tick = 1; tick < 41; tick++) {
  actor = consumeAnimationMachineRootMotion(
    source,
    state,
    target,
    actor,
    tick,
  ).actor;
  state = stepAnimationMachine(
    machine,
    state,
    tick,
    tick === 1 ? { switch: true } : {},
  );
}
const run = (r: typeof request) => {
  const process = spawnSync(resolve('target/debug/game-runtime.exe'), [], {
    input: JSON.stringify({ request: r }),
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(process.status, 0, process.stderr);
  return JSON.parse(process.stdout).result;
};
const full = run(request);
assert.equal(full.status, 'completed', JSON.stringify(full.diagnostics));
const actual = full.scene.objects[0].components.find(
  (c: { type: string }) => c.type === 'core:transform3d',
).data.position;
['x', 'y', 'z'].forEach((key, i) =>
  assert(Math.abs(actual[key] - actor.translation[i]) < 1e-8),
);
assert.deepEqual(
  full.scene.objects[0].components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  ).data.animation.machine.checkpoint.state,
  state,
);
const part = run({ ...request, ticks: 21 });
const restored = run({
  ...request,
  scene: part.scene,
  startTick: 21,
  ticks: 20,
  started: true,
  pendingLifecycle: part.pendingLifecycle,
});
assert.equal(
  restored.status,
  'completed',
  JSON.stringify(restored.diagnostics),
);
assert.deepEqual(restored.scene, full.scene);
const stale = run({
  ...request,
  scene: part.scene,
  startTick: 23,
  ticks: 1,
  started: true,
});
assert.notEqual(stale.status, 'completed');
assert(
  JSON.stringify(stale.diagnostics).includes(
    'ANIMATION_ROOT_MOTION_CHECKPOINT_MISMATCH',
  ),
);
const output = mkdtempSync(resolve('artifacts/p49-machine-root-host-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'PASS', request, full, restored, stale, expectedActor: actor },
    null,
    2,
  ),
);
console.log(
  'PASS normal host machine root dispatch, transition ordering, split restore and stale checkpoint rejection: ' +
    output,
);
