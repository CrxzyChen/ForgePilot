import { advanceAnimationLayerInstance } from '../studio/animation/animation-layer-instance.ts';
import { sampleAnimationLayerInstance } from '../studio/animation/animation-layer-instance-sampling.ts';
import { animationPoseMatrix, multiplyAnimationMatrices } from '../studio/engine-math/animation-math.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance-sampling.ts';
import { sampleAnimationMachine } from '../studio/animation/animation-state-machine.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import { parseAnimationRootMotionBinding } from '../studio/resource-validation/animation-root-motion-binding.ts';
const evidence = mkdtempSync(resolve('artifacts/p49-root-motion-scene-')),
  root = join(evidence, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const project = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const path = join(root, project.entry.scene),
  scene = JSON.parse(readFileSync(path, 'utf8'));
const owner = scene.objects.find((o: { components: { type: string }[] }) =>
  o.components.some((c) => c.type === 'render:mesh3d'),
);
const mesh = owner.components.find(
  (c: { type: string }) => c.type === 'render:mesh3d',
);
const machineMode = process.argv.includes('--machine');
const layerMode = process.argv.includes('--layer');
if (!machineMode && !layerMode) {
  delete mesh.data.animation.machine;
  mesh.data.animation.schemaVersion = '1.0.0';
}
const sourcePath = join(root, mesh.data.animation.sourcePath),
  sourceText = readFileSync(sourcePath, 'utf8'),
  source = JSON.parse(sourceText);
if (layerMode) {
  const layer = mesh.data.animation.layerStack;
  const stack = JSON.parse(readFileSync(join(root, layer.path), 'utf8'));
  layer.state = advanceAnimationLayerInstance(source, stack, layer.state, 37);
  owner.components.find(
    (c: { type: string }) => c.type === 'core:transform3d',
  ).data.rotation = { x: 0, y: 43, z: 0 };
}
const skin = source.skins.find(
  (s: { id: string }) => s.id === mesh.data.animation.skinId,
);
const skeleton = source.skeletons.find(
  (s: { id: string }) => s.id === skin.skeletonId,
);
const bone = skeleton.bones.find(
  (b: { parentId: string | null }) => b.parentId === null,
);
const binding = {
  schemaVersion: '1.0.0',
  sourceHash: createHash('sha256').update(sourceText).digest('hex'),
  target: { kind: 'bone', id: bone.id },
};
writeFileSync(path, JSON.stringify(scene));
const before = readFileSync(path, 'utf8');
const args = {
  scene: project.entry.scene,
  objectId: owner.id,
  componentId: mesh.id,
  rootMotion: binding,
};
type Proposal = { id: string; proposalHash: string };
const propose = () =>
  callImportMcp<Proposal>(root, 'scene.mesh.root_motion', args);
const apply = (p: Proposal) => callImportMcp(root, 'change.apply', p);
const stale = propose();
assert.equal(readFileSync(path, 'utf8'), before);
writeFileSync(sourcePath, sourceText + '\n');
callImportMcp(root, 'change.apply', stale, { expectError: true });
writeFileSync(sourcePath, sourceText);
assert.equal(readFileSync(path, 'utf8'), before);
for (const invalid of [
  { ...binding, sourceHash: '0'.repeat(64) },
  { ...binding, target: { kind: 'bone', id: 'bone:missing' } },
  { ...binding, extra: true },
])
  callImportMcp(
    root,
    'scene.mesh.root_motion',
    { ...args, rootMotion: invalid },
    { expectError: true },
  );
const proposal = propose();
apply(proposal);
const saved = JSON.parse(readFileSync(path, 'utf8'));
const selected = saved.objects
  .find((o: { id: string }) => o.id === owner.id)
  .components.find((c: { id: string }) => c.id === mesh.id);
assert.deepEqual(selected.data.rootMotion, binding);
const world = (document: typeof scene, extracted: boolean) => {
  const draw = projectSceneToRenderSnapshot({
    scene: document,
  }).payload.drawables.find((d) => d.id === mesh.id)!;
  const pose = layerMode
    ? sampleAnimationLayerInstance(
        source,
        JSON.parse(
          readFileSync(join(root, mesh.data.animation.layerStack.path), 'utf8'),
        ),
        mesh.data.animation.layerStack.state,
      )
    : extracted
      ? sampleAnimationSourceTick(
          source,
          mesh.data.animation.state.clipId,
          0,
          false,
        )
      : sampleAnimationInstance(
          source,
          mesh.data.animation.state,
          mesh.data.animation.state.anchorTick,
        );
  const rootPose = layerMode
    ? extracted
      ? bone.pose
      : pose.poses.find((p) => p.id === bone.id && p.kind === 'bone')!.pose
    : machineMode
      ? extracted
        ? bone.pose
        : sampleAnimationMachine(
            source,
            mesh.data.animation.machine.checkpoint.state,
          ).find((p) => p.id === bone.id)!.pose
      : pose.poses.find((p) => p.id === bone.id && p.kind === 'bone')!.pose;
  return multiplyAnimationMatrices(
    animationPoseMatrix({
      translation: [...draw.transform3d!.position],
      rotation: [...draw.transform3d!.rotation],
      scale: [...draw.transform3d!.scale],
    }),
    animationPoseMatrix(rootPose),
  );
};
const beforeWorld = world(scene, false),
  afterWorld = world(saved, true);
beforeWorld.forEach((v, i) =>
  assert(
    Math.abs(v - afterWorld[i]) < 1e-8,
    'Enabling extraction changed saved world pose',
  ),
);

assert.deepEqual(
  projectSceneToRenderSnapshot({ scene: saved }).payload.drawables.find(
    (d) => d.id === mesh.id,
  )?.rootMotion,
  binding,
);
assert.deepEqual(parseAnimationRootMotionBinding(binding), binding);
const rollback = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: proposal.id,
  expectedProposalHash: proposal.proposalHash,
  summary: 'Restore before root motion binding',
});
apply(rollback);
assert.equal(readFileSync(path, 'utf8'), before);
apply(propose());
const attached = readFileSync(path, 'utf8');
apply(propose());
assert.equal(
  readFileSync(path, 'utf8'),
  attached,
  'Applying same root binding must not rebase twice',
);
const detach = callImportMcp<Proposal>(root, 'scene.mesh.root_motion', {
  ...args,
  rootMotion: null,
});
apply(detach);
const detachedWorld = world(JSON.parse(readFileSync(path, 'utf8')), false);
beforeWorld.forEach((v, i) =>
  assert(
    Math.abs(v - detachedWorld[i]) < 1e-8,
    'Detaching extraction changed world pose',
  ),
);
assert.equal(
  JSON.parse(readFileSync(path, 'utf8'))
    .objects.find((o: { id: string }) => o.id === owner.id)
    .components.find((c: { id: string }) => c.id === mesh.id).data.rootMotion,
  undefined,
);
apply(
  callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: detach.id,
    expectedProposalHash: detach.proposalHash,
    summary: 'Restore root motion binding',
  }),
);
assert.equal(readFileSync(path, 'utf8'), attached);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', binding }, null, 2),
);
console.log(
  'PASS root motion MCP preview, stale apply rejection, apply/reopen/detach and exact rollback: ' +
    evidence,
);
