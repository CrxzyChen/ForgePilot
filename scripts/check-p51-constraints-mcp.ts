import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationConstraints } from '../studio/animation/animation-constraints-parser.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationPose } from '../studio/contracts/animation-source.ts';
import { animationConstraintResources } from '../studio/animation/animation-constraint-resources.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-constraints-mcp-')),
  root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const before = readFileSync(join(root, base.sourcePath), 'utf8'),
  source = parseAnimationSource(before),
  skeleton = source.skeletons[0];
const chain = skeleton.bones
  .map((tip) => {
    const joint = skeleton.bones.find((b) => b.id === tip.parentId),
      start = skeleton.bones.find((b) => b.id === joint?.parentId);
    return { tip, joint, start };
  })
  .find((c) => c.joint && c.start)!;
assert(chain);
const constraints = {
  schemaVersion: '1.0.0',
  id: 'constraint-set:robot',
  animationId: source.animationId,
  constraints: [
    {
      id: 'constraint:reach',
      kind: 'two-bone-ik',
      skeletonId: skeleton.id,
      enabled: true,
      rootBoneId: chain.start!.id,
      jointBoneId: chain.joint!.id,
      tipBoneId: chain.tip.id,
      target: [0.2, 1.5, 0],
      pole: [0, 1, 1],
      minBend: 0,
      maxBend: Math.PI,
      weight: 1,
    },
  ],
};
const args = {
  path: base.sourcePath,
  expectedSourceHash: createHash('sha256').update(before).digest('hex'),
  constraintPath: 'animations/constraints/robot.constraints.json',
  expectedConstraintHash: null,
  constraints,
};
const preview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.constraints.preview',
  args,
);
assert(!existsSync(join(root, args.constraintPath)));
assert.throws(() =>
  callImportMcp(root, 'animation.constraints.preview', {
    ...args,
    expectedSourceHash: '0'.repeat(64),
  }),
);
assert.throws(() =>
  callImportMcp(root, 'animation.constraints.preview', {
    ...args,
    constraints: {
      ...constraints,
      constraints: [
        { ...constraints.constraints[0], tipBoneId: 'bone:missing' },
      ],
    },
  }),
);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  { summary: 'Add revision-bound IK resource', operations: preview.operations },
);
callImportMcp(root, 'change.apply', proposal);
assert.deepEqual(
  parseAnimationConstraints(
    readFileSync(join(root, args.constraintPath), 'utf8'),
    source,
  ),
  constraints,
);
assert.equal(readFileSync(join(root, base.sourcePath), 'utf8'), before);
const constraintText = readFileSync(join(root, args.constraintPath), 'utf8');
const sampleArgs = {
  path: args.path,
  expectedSourceHash: args.expectedSourceHash,
  constraintPath: args.constraintPath,
  expectedConstraintHash: createHash('sha256')
    .update(constraintText)
    .digest('hex'),
  simulationTick: 15,
  playback: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:ik-test',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
const component = {
  type: 'render:mesh3d',
  data: {
    mesh: source.skins[0].meshResourceId,
    animation: {
      schemaVersion: '1.3.0',
      descriptorPath: null,
      sourcePath: args.path,
      skinId: source.skins[0].id,
      state: sampleArgs.playback,
    },
    constraints: {
      schemaVersion: '1.0.0',
      sourceHash: args.expectedSourceHash,
      constraintPath: args.constraintPath,
      constraintHash: sampleArgs.expectedConstraintHash,
      overrides: [],
    },
  },
};
const documents = [{ objects: [{ components: [component] }] }];
const admitted = animationConstraintResources(root, documents);
assert.deepEqual(
  admitted.resources[args.constraintPath].definition,
  constraints,
);
assert.equal(Object.keys(admitted.revisions).length, 2);
assert.equal(
  Object.keys(
    animationConstraintResources(root, [
      { objects: [{ components: [component, component] }] },
    ]).resources,
  ).length,
  1,
);
const wrongMesh = structuredClone(component);
wrongMesh.data.mesh = 'mesh:missing';
assert.throws(() =>
  animationConstraintResources(root, [
    { objects: [{ components: [wrongMesh] }] },
  ]),
);
assert.equal(
  Object.keys(
    animationConstraintResources(root, [
      { objects: [{ enabled: false, components: [wrongMesh] }] },
    ]).resources,
  ).length,
  0,
);
writeFileSync(join(root, args.constraintPath), constraintText + ' ');
assert.throws(
  () => animationConstraintResources(root, documents),
  /ANIMATION_CONSTRAINT_STALE/,
);
assert.deepEqual(
  admitted.resources[args.constraintPath].definition,
  constraints,
);
writeFileSync(join(root, args.constraintPath), constraintText);
const sampled = callImportMcp<{
  sample: { poses: { id: string; pose: AnimationPose }[] };
  reports: { residual: number }[];
}>(root, 'animation.constraints.sample', sampleArgs);
assert(sampled.reports[0].residual < 1e-8);
assert(sampled.sample.poses.some((p) => p.id === chain.start!.id));
const sampledWorld = animationWorldMatrices(
  skeleton.bones,
  new Map(sampled.sample.poses.map((p) => [p.id, p.pose])),
);
assert(
  Math.hypot(
    ...sampledWorld
      .get(chain.tip.id)!
      .slice(12, 15)
      .map((v, i) => v - constraints.constraints[0].target[i]),
  ) < 1e-8,
);
assert.deepEqual(
  callImportMcp(root, 'animation.constraints.sample', sampleArgs),
  sampled,
);
assert.throws(() =>
  callImportMcp(root, 'animation.constraints.sample', {
    ...sampleArgs,
    expectedConstraintHash: '0'.repeat(64),
  }),
);
assert.throws(() =>
  callImportMcp(root, 'animation.constraints.sample', {
    ...sampleArgs,
    simulationTick: -1,
  }),
);
assert.equal(
  readFileSync(join(root, args.constraintPath), 'utf8'),
  constraintText,
);
assert.throws(() => callImportMcp(root, 'animation.constraints.preview', args));
const projectManifest = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const scenePath = projectManifest.entry.scene;
const sceneBefore = readFileSync(join(root, scenePath), 'utf8');
const scene = JSON.parse(sceneBefore);
const owner = scene.objects.find(
  (o: { components: { data: { animation?: unknown } }[] }) =>
    o.components.some((c) => c.data.animation),
);
const animated = owner.components.find(
  (c: { data: { animation?: unknown } }) => c.data.animation,
);
const bindInput = {
  scene: scenePath,
  objectId: owner.id,
  componentId: animated.id,
  constraints: component.data.constraints,
};
assert.throws(() =>
  callImportMcp(root, 'change.propose', {
    summary: 'Reject stale constraint scene binding',
    operations: [
      {
        command: 'scene.mesh.constraints',
        input: {
          ...bindInput,
          constraints: {
            ...component.data.constraints,
            constraintHash: '0'.repeat(64),
          },
        },
      },
    ],
  }),
);
const bindingProposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Bind IK resource to scene mesh',
    operations: [{ command: 'scene.mesh.constraints', input: bindInput }],
  },
);
assert.equal(readFileSync(join(root, scenePath), 'utf8'), sceneBefore);
callImportMcp(root, 'change.apply', bindingProposal);
const sceneBound = JSON.parse(readFileSync(join(root, scenePath), 'utf8'));
assert.deepEqual(
  sceneBound.objects
    .find((o: { id: string }) => o.id === owner.id)
    .components.find((c: { id: string }) => c.id === animated.id).data
    .constraints,
  bindInput.constraints,
);
animationConstraintResources(root, [sceneBound]);
const undoBinding = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: bindingProposal.id,
    expectedProposalHash: bindingProposal.proposalHash,
    summary: 'Undo scene IK binding',
  },
);
callImportMcp(root, 'change.apply', undoBinding);
assert.equal(readFileSync(join(root, scenePath), 'utf8'), sceneBefore);
const rollback = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Remove IK resource by inverse transaction',
  },
);
callImportMcp(root, 'change.apply', rollback);
assert(!existsSync(join(root, args.constraintPath)));
assert.equal(readFileSync(join(root, base.sourcePath), 'utf8'), before);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      proposal,
      rollback,
      previewNoWrite: true,
      staleRejected: true,
      exactRollback: true,
      bindingProposal,
      admissionRevisions: admitted.revisions,
      sampled,
    },
    null,
    2,
  ),
);
console.log(
  'PASS IK resource real MCP preview, guarded apply and exact rollback: ' +
    evidence,
);
