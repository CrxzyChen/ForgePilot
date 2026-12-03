import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationBlendTree } from '../studio/animation/animation-blend-tree-parser.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';
import { sampleAnimationBlendTree, type AnimationBlendTree } from '../studio/animation/animation-blend-tree.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
const source: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:tree',
  ticksPerSecond: 60,
  nodes: [
    {
      id: 'node:root',
      parentId: null,
      pose: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
  skeletons: [],
  skins: [],
  clips: [0, 10, 30].map((x, i) => ({
    id: 'clip:' + i,
    durationTicks: 60,
    tracks: [
      {
        id: 'track:' + i,
        target: { kind: 'node', id: 'node:root' },
        path: 'translation',
        interpolation: 'LINEAR',
        keys: [
          { id: 'key:' + i + 'a', tick: 0, value: [x, 0, 0] },
          { id: 'key:' + i + 'b', tick: 60, value: [x + 60, 0, 0] },
        ],
      },
    ],
  })),
};
const leaves: AnimationBlendTree['nodes'] = source.clips.map((clip, i) => ({
  id: 'tree-node:clip' + i,
  kind: 'clip',
  playback: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:leaf' + i,
    animationId: source.animationId,
    clipId: clip.id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: true,
  },
}));
const tree: AnimationBlendTree = {
  schemaVersion: '1.0.0',
  id: 'blend-tree:locomotion',
  rootId: 'tree-node:root',
  nodes: [
    ...leaves,
    {
      id: 'tree-node:walk',
      kind: 'blend1d',
      parameterId: 'speed',
      children: [
        { threshold: 0, nodeId: 'tree-node:clip0' },
        { threshold: 1, nodeId: 'tree-node:clip1' },
      ],
    },
    {
      id: 'tree-node:root',
      kind: 'blend1d',
      parameterId: 'sprint',
      children: [
        { threshold: 0, nodeId: 'tree-node:walk' },
        { threshold: 1, nodeId: 'tree-node:clip2' },
      ],
    },
  ],
};
const x = (speed: number, sprint: number, tick = 0) =>
  sampleAnimationBlendTree(source, tree, tick, { speed, sprint })[0].pose
    .translation[0];
assert.equal(x(0.5, 0.5), 17.5);
assert.equal(x(-2, 0), 0);
assert.equal(x(4, 0), 10);
assert.equal(x(0, 5), 30);
assert.equal(x(0.5, 0.5, 7), 24.5);
const reordered = structuredClone(tree);
reordered.nodes.reverse();
for (const n of reordered.nodes) if (n.kind === 'blend1d') n.children.reverse();
assert.deepEqual(
  sampleAnimationBlendTree(source, reordered, 7, { speed: 0.5, sprint: 0.5 }),
  sampleAnimationBlendTree(source, JSON.parse(JSON.stringify(tree)), 7, {
    speed: 0.5,
    sprint: 0.5,
  }),
);
const frozen = JSON.stringify(tree);
x(0.2, 0.3, 10);
assert.equal(JSON.stringify(tree), frozen);
const cyclic = structuredClone(tree);
const root = cyclic.nodes.find((n) => n.id === cyclic.rootId)!;
if (root.kind === 'blend1d') root.children[0].nodeId = root.id;
assert.throws(
  () => sampleAnimationBlendTree(source, cyclic, 0, { speed: 0, sprint: 0 }),
  /cycle/,
);
assert.throws(() =>
  sampleAnimationBlendTree(source, tree, 0, { speed: NaN, sprint: 0 }),
);
assert.throws(() => sampleAnimationBlendTree(source, tree, 0, { speed: 0 }));
const wrongClock = structuredClone(tree);
if (wrongClock.nodes[0].kind === 'clip')
  wrongClock.nodes[0].playback.simulationTicksPerSecond = 30;
assert.throws(() =>
  sampleAnimationBlendTree(source, wrongClock, 0, { speed: 0, sprint: 0 }),
);
const duplicate = structuredClone(tree);
const branch = duplicate.nodes.at(-1)!;
if (branch.kind === 'blend1d') branch.children[1].threshold = 0;
assert.throws(() =>
  sampleAnimationBlendTree(source, duplicate, 0, { speed: 0, sprint: 0 }),
);
assert.deepEqual(parseAnimationBlendTree(JSON.stringify(tree), source), tree);
const invalid: [string, (tree: AnimationBlendTree) => void][] = [
  [
    '/unknown',
    (t) => {
      Object.assign(t, { unknown: true });
    },
  ],
  [
    '/rootId',
    (t) => {
      t.rootId = 'tree-node:missing';
    },
  ],
  [
    '/nodes/1/id',
    (t) => {
      t.nodes[1].id = t.nodes[0].id;
    },
  ],
  [
    '/nodes/0/playback/clipId',
    (t) => {
      if (t.nodes[0].kind === 'clip')
        t.nodes[0].playback.clipId = 'clip:missing';
    },
  ],
  [
    '/nodes/0/playback/speed',
    (t) => {
      if (t.nodes[0].kind === 'clip')
        t.nodes[0].playback.speed = { numerator: 17, denominator: 1 };
    },
  ],
  [
    '/nodes/1/playback/instanceId',
    (t) => {
      if (t.nodes[0].kind === 'clip' && t.nodes[1].kind === 'clip')
        t.nodes[1].playback.instanceId = t.nodes[0].playback.instanceId;
    },
  ],
  [
    '/nodes/1/playback/simulationTicksPerSecond',
    (t) => {
      if (t.nodes[1].kind === 'clip')
        t.nodes[1].playback.simulationTicksPerSecond = 30;
    },
  ],
  [
    '/nodes/4/children/0/nodeId',
    (t) => {
      if (t.nodes[4].kind === 'blend1d')
        t.nodes[4].children[0].nodeId = 'tree-node:missing';
    },
  ],
  [
    '/nodes/4/children/1/threshold',
    (t) => {
      if (t.nodes[4].kind === 'blend1d') t.nodes[4].children[1].threshold = 0;
    },
  ],
  [
    '/nodes/4/children/1/threshold',
    (t) => {
      if (t.nodes[4].kind === 'blend1d') {
        t.nodes[4].children[0].threshold = -Number.MAX_VALUE;
        t.nodes[4].children[1].threshold = Number.MAX_VALUE;
      }
    },
  ],
  [
    '/nodes/4/children/0/nodeId',
    (t) => {
      if (t.nodes[4].kind === 'blend1d')
        t.nodes[4].children[0].nodeId = t.nodes[4].id;
    },
  ],
];
for (const [path, mutate] of invalid) {
  const bad = structuredClone(tree);
  mutate(bad);
  assert.throws(
    () => parseAnimationBlendTree(JSON.stringify(bad), source),
    (error) =>
      error instanceof AnimationSourceError &&
      error.diagnostics.some((d) => d.path === path),
    path,
  );
}
assert.throws(
  () => parseAnimationBlendTree(' '.repeat(2 * 1024 * 1024 + 1), source),
  /2 MiB/,
);
assert.throws(() => parseAnimationBlendTree('{', source), /JSON/);
console.log(
  'PASS strict tree schema and field-level diagnostics: eleven invalid graphs/states plus JSON and byte budget',
);
console.log(
  'PASS nested 1D blend tree: analytic blends, clocks, clamps, declaration-order independence, JSON restore, cycles and invalid parameters',
);

const evidence = mkdtempSync(resolve('artifacts/p49-blend-tree-mcp-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Blend tree test',
  preset: 'empty-3d',
  initializeGit: false,
});
mkdirSync(join(project.root, 'animations/blends'), { recursive: true });
const sourceText = JSON.stringify(source),
  treeText = JSON.stringify(tree),
  hash = (text: string) => createHash('sha256').update(text).digest('hex');
writeFileSync(join(project.root, 'animations/tree.animation.json'), sourceText);
writeFileSync(
  join(project.root, 'animations/blends/locomotion.blend.json'),
  treeText,
);
const args = {
  path: 'animations/tree.animation.json',
  expectedSourceHash: hash(sourceText),
  treePath: 'animations/blends/locomotion.blend.json',
  expectedTreeHash: hash(treeText),
  simulationTick: 7,
  parameters: { speed: 0.5, sprint: 0.5 },
};
const sampled = callImportMcp<{
  poses: ReturnType<typeof sampleAnimationBlendTree>;
  treeHash: string;
}>(project.root, 'animation.blend_tree.sample', args);
assert.deepEqual(
  sampled.poses,
  sampleAnimationBlendTree(source, tree, 7, args.parameters),
);
assert.equal(sampled.treeHash, args.expectedTreeHash);
callImportMcp(
  project.root,
  'animation.blend_tree.sample',
  { ...args, expectedTreeHash: '0'.repeat(64) },
  { expectError: true },
);
callImportMcp(
  project.root,
  'animation.blend_tree.sample',
  { ...args, treePath: '../outside.blend.json' },
  { expectError: true },
);
assert.equal(readFileSync(join(project.root, args.path), 'utf8'), sourceText);
assert.equal(readFileSync(join(project.root, args.treePath), 'utf8'), treeText);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      sampled,
      checks: [
        'strict schema',
        'eleven invalid graphs',
        'analytic nested tree',
        'real MCP',
        'stale tree rejected',
        'traversal rejected',
        'source/tree unchanged',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS real read-only blend tree MCP: ' + evidence);

const nativeFixture = join(evidence, 'native.json');
const cases = [0, 7, 30, 60, 73].flatMap((tick) =>
  [tree, reordered].map((t) => ({
    tree: t,
    tick,
    parameters: { speed: 0.5, sprint: 0.5 },
    expected: sampleAnimationBlendTree(source, t, tick, {
      speed: 0.5,
      sprint: 0.5,
    }),
  })),
);
writeFileSync(
  nativeFixture,
  JSON.stringify({ source, cases, invalid: [cyclic, duplicate, wrongClock] }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_blend_tree::tests::matches_typescript_tree',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_BLEND_TREE_FIXTURE: nativeFixture },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native nested tree: ten fixed tick/order cases and three invalid graphs: ' +
    evidence,
);
