import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationLayerStack, type AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import { parseAnimationLayerStack } from '../studio/animation/animation-layer-stack-parser.ts';
import { loadProjectAnimationRuntime } from '../studio/animation/animation-project-runtime.ts';
import { createAnimationLayerInstance, sampleAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';

const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-layer-mesh-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (path) =>
    !path.split(/[\\/]/).some((p) => p === '.git' || p === '.aigame'),
});
const source = parseAnimationSource(
  readFileSync(join(root, base.sourcePath), 'utf8'),
);
const skin = source.skins.find((s) => s.id === base.skinId)!;
const descriptorPath =
  'models/imports/' +
  String(
    readdirSync(join(root, 'models/imports'), { recursive: true }).find((p) =>
      String(p).endsWith('animation.import.json'),
    ),
  ).replaceAll('\\', '/');
const loaded = loadProjectAnimationRuntime(
  root,
  {
    descriptorPath,
    expectedDescriptorHash: createHash('sha256')
      .update(readFileSync(join(root, descriptorPath)))
      .digest('hex'),
    sourcePath: base.sourcePath,
    expectedSourceHash: base.sourceHash,
  },
  resolve('target/debug/ai-game-player.exe'),
);
const skeleton = source.skeletons.find((s) => s.id === skin.skeletonId)!;
const stack: AnimationLayerStack = {
  schemaVersion: '1.0.0',
  id: 'layer-stack:mesh-test',
  baseTreeId: 'tree:base',
  trees: ['base', 'upper'].map((name, index) => ({
    schemaVersion: '1.0.0',
    id: 'tree:' + name,
    rootId: 'tree-node:clip',
    nodes: [
      {
        id: 'tree-node:clip',
        kind: 'clip',
        playback: {
          schemaVersion: '1.0.0',
          instanceId: 'animation-instance:' + name,
          animationId: source.animationId,
          clipId: source.clips[0].id,
          simulationTicksPerSecond: 60,
          anchorTick: 0,
          positionTick: index * 30,
          speed: { numerator: 1, denominator: 1 },
          playing: true,
          loop: true,
        },
      },
    ],
  })),
  layers: [
    {
      id: 'layer:upper',
      treeId: 'tree:upper',
      mode: 'override',
      weight: { parameterId: 'upper' },
      mask: [{ id: skeleton.bones.at(-1)!.id, kind: 'bone', weight: 1 }],
    },
  ],
};
parseAnimationLayerStack(JSON.stringify(stack), source);
mkdirSync(join(root, 'animations/layers'), { recursive: true });
const additive = structuredClone(stack);
additive.layers = [
  { ...stack.layers[0], mode: 'additive', referenceTreeId: null },
];
const ordered = structuredClone(stack);
ordered.layers.push({
  ...stack.layers[0],
  id: 'layer:recoil',
  mode: 'additive',
  referenceTreeId: 'tree:base',
});
const cases = [stack, additive, ordered].flatMap((definition, index) => {
  const stackPath = `animations/layers/mesh-${index}.layers.json`;
  const text = JSON.stringify(definition);
  parseAnimationLayerStack(text, source);
  writeFileSync(join(root, stackPath), text);
  const stackHash = createHash('sha256').update(text).digest('hex');
  return [0, 8, 30, 60, 73].flatMap((tick) =>
    [0, 0.5, 1].map((upper) => {
      const state = createAnimationLayerInstance(
        source,
        definition,
        'animation-instance:mesh-object',
        { upper },
        tick,
      );
      const sampled = sampleAnimationLayerStack(source, definition, tick, {
        upper,
      });
      assert.deepEqual(
        sampleAnimationLayerInstance(source, definition, state),
        sampled,
      );
      const packed = loaded.runtime
        .sampleLayer(definition, state)
        .skins.find((s) => s.skinId === skin.id)!;
      const palette = sampled.palettes.find((s) => s.skinId === skin.id)!;
      const orderedBones = [...palette.bones].sort((a, b) =>
        a.boneId.localeCompare(b.boneId),
      );
      const view = new DataView(
        packed.paletteBytes.buffer,
        packed.paletteBytes.byteOffset,
        packed.paletteBytes.byteLength,
      );
      assert.equal(view.byteLength, orderedBones.length * 64);
      orderedBones.forEach((bone, i) =>
        bone.matrix.forEach((value, j) =>
          assert.equal(
            view.getFloat32(i * 64 + j * 4, true),
            Math.fround(value),
          ),
        ),
      );
      return {
        tick,
        state,
        stackPath,
        stackHash,
        parameters: { upper },
        palette: Object.fromEntries(
          sampled.palettes
            .find((p) => p.skinId === skin.id)!
            .bones.map((b) => [b.boneId, b.matrix]),
        ),
      };
    }),
  );
});
assert.notDeepEqual(
  cases[0].palette,
  cases[2].palette,
  'Layer weight must visibly change the skin palette',
);
const fixture = join(evidence, 'fixture.json');
writeFileSync(fixture, JSON.stringify({ ...base, root, skin, cases }));
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_layer_resource::tests::binds_published_layer_mesh',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_LAYER_MESH_FIXTURE: fixture },
  },
);
writeFileSync(join(evidence, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  'PASS published layer mesh, GPU vertices and 45 cross-language palettes: ' +
    evidence,
);
