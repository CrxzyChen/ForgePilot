import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadProjectNodeMeshBinding } from '../studio/animation/animation-node-project-runtime.ts';
import { parseAnimationNodeBinding } from '../studio/resource-validation/animation-node-binding-parser.js';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-node-binding-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const source = JSON.parse(read(base.info.animationPath));
const info = base.info.morphResources[0];
assert.ok(info.meshBindingId);
const binding = parseAnimationNodeBinding({
  schemaVersion: '1.5.0',
  descriptorPath: null,
  sourcePath: base.info.animationPath,
  meshBindingId: info.meshBindingId,
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:plain-face',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
});
const morph = {
  schemaVersion: '1.0.0',
  morphPath: info.path,
  morphHash: hash(read(info.path)),
  sourceHash: hash(read(binding.sourcePath)),
  modelHash: hash(read(base.info.modelPath)),
  weights: {},
};
const runtime = loadProjectNodeMeshBinding(
  root,
  binding,
  base.args.resourceId,
  morph,
);
const definition = JSON.parse(read(info.path));
const vertexId = definition.targets[0].deltas[0].vertexId;
const samples = [];
for (let tick = 0; tick <= 60; tick++) {
  const sample = runtime.sample(tick),
    p = sample.vertices.find((v) => v.id === vertexId)!.position;
  assert.ok(Math.abs(p[0]) < 1e-10);
  assert.ok(Math.abs(p[1] - (1 + tick / 60)) < 1e-10);
  samples.push({ tick, ...sample });
}
const restored = loadProjectNodeMeshBinding(
  root,
  JSON.parse(JSON.stringify(binding)),
  base.args.resourceId,
  JSON.parse(JSON.stringify(morph)),
);
assert.deepEqual(restored.sample(45), runtime.sample(45));
const targetId = definition.targets[0].id;
const overridden = loadProjectNodeMeshBinding(
  root,
  binding,
  base.args.resourceId,
  { ...morph, weights: { [targetId]: -0.5 } },
);
assert.ok(
  Math.abs(
    overridden.sample(30).vertices.find((v) => v.id === vertexId)!.position[1] -
      0.5,
  ) < 1e-10,
);
assert.throws(
  () => loadProjectNodeMeshBinding(root, binding, 'mesh:wrong', morph),
  /REFERENCE/,
);
const invalid = [
  { ...binding, skinId: 'skin:fake' },
  { ...binding, meshBindingId: 'skin:fake' },
  { ...binding, sourcePath: 'animations/../bad.animation.json' },
  {
    ...binding,
    state: { ...binding.state, speed: { numerator: 17, denominator: 1 } },
  },
  { ...binding, state: { ...binding.state, positionTick: Infinity } },
  { ...binding, descriptorPath: 'models/fake.json' },
];
for (const value of invalid)
  assert.throws(() => parseAnimationNodeBinding(value), /INVALID/);
for (const path of [
  binding.sourcePath,
  base.info.modelPath,
  info.path,
  'assets/asset-manifest.json',
]) {
  const prior = read(path);
  writeFileSync(join(root, path), prior + '\n');
  assert.throws(() => runtime.assertCurrent(), /changed|STALE/);
  writeFileSync(join(root, path), prior);
  runtime.assertCurrent();
}
// Preserve model edits: part-local expression moves into model space before node rotation.
const modelPath = base.info.modelPath,
  manifestPath = 'assets/asset-manifest.json';
const originals = new Map(
  [modelPath, manifestPath, info.path, binding.sourcePath].map((p) => [
    p,
    read(p),
  ]),
);
const model = JSON.parse(read(modelPath));
model.parts[0].transform.translation = [2, 0, 0];
const modelText = JSON.stringify(model),
  modelHash = hash(modelText);
writeFileSync(join(root, modelPath), modelText);
const manifest = JSON.parse(read(manifestPath));
manifest.assets.find(
  (a: { id: string }) => a.id === base.args.resourceId,
).source.sourceHash = modelHash;
writeFileSync(join(root, manifestPath), JSON.stringify(manifest));
definition.meshSourceHash = modelHash;
const expressionText = JSON.stringify(definition);
writeFileSync(join(root, info.path), expressionText);
source.clips[0].tracks.push({
  id: 'track:parent-motion',
  target: {
    kind: 'node',
    id: source.nodes.find(
      (n: { parentId: string | null }) => n.parentId === null,
    ).id,
  },
  path: 'translation',
  interpolation: 'LINEAR',
  keys: [
    { id: 'key:start', tick: 0, value: [0, 0, 0] },
    { id: 'key:end', tick: 60, value: [2, 0, 0] },
  ],
});
const sourceText = JSON.stringify(source);
writeFileSync(join(root, binding.sourcePath), sourceText);
const edited = loadProjectNodeMeshBinding(root, binding, base.args.resourceId, {
  ...morph,
  modelHash,
  morphHash: hash(expressionText),
  sourceHash: hash(sourceText),
});
const editedPoint = edited
  .sample(30)
  .vertices.find((v) => v.id === vertexId)!.position;
assert.ok(Math.abs(editedPoint[0] - 1) < 1e-10);
assert.ok(Math.abs(editedPoint[1] - 3.5) < 1e-10);
for (const [path, text] of originals) writeFileSync(join(root, path), text);
runtime.assertCurrent();
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      binding,
      morph,
      samples,
      invalidCases: invalid.length,
      scope:
        'Shared node-binding resource admission, fixed-tick position sampling and revision guards. Scene routing, native and actual drawing pending.',
    },
    null,
    2,
  ),
);
console.log(
  `PASS node mesh binding, 61 analytical samples, override, restore and four stale guards: ${evidence}`,
);
