import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationRetargetResources } from '../studio/animation/animation-retarget-resources.ts';
import { sampleAnimationRetargetBinding } from '../studio/animation/animation-retarget-binding-sampling.ts';
import { consumeAnimationRetargetRootMotion } from '../studio/animation/animation-retarget-root-motion.ts';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-retarget-root-rebase-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const manifest = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const path = join(root, manifest.entry.scene),
  scene = JSON.parse(readFileSync(path, 'utf8'));
const owner = scene.objects.find(
  (o: { components: { data: { animation?: unknown } }[] }) =>
    o.components.some((c) => c.data.animation),
);
const mesh = owner.components.find(
  (c: { data: { animation?: unknown } }) => c.data.animation,
);
const transform = owner.components.find(
  (c: { type: string }) => c.type === 'core:transform3d',
);
const rootMotion = mesh.data.rootMotion;
delete mesh.data.rootMotion;
Object.assign(mesh.data.animation.state, {
  positionTick: 15,
  anchorTick: 15,
  playing: false,
});
transform.data.position = { x: 7, y: 2, z: -3 };
transform.data.rotation = { x: 0, y: 90, z: 0 };
const before = JSON.stringify(scene, null, 2);
writeFileSync(path, before);
type Proposal = { id: string; proposalHash: string };
const propose = (rootMotion: unknown) =>
  callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Retarget root toggle',
    operations: [
      {
        command: 'scene.mesh.root_motion',
        input: {
          scene: manifest.entry.scene,
          objectId: owner.id,
          componentId: mesh.id,
          rootMotion,
        },
      },
    ],
  });
const read = () => JSON.parse(readFileSync(path, 'utf8'));
const actor = (s: typeof scene) =>
  s.objects
    .find((o: { id: string }) => o.id === owner.id)
    .components.find((c: { id: string }) => c.id === transform.id).data;
const captured = animationRetargetResources(root, [scene]).resources[
  mesh.data.animation.retarget.profilePath
];
const resource = { ...captured, binding: mesh.data.animation };
const originalPose = sampleAnimationRetargetBinding(resource, 15).poses.find(
  (p) => p.id === rootMotion.target.id,
)!.pose;
const enable = propose(rootMotion);
assert.equal(readFileSync(path, 'utf8'), before);
callImportMcp(root, 'change.apply', enable);
const enabledText = readFileSync(path, 'utf8'),
  enabled = read(),
  actual = actor(enabled);
assert(Math.abs(actual.position.x - 7) < 1e-8);
assert(Math.abs(actual.position.y - 2) < 1e-8);
assert(Math.abs(actual.position.z + 4) < 1e-8);
const extracted = consumeAnimationRetargetRootMotion(
  resource,
  rootMotion.target,
  { translation: [7, 2, -3], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] },
  15,
  15,
).sample.poses.find((p) => p.id === rootMotion.target.id)!.pose;
const matrix = (p: { x: number; y: number; z: number }) =>
  animationPoseMatrix({
    translation: [p.x, p.y, p.z],
    rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
    scale: [1, 1, 1],
  });
const oldWorld = multiplyAnimationMatrices(
  matrix(transform.data.position),
  animationPoseMatrix(originalPose),
);
const newWorld = multiplyAnimationMatrices(
  matrix(actual.position),
  animationPoseMatrix(extracted),
);
oldWorld.forEach((v, i) => assert(Math.abs(v - newWorld[i]) < 1e-8));
const disable = propose(null);
assert.equal(readFileSync(path, 'utf8'), enabledText);
callImportMcp(root, 'change.apply', disable);
for (const axis of ['x', 'y', 'z'])
  assert(
    Math.abs(actor(read()).position[axis] - transform.data.position[axis]) <
      1e-8,
  );
const undo = (proposal: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo retarget root toggle',
  });
  callImportMcp(root, 'change.apply', inverse);
};
undo(disable);
assert.equal(readFileSync(path, 'utf8'), enabledText);
undo(enable);
assert.equal(readFileSync(path, 'utf8'), before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'passed',
      root,
      enable,
      disable,
      worldPosePreserved: true,
      undoExact: true,
      enabledPosition: actual.position,
    },
    null,
    2,
  ),
);
console.log(
  'PASS MCP retarget root enable/disable, rotated actor world pose, preview no-write and exact undo: ' +
    output,
);
