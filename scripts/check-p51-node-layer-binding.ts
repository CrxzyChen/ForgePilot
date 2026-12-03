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
import { loadProjectNodeLayerBinding } from '../studio/animation/animation-node-layer-project-runtime.ts';
import { loadProjectNodeMeshBinding } from '../studio/animation/animation-node-project-runtime.ts';
import { createAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import type { AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import { parseAnimationNodeLayerBinding } from '../studio/resource-validation/animation-node-layer-binding-parser.js';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-node-layer-binding-')),
  root = join(evidence, 'project');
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
const leaf = (name: string, tick: number) => ({
  schemaVersion: '1.0.0' as const,
  id: 'tree:' + name,
  rootId: 'blend:' + name,
  nodes: [
    {
      id: 'blend:' + name,
      kind: 'clip' as const,
      playback: {
        ...mesh.animation.state,
        instanceId: 'animation-instance:' + name,
        playing: false,
        positionTick: tick,
      },
    },
  ],
});
const stack: AnimationLayerStack = {
  schemaVersion: '1.0.0',
  id: 'layer-stack:node',
  baseTreeId: 'tree:rest',
  trees: [leaf('rest', 0), leaf('full', 60)],
  layers: [
    {
      id: 'layer:face',
      treeId: 'tree:full',
      weight: { parameterId: 'amount' },
      mask: null,
      mode: 'override',
    },
  ],
};
const stackPath = 'animations/layers/node.layers.json';
mkdirSync(join(root, 'animations/layers'), { recursive: true });
writeFileSync(join(root, stackPath), JSON.stringify(stack));
const binding = parseAnimationNodeLayerBinding({
  schemaVersion: '1.6.0',
  descriptorPath: null,
  sourcePath: mesh.animation.sourcePath,
  meshBindingId: mesh.animation.meshBindingId,
  layerStack: {
    path: stackPath,
    sourceHash: hash(read(mesh.animation.sourcePath)),
    stackHash: hash(read(stackPath)),
    state: createAnimationLayerInstance(
      source,
      stack,
      'animation-instance:node-layer',
      { amount: 0.5 },
    ),
  },
});
const endpoints = [0, 60].map((positionTick) =>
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
const values = [];
for (const amount of [0, 0.25, 0.5, 0.75, 1]) {
  const candidate = structuredClone(binding);
  candidate.layerStack.state.parameters.amount = amount;
  const runtime = loadProjectNodeLayerBinding(
      root,
      candidate,
      mesh.mesh,
      mesh.morph,
    ),
    sample = runtime.sample(0);
  for (const v of sample.vertices) {
    const a = endpoints[0].vertices.find((p) => p.id === v.id)!.position,
      b = endpoints[1].vertices.find((p) => p.id === v.id)!.position;
    v.position.forEach((n, i) =>
      assert(Math.abs(n - (a[i] + amount * (b[i] - a[i]))) < 1e-9),
    );
  }
  assert.deepEqual(
    loadProjectNodeLayerBinding(
      root,
      JSON.parse(JSON.stringify(candidate)),
      mesh.mesh,
      mesh.morph,
    ).sample(0),
    sample,
  );
  runtime.state.parameters.amount = 99;
  runtime.definition.layers.length = 0;
  assert.deepEqual(
    runtime.sample(0),
    sample,
    'Returned metadata must not mutate sampling',
  );
  assert.throws(() => runtime.sample(1), /CHECKPOINT_TICK/);
  values.push({ amount, sample });
}
assert.throws(
  () => loadProjectNodeLayerBinding(root, binding, 'mesh:wrong', mesh.morph),
  /REFERENCE/,
);
assert.throws(
  () =>
    parseAnimationNodeLayerBinding({ ...binding, state: mesh.animation.state }),
  /INVALID/,
);
assert.throws(
  () =>
    parseAnimationNodeLayerBinding({
      ...binding,
      sourcePath: 'animations/../escape.animation.json',
    }),
  /INVALID/,
);
const malformed = structuredClone(binding);
delete malformed.layerStack.state.playbacks['animation-instance:full'];
assert.throws(() =>
  loadProjectNodeLayerBinding(root, malformed, mesh.mesh, mesh.morph),
);
const guarded = loadProjectNodeLayerBinding(
  root,
  binding,
  mesh.mesh,
  mesh.morph,
);
for (const path of [
  stackPath,
  mesh.animation.sourcePath,
  mesh.morph.morphPath,
  guarded.dependency.sourcePath,
  'assets/asset-manifest.json',
]) {
  const original = read(path);
  writeFileSync(join(root, path), original + '\n');
  assert.throws(() => guarded.assertCurrent(), 'Stale ' + path);
  writeFileSync(join(root, path), original);
  guarded.assertCurrent();
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      binding,
      values,
      staleGuards: 5,
      metadataIsolated: true,
      jsonRestoreExact: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS node layer closure, blend endpoints, stale guards and restore: ' +
    evidence,
);
