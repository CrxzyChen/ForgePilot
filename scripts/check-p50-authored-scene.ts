import assert from 'node:assert/strict';
import type { AnimationSceneBinding } from '../studio/contracts/animation-bindings.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ANIMATION_SCENE_COMMAND_SCHEMAS } from '../studio/animation/animation-scene-schemas.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';

const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p50-authored-scene-'));
const root = join(evidence, 'project');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
manager.createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Layer scene test',
  preset: 'empty-3d',
  initializeGit: false,
});
cpSync(fixture.root, root, {
  recursive: true,
  filter: (p) =>
    !p.split(/[\\/]/).some((part) => part === '.aigame' || part === '.git'),
});
const source = JSON.parse(readFileSync(join(root, fixture.sourcePath), 'utf8'));
const sourcePath = 'animations/authored-observation.animation.json';
writeFileSync(join(root, sourcePath), JSON.stringify(source));
// Remove only the copied animation descriptor; the original fixture is untouched.
const descriptor = resolve(root, fixture.binding.descriptorPath);
const descriptorRelative = relative(root, descriptor);
assert(!isAbsolute(descriptorRelative) && !descriptorRelative.startsWith('..'));
unlinkSync(descriptor);
const animation: AnimationSceneBinding = {
  schemaVersion: '1.3.0',
  descriptorPath: null,
  sourcePath,
  skinId: source.skins[0].id,
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:authored',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: true,
  },
};
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
});
const scene = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
).entry.scene;
const inspect = () =>
  registry.execute('scene.inspect', { path: scene }).data as SceneDocument;
registry.execute('scene.object.create', { scene, name: 'Machine binding' });
const objectId = inspect().objects.at(-1)!.id;
registry.execute('scene.component.add', {
  scene,
  objectId,
  type: 'render:mesh3d',
});
const componentId = inspect()
  .objects.find((o) => o.id === objectId)!
  .components.find((c) => c.type === 'render:mesh3d')!.id;
registry.execute('scene.component.update', {
  scene,
  objectId,
  componentId,
  data: { mesh: source.skins[0].meshResourceId },
});
const input = { scene, objectId, componentId, animation };
const validate = new Ajv2020().compile(
  ANIMATION_SCENE_COMMAND_SCHEMAS['scene.mesh.animation'],
);
assert(validate(input), JSON.stringify(validate.errors));
assert(validate({ ...input, animation: null }));
const badInputs = [
  { ...animation, schemaVersion: '1.0.0' },
  { ...animation, descriptorPath: fixture.binding.descriptorPath },
  { ...animation, descriptorPath: undefined },
  { ...animation, machine: {} },
];
for (const bad of badInputs) assert(!validate({ ...input, animation: bad }));
const sceneText = () => readFileSync(join(root, scene), 'utf8');
const before = sceneText();
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
const result = callImportMcp<Record<string, unknown>>(
  root,
  'scene.mesh.animation',
  input,
);
writeFileSync(join(evidence, 'proposal.json'), JSON.stringify(result, null, 2));
assert(JSON.stringify(result).includes('awaitingApproval'));
assert.equal(sceneText(), before);
callImportMcp(root, 'change.apply', {
  id: result.id,
  proposalHash: result.proposalHash,
});
assert.deepEqual(
  inspect()
    .objects.find((o) => o.id === objectId)!
    .components.find((c) => c.id === componentId)!.data.animation,
  animation,
);
const inverse = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: result.id,
    expectedProposalHash: result.proposalHash,
    summary: 'Restore scene before machine binding',
  },
);
assert.notEqual(sceneText(), before);
callImportMcp(root, 'change.apply', {
  id: inverse.id,
  proposalHash: inverse.proposalHash,
});
assert.equal(sceneText(), before);
// Propose through the same service to exercise the exact native approval entry.
const propose = async () =>
  await changes.propose({
    summary: 'Bind verified animation machine',
    operations: [{ command: 'scene.mesh.animation', input }],
  });
const stale = await propose();
assert.throws(() => changes.apply(stale.id));
const machinePath = join(root, sourcePath);
const machineText = readFileSync(machinePath, 'utf8');
writeFileSync(machinePath, machineText + '\n');
assert.throws(() =>
  changes.applyFromCodexToolCall(stale.id, stale.proposalHash),
);
assert.equal(sceneText(), before);
writeFileSync(machinePath, machineText);
const fresh = await propose();
changes.applyFromCodexToolCall(fresh.id, fresh.proposalHash);
const saved = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
}).execute('scene.inspect', { path: scene }).data as SceneDocument;
assert.deepEqual(
  saved.objects
    .find((o) => o.id === objectId)!
    .components.find((c) => c.id === componentId)!.data.animation,
  animation,
);
const assets = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets;
const projected = projectSceneToRenderSnapshot({
  scene: saved,
  assets,
  tick: 0,
});
assert.deepEqual(
  projected.payload.drawables.find((d) => d.objectId === objectId)!.animation,
  animation,
);
writeFileSync(join(evidence, 'snapshot.json'), JSON.stringify(projected));
const control = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'scene.animation.control',
  {
    scene,
    objectId,
    componentId,
    tick: 0,
    control: { kind: 'pause' },
  },
);
callImportMcp(root, 'change.apply', {
  id: control.id,
  proposalHash: control.proposalHash,
});
const controlled = inspect()
  .objects.find((o) => o.id === objectId)!
  .components.find((c) => c.id === componentId)!.data
  .animation as typeof animation;
assert.equal(controlled.state.playing, false);
const undoControl = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: control.id,
    expectedProposalHash: control.proposalHash,
    summary: 'Undo layer pause',
  },
);
callImportMcp(root, 'change.apply', {
  id: undoControl.id,
  proposalHash: undoControl.proposalHash,
});
changes.rollback(fresh.id);
assert.equal(sceneText(), before);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      publicSchema: true,
      rejectedShapes: badInputs.length,
      mcpPreview: true,
      mcpApplyAndInverse: true,
      staleRejected: true,
      nativeApply: true,
      reopened: true,
      rollback: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS public 1.3 authored binding, MCP preview, native approval, stale dependency and rollback: ' +
    evidence,
);
