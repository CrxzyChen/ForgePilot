import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { consumeAnimationLayerRootMotion } from '../studio/animation/animation-layer-root-motion.ts';
import { advanceAnimationLayerInstance, controlAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import type { AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
const root = resolve(process.argv[2]),
  request = JSON.parse(
    readFileSync(join(root, 'animationScriptTest.json'), 'utf8'),
  ).request;
const owner = request.scene.objects.find(
  (o: { components: { type: string }[] }) =>
    o.components.some((c) => c.type === 'render:mesh3d'),
);
const mesh = owner.components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  ),
  binding = mesh.data.animation,
  layer = binding.layerStack;
const source = JSON.parse(readFileSync(join(root, binding.sourcePath), 'utf8')),
  stack = request.animationLayers[layer.path].definition;
const target = {
  kind: 'bone' as const,
  id: source.skeletons[0].bones.find(
    (b: { parentId: string | null }) => b.parentId === null,
  ).id,
};
mesh.data.rootMotion = {
  schemaVersion: '1.0.0',
  sourceHash: layer.sourceHash,
  target,
};
request.animationRootMotion = {
  [binding.sourcePath]: { sourceHash: layer.sourceHash, source },
};
const transform = owner.components.find(
  (c: { type: string }) => c.type === 'core:transform3d',
).data;
assert.deepEqual(transform.rotation, { x: 0, y: 0, z: 0 });
let actor: AnimationRootMotionDelta = {
    translation: [
      transform.position.x,
      transform.position.y,
      transform.position.z,
    ],
    rotation: [0, 0, 0, 1],
  },
  state = structuredClone(layer.state);
const leafId = stack.trees[0].nodes.find(
  (n: { kind: string }) => n.kind === 'clip',
).playback.instanceId;
const positions = [];
for (let tick = 0; tick < 12; tick++) {
  if (tick > 0)
    actor = consumeAnimationLayerRootMotion(
      source,
      stack,
      state,
      target,
      actor,
      tick,
    ).actor;
  positions.push(actor.translation);
  state = advanceAnimationLayerInstance(
    source,
    stack,
    state,
    tick,
    tick === 1 ? { upper: 1 } : {},
  );
  if (tick === 3 || tick === 6)
    state = controlAnimationLayerInstance(source, stack, state, tick, {
      kind: tick === 3 ? 'pause' : 'play',
    });
  if (tick === 8 || tick === 9)
    state = controlAnimationLayerInstance(
      source,
      stack,
      state,
      tick,
      tick === 8
        ? { kind: 'seek', positionTick: 15 }
        : { kind: 'speed', numerator: 1, denominator: 2 },
      leafId,
    );
}
assert.deepEqual(positions[3], positions[6]);
const run = (input: typeof request) => {
  const child = spawnSync(resolve('target/debug/game-runtime.exe'), [], {
    input: JSON.stringify({ request: input }),
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout).result;
};
const full = run(request);
assert.equal(full.status, 'completed', JSON.stringify(full.diagnostics));
const actual = full.scene.objects.find(
  (o: { id: string }) => o.id === owner.id,
);
assert.deepEqual(
  actual.components.find((c: { id: string }) => c.id === mesh.id).data.animation
    .layerStack.state,
  state,
);
const position = actual.components.find(
  (c: { type: string }) => c.type === 'core:transform3d',
).data.position;
[position.x, position.y, position.z].forEach((v, i) =>
  assert(Math.abs(v - actor.translation[i]) < 1e-8),
);
const first = run({ ...request, ticks: 6 });
const restored = run({
  ...request,
  scene: first.scene,
  startTick: 6,
  ticks: 6,
  started: true,
  pendingLifecycle: first.pendingLifecycle,
});
assert.equal(
  restored.status,
  'completed',
  JSON.stringify(restored.diagnostics),
);
assert.deepEqual(restored.scene, full.scene);
const bad = run({
  ...request,
  scene: first.scene,
  startTick: 8,
  ticks: 1,
  started: true,
});
assert.equal(bad.status, 'failed');
assert(JSON.stringify(bad.diagnostics).includes('CHECKPOINT_MISMATCH'));
const output = mkdtempSync(resolve('artifacts/p49-layer-root-host-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'PASS', request, full, restored, positions },
    null,
    2,
  ),
);
console.log(
  'PASS layer root host parameter/pause/seek/speed ordering, restored scene and stale checkpoint rejection: ' +
    output,
);
