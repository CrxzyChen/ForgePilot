import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { animationScriptResources, animationScriptMachines, animationScriptLayers } from '../studio/animation/animation-script-resources.ts';
import type { AnimationLayerBinding } from '../studio/contracts/animation-bindings.ts';
const root = resolve(process.argv[2]);
const binding: AnimationLayerBinding = JSON.parse(
  readFileSync(join(root, 'layer-binding-7.json'), 'utf8'),
);
const scene = {
  objects: [
    { components: [{ type: 'render:mesh3d', data: { animation: binding } }] },
  ],
};
const other = structuredClone(scene);
other.objects[0].components[0].data.animation.layerStack.state.instanceId =
  'animation-instance:other-script';
const documents = [scene, other];
const sources = animationScriptResources(root, documents),
  machines = animationScriptMachines(root, documents),
  layers = animationScriptLayers(root, documents);
assert.equal(Object.keys(sources).length, 1);
assert.deepEqual(machines, {});
assert.equal(Object.keys(layers).length, 1);
assert.equal(
  layers[binding.layerStack.path].stackHash,
  binding.layerStack.stackHash,
);
const before = JSON.stringify(documents);
for (const field of ['sourceHash', 'stackHash'] as const) {
  const bad = structuredClone(scene);
  bad.objects[0].components[0].data.animation.layerStack[field] = '0'.repeat(
    64,
  );
  assert.throws(() => animationScriptLayers(root, [bad]));
}
assert.equal(JSON.stringify(documents), before);
const evidence = mkdtempSync(resolve('artifacts/p49-layer-script-resources-'));
const path = join(evidence, 'fixture.json');
writeFileSync(
  path,
  JSON.stringify({
    root,
    request: { scene, scenes: { other } },
    sources,
    machines,
    layers,
  }),
);
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_resource::tests::attaches_layer_script_resources',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_LAYER_SCRIPT_RESOURCES: path },
  },
);
writeFileSync(join(evidence, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  'PASS TS/native script resource discovery: independent scenes, revision guards, full layer state admission and no writes: ' +
    evidence,
);
