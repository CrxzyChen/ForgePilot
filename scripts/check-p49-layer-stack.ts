import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationLayerStack } from '../studio/animation/animation-layer-stack-parser.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';
import { sampleAnimationLayerStack, type AnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import { animationIdentity, invertAnimationMatrix, animationWorldMatrices, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
const bones: AnimationSource['nodes'] = [
  {
    id: 'bone:pelvis',
    parentId: null,
    pose: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
  },
  {
    id: 'bone:arm',
    parentId: 'bone:pelvis',
    pose: { translation: [0, 1, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
  },
];
const world = animationWorldMatrices(bones);
const source: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:layered',
  ticksPerSecond: 60,
  nodes: [],
  skeletons: [{ id: 'skeleton:body', bones }],
  skins: [
    {
      id: 'skin:body',
      skeletonId: 'skeleton:body',
      meshResourceId: 'mesh:body',
      meshPartId: 'part:body',
      bindMatrix: animationIdentity(),
      bindings: bones.map((b) => ({
        boneId: b.id,
        inverseBindMatrix: invertAnimationMatrix(world.get(b.id)!),
      })),
      vertices: [
        {
          vertexId: 'vertex:hand',
          influences: [{ boneId: 'bone:arm', weight: 1 }],
        },
      ],
    },
  ],
  clips: [
    {
      id: 'clip:walk',
      durationTicks: 60,
      tracks: [
        {
          id: 'track:move',
          target: { kind: 'bone', id: 'bone:pelvis' },
          path: 'translation',
          interpolation: 'LINEAR',
          keys: [
            { id: 'key:move0', tick: 0, value: [0, 0, 0] },
            { id: 'key:move60', tick: 60, value: [6, 0, 0] },
          ],
        },
      ],
    },
    {
      id: 'clip:aim',
      durationTicks: 60,
      tracks: [
        {
          id: 'track:aim',
          target: { kind: 'bone', id: 'bone:arm' },
          path: 'rotation',
          interpolation: 'STEP',
          keys: [
            {
              id: 'key:aim',
              tick: 0,
              value: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
            },
          ],
        },
      ],
    },
  ],
};
const trees: AnimationLayerStack['trees'] = source.clips.map((clip, i) => ({
  schemaVersion: '1.0.0',
  id: 'tree:' + i,
  rootId: 'tree-node:clip',
  nodes: [
    {
      id: 'tree-node:clip',
      kind: 'clip',
      playback: {
        schemaVersion: '1.0.0',
        instanceId: 'animation-instance:' + i,
        animationId: source.animationId,
        clipId: clip.id,
        simulationTicksPerSecond: 60,
        anchorTick: 0,
        positionTick: 0,
        speed: { numerator: 1, denominator: 1 },
        playing: true,
        loop: true,
      },
    },
  ],
}));
const stack: AnimationLayerStack = {
  schemaVersion: '1.0.0',
  id: 'layer-stack:body',
  baseTreeId: 'tree:0',
  trees,
  layers: [
    {
      id: 'layer:aim',
      treeId: 'tree:1',
      mode: 'override',
      weight: { parameterId: 'aim' },
      mask: [{ id: 'bone:arm', kind: 'bone', weight: 1 }],
    },
  ],
};
const initial = JSON.stringify({ source, stack });
const result = sampleAnimationLayerStack(source, stack, 30, { aim: 0.5 });
assert.deepEqual(result.poses[0].pose.translation, [3, 0, 0]);
const hand = transformAnimationPoint(
  result.palettes[0].bones.find((b) => b.boneId === 'bone:arm')!.matrix,
  [0, 2, 0],
);
assert(Math.abs(hand[0] - (3 - Math.SQRT1_2)) < 1e-12);
assert(Math.abs(hand[1] - (1 + Math.SQRT1_2)) < 1e-12);
const additive = structuredClone(stack);
additive.layers = [
  { ...stack.layers[0], mode: 'additive', referenceTreeId: null },
];
assert.deepEqual(
  sampleAnimationLayerStack(source, additive, 30, { aim: 0.5 }),
  result,
);
const recovered = sampleAnimationLayerStack(
  source,
  JSON.parse(JSON.stringify(stack)),
  30,
  { aim: 0.5 },
);
assert.deepEqual(recovered, result);
assert.equal(JSON.stringify({ source, stack }), initial);
const off = sampleAnimationLayerStack(source, stack, 30, { aim: 0 });
assert.deepEqual(
  transformAnimationPoint(off.palettes[0].bones[1].matrix, [0, 2, 0]),
  [3, 2, 0],
);
assert.throws(() => sampleAnimationLayerStack(source, stack, 30, {}));
assert.throws(() => sampleAnimationLayerStack(source, stack, 30, { aim: 2 }));
const bad = structuredClone(stack);
bad.baseTreeId = 'tree:missing';
assert.throws(() => sampleAnimationLayerStack(source, bad, 0, { aim: 0 }));
const clock = structuredClone(stack);
if (clock.trees[1].nodes[0].kind === 'clip')
  clock.trees[1].nodes[0].playback.simulationTicksPerSecond = 30;
assert.throws(() => sampleAnimationLayerStack(source, clock, 0, { aim: 0 }));
console.log(
  'PASS unified tree/layer sampling: moving pelvis with isolated weighted arm, additive rest reference, hierarchical skin palette, restore and parameter/clock/reference rejection',
);

assert.deepEqual(
  parseAnimationLayerStack(JSON.stringify(stack), source),
  stack,
);
assert.deepEqual(
  parseAnimationLayerStack(JSON.stringify(additive), source),
  additive,
);
const invalid: [string, (stack: AnimationLayerStack) => void][] = [
  [
    '/unknown',
    (s) => {
      Object.assign(s, { unknown: true });
    },
  ],
  [
    '/baseTreeId',
    (s) => {
      s.baseTreeId = 'tree:missing';
    },
  ],
  [
    '/trees/1/id',
    (s) => {
      s.trees[1].id = s.trees[0].id;
    },
  ],
  [
    '/trees/1/nodes/0/playback/instanceId',
    (s) => {
      const a = s.trees[0].nodes[0],
        b = s.trees[1].nodes[0];
      if (a.kind === 'clip' && b.kind === 'clip')
        b.playback.instanceId = a.playback.instanceId;
    },
  ],
  [
    '/trees/1/nodes/0/playback/simulationTicksPerSecond',
    (s) => {
      const b = s.trees[1].nodes[0];
      if (b.kind === 'clip') b.playback.simulationTicksPerSecond = 30;
    },
  ],
  [
    '/layers/0/treeId',
    (s) => {
      s.layers[0].treeId = 'tree:missing';
    },
  ],
  [
    '/layers/0/referenceTreeId',
    (s) => {
      s.layers[0] = {
        ...s.layers[0],
        mode: 'additive',
        referenceTreeId: 'tree:missing',
      };
    },
  ],
  [
    '/layers/0/mask/0/id',
    (s) => {
      s.layers[0].mask = [{ id: 'bone:missing', kind: 'bone', weight: 1 }];
    },
  ],
  [
    '/layers/0/mask/1/id',
    (s) => {
      s.layers[0].mask = [
        { id: 'bone:arm', kind: 'bone', weight: 1 },
        { id: 'bone:arm', kind: 'bone', weight: 0.5 },
      ];
    },
  ],
  [
    '/layers/1/id',
    (s) => {
      s.layers.push(structuredClone(s.layers[0]));
    },
  ],
];
for (const [path, mutate] of invalid) {
  const bad = structuredClone(stack);
  mutate(bad);
  assert.throws(
    () => parseAnimationLayerStack(JSON.stringify(bad), source),
    (error) =>
      error instanceof AnimationSourceError &&
      error.diagnostics.some((d) => d.path === path),
    path,
  );
}
assert.throws(
  () => parseAnimationLayerStack(' '.repeat(4 * 1024 * 1024 + 1), source),
  /4 MiB/,
);
console.log(
  'PASS layer stack schema: nested tree admission, ten field-level errors and byte budget',
);

const evidence = mkdtempSync(resolve('artifacts/p49-layer-stack-mcp-'));
const referenced = structuredClone(stack);
referenced.layers.push({
  ...additive.layers[0],
  id: 'layer:recoil',
  mode: 'additive',
  referenceTreeId: 'tree:0',
});
const nested = structuredClone(referenced);
nested.trees.push({
  schemaVersion: '1.0.0',
  id: 'tree:nested',
  rootId: 'tree-node:blend',
  nodes: [
    ...trees.map((tree, i) => {
      const node = structuredClone(tree.nodes[0]);
      assert(node.kind === 'clip');
      node.id = 'tree-node:nested-' + i;
      node.playback.instanceId = 'animation-instance:nested-' + i;
      return node;
    }),
    {
      id: 'tree-node:blend',
      kind: 'blend1d',
      parameterId: 'aim',
      children: [
        { threshold: 0, nodeId: 'tree-node:nested-0' },
        { threshold: 1, nodeId: 'tree-node:nested-1' },
      ],
    },
  ],
});
nested.baseTreeId = 'tree:nested';
const nativeCases = [stack, additive, referenced, nested].flatMap((s) =>
  [0, 30, 60, 73, 10000].flatMap((tick) =>
    [0, 0.5, 1].map((aim) => ({
      stack: s,
      tick,
      parameters: { aim },
      expected: sampleAnimationLayerStack(source, s, tick, { aim }).poses,
    })),
  ),
);
const nativeInvalid = invalid.map(([, mutate]) => {
  const s = structuredClone(stack);
  mutate(s);
  return s;
});
nativeInvalid.push(bad, clock);
const nativePath = join(evidence, 'native.json');
writeFileSync(
  nativePath,
  JSON.stringify({
    source,
    rest: bones.map((b) => ({ id: b.id, kind: 'bone', pose: b.pose })),
    cases: nativeCases,
    invalid: nativeInvalid,
  }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_layer_stack::tests::matches_typescript_stack',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_LAYER_STACK_FIXTURE: nativePath },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  `PASS native layer stack: ${nativeCases.length} source-sampled cases and invalid definitions: ${evidence}`,
);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Layer stack sampling',
  preset: 'empty-3d',
  initializeGit: false,
});
mkdirSync(join(project.root, 'animations/layers'), { recursive: true });
const sourceText = JSON.stringify(source),
  stackText = JSON.stringify(stack),
  hash = (text: string) => createHash('sha256').update(text).digest('hex');
const args = {
  path: 'animations/layered.animation.json',
  expectedSourceHash: hash(sourceText),
  stackPath: 'animations/layers/body.layers.json',
  expectedStackHash: hash(stackText),
  simulationTick: 30,
  parameters: { aim: 0.5 },
};
writeFileSync(join(project.root, args.path), sourceText);
writeFileSync(join(project.root, args.stackPath), stackText);
const sampled = callImportMcp<ReturnType<typeof sampleAnimationLayerStack>>(
  project.root,
  'animation.layer_stack.sample',
  args,
);
assert.deepEqual(sampled.poses, result.poses);
assert.deepEqual(sampled.palettes, result.palettes);
for (const invalid of [
  { ...args, expectedStackHash: '0'.repeat(64) },
  { ...args, expectedSourceHash: '0'.repeat(64) },
  { ...args, stackPath: '../outside.layers.json' },
  { ...args, parameters: {} },
  { ...args, parameters: { aim: 2 } },
])
  callImportMcp(project.root, 'animation.layer_stack.sample', invalid, {
    expectError: true,
  });
assert.equal(readFileSync(join(project.root, args.path), 'utf8'), sourceText);
assert.equal(
  readFileSync(join(project.root, args.stackPath), 'utf8'),
  stackText,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      sampled,
      checks: [
        'real MCP matches analytic pose and palette',
        'stale source/stack rejected',
        'traversal rejected',
        'missing/out-of-range weight rejected',
        'source/stack unchanged',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS real layer stack MCP: ' + evidence);

const edited = structuredClone(stack);
edited.layers[0].weight = 0.25;
const previewArgs = {
  path: args.path,
  expectedSourceHash: args.expectedSourceHash,
  stackPath: args.stackPath,
  expectedStackHash: args.expectedStackHash,
  stack: edited,
};
type Preview = {
  operations: { command: string; input: Record<string, unknown> }[];
};
type Proposal = { id: string; proposalHash: string };
const preview = callImportMcp<Preview>(
  project.root,
  'animation.layer_stack.preview',
  previewArgs,
);
assert.equal(
  readFileSync(join(project.root, args.stackPath), 'utf8'),
  stackText,
);
const propose = () =>
  callImportMcp<Proposal>(project.root, 'change.propose', {
    summary: 'Test verified layer stack update',
    operations: preview.operations,
  });
const stale = propose();
writeFileSync(join(project.root, args.path), sourceText + '\n');
callImportMcp(
  project.root,
  'change.apply',
  { id: stale.id, proposalHash: stale.proposalHash },
  { expectError: true },
);
assert.equal(
  readFileSync(join(project.root, args.stackPath), 'utf8'),
  stackText,
);
writeFileSync(join(project.root, args.path), sourceText);
const fresh = propose();
callImportMcp(project.root, 'change.apply', {
  id: fresh.id,
  proposalHash: fresh.proposalHash,
});
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, args.stackPath), 'utf8')),
  edited,
);
const inverse = callImportMcp<Proposal>(
  project.root,
  'change.propose_rollback',
  {
    id: fresh.id,
    expectedProposalHash: fresh.proposalHash,
    summary: 'Restore original layered source',
  },
);
callImportMcp(project.root, 'change.apply', {
  id: inverse.id,
  proposalHash: inverse.proposalHash,
});
assert.equal(
  readFileSync(join(project.root, args.stackPath), 'utf8'),
  stackText,
);
const newPath = 'animations/layers/created.layers.json';
const createPreview = callImportMcp<Preview>(
  project.root,
  'animation.layer_stack.preview',
  { ...previewArgs, stackPath: newPath, expectedStackHash: null },
);
const creation = callImportMcp<Proposal>(project.root, 'change.propose', {
  summary: 'Create layered source fixture',
  operations: createPreview.operations,
});
callImportMcp(project.root, 'change.apply', {
  id: creation.id,
  proposalHash: creation.proposalHash,
});
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, newPath), 'utf8')),
  edited,
);
writeFileSync(
  join(evidence, 'authoring.json'),
  JSON.stringify(
    {
      fresh,
      inverse,
      creation,
      checks: [
        'preview no write',
        'stale source apply rejected',
        'fresh native apply',
        'inverse rollback exact',
        'new stack create',
      ],
    },
    null,
    2,
  ),
);
console.log(
  'PASS real layer preview, native apply, stale source rejection, inverse rollback and creation: ' +
    evidence,
);
