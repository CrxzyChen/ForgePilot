import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { AnimationRuntime } from '../studio/animation/animation-runtime.ts';
import { loadProjectAnimationBinding, loadProjectAnimationRuntime } from '../studio/animation/animation-project-runtime.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const root = resolve(input.root),
  sourcePath = input.sourcePath;
const descriptorPath = `models/imports/animation-${sourcePath.slice('animations/'.length, 'animations/'.length + 32)}/animation.import.json`;
const hash = (path: string) =>
  createHash('sha256')
    .update(readFileSync(join(root, path)))
    .digest('hex');
const loaded = loadProjectAnimationRuntime(
  root,
  {
    sourcePath,
    descriptorPath,
    expectedSourceHash: hash(sourcePath),
    expectedDescriptorHash: hash(descriptorPath),
  },
  resolve('target/debug/ai-game-player.exe'),
);
const authoredProject = loadProjectAnimationRuntime(
  root,
  { sourcePath, expectedSourceHash: hash(sourcePath) },
  resolve('target/debug/ai-game-player.exe'),
);
assert(!authoredProject.guards.some((g) => g.path.includes('/imports/')));
authoredProject.assertCurrent();
assert.throws(() =>
  loadProjectAnimationRuntime(root, {
    sourcePath,
    expectedSourceHash: hash(sourcePath),
    descriptorPath,
  }),
);
assert.throws(() =>
  loadProjectAnimationRuntime(root, {
    sourcePath,
    expectedSourceHash: hash(sourcePath),
    descriptorPath,
    expectedDescriptorHash: '0'.repeat(64),
  }),
);
const models = new Map(
  loaded.modelDependencies.map((d) => [
    d.resourceId,
    readFileSync(join(root, d.sourcePath), 'utf8'),
  ]),
);
const source = JSON.parse(JSON.stringify(loaded.source)) as AnimationSource;
const authored = new AnimationRuntime(null, { source, models });
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:authored-check',
  animationId: source.animationId,
  clipId: source.clips[0].id,
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: true,
};
for (const runtime of [authored, loaded.runtime, authoredProject.runtime])
  runtime.add(state);
for (const tick of [0, 15, 30, 60, 75])
  assert.deepEqual(
    authored.sample(state.instanceId, tick),
    loaded.runtime.sample(state.instanceId, tick),
  );
for (const runtime of [authored, loaded.runtime, authoredProject.runtime])
  runtime.control(state.instanceId, 16, { kind: 'pause' });
assert.deepEqual(
  authored.sample(state.instanceId, 30),
  loaded.runtime.sample(state.instanceId, 30),
);
assert.deepEqual(
  authoredProject.runtime.sample(state.instanceId, 30),
  authored.sample(state.instanceId, 30),
);
const binding = {
  schemaVersion: '1.3.0',
  descriptorPath: null,
  sourcePath,
  skinId: loaded.source.skins[0].id,
  state,
};
const meshId = loaded.source.skins[0].meshResourceId;
const bound = loadProjectAnimationBinding(
  root,
  binding,
  meshId,
  resolve('target/debug/ai-game-player.exe'),
);
const legacy = loadProjectAnimationBinding(
  root,
  { ...binding, schemaVersion: '1.0.0', descriptorPath },
  meshId,
  resolve('target/debug/ai-game-player.exe'),
);
assert.deepEqual(bound.sample(15), legacy.sample(15));
assert(!bound.guards.some((g) => g.path.includes('/imports/')));
for (const invalid of [
  { ...binding, descriptorPath },
  { ...binding, descriptorPath: undefined },
  { ...binding, schemaVersion: '1.0.0' },
  { ...binding, schemaVersion: '1.1.0' },
  { ...binding, machine: {} },
])
  assert.throws(() => loadProjectAnimationBinding(root, invalid, meshId));
assert.throws(() =>
  loadProjectAnimationBinding(root, binding, 'mesh:unrelated'),
);
const saved = authored.snapshot();
const reopened = new AnimationRuntime(null, {
  source: JSON.parse(JSON.stringify(source)),
  models: new Map(models),
});
for (const entry of saved) reopened.add(entry);
assert.deepEqual(
  reopened.sample(state.instanceId, 61),
  authored.sample(state.instanceId, 61),
);
const baseline = authored.sample(state.instanceId, 61);
source.clips.length = 0;
models.clear();
assert.deepEqual(
  authored.sample(state.instanceId, 61),
  baseline,
  'Caller mutation changed prepared runtime',
);
assert.throws(() => new AnimationRuntime(null));
assert.throws(
  () =>
    new AnimationRuntime(null, { source: loaded.source, models: new Map() }),
);
const evidence = mkdtempSync(resolve('artifacts/p50-authored-runtime-'));
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      sourcePath,
      checks: [
        'explicit authored binding equals legacy binding; invalid versions, descriptor modes and mesh rejected',
        'five fixed ticks equal imported runtime packets',
        'pause equal',
        'serialized instance restore equal',
        'caller mutation isolated',
        'missing source/models rejected',
      ],
    },
    null,
    2,
  ),
);
console.log(
  'PASS authored source runtime without import snapshot: ' + evidence,
);
