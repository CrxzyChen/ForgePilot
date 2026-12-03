import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { loadProjectNodeMachineBinding } from '../studio/animation/animation-node-machine-project-runtime.ts';
type Proposal = { id: string; proposalHash: string };
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-node-machine-scene-')),
  root = join(evidence, 'project');
cpSync(fixture.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const scenePath = 'scenes/main.game.json',
  read = () => readFileSync(join(root, scenePath), 'utf8');
const scene = JSON.parse(read()),
  object = scene.objects[0],
  mesh = object.components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  );
const address = { scene: scenePath, objectId: object.id, componentId: mesh.id };
const before = read();
const invalidTransition = structuredClone(fixture.binding);
invalidTransition.machine.state.transition.blend.durationTicks += 1;
assert.throws(
  () =>
    callImportMcp(root, 'scene.mesh.animation', {
      ...address,
      animation: invalidTransition,
    }),
  /Transition definition changed/,
);
assert.equal(read(), before);
const stale = structuredClone(fixture.binding);
stale.machine.machineHash = '0'.repeat(64);
assert.throws(
  () =>
    callImportMcp(root, 'scene.mesh.animation', {
      ...address,
      animation: stale,
    }),
  /RESOURCE_STALE/,
);
assert.equal(read(), before);
const undo = (p: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: p.id,
    expectedProposalHash: p.proposalHash,
    summary: 'Undo node machine test',
  });
  callImportMcp(root, 'change.apply', inverse);
};
const proposal = callImportMcp<Proposal>(root, 'scene.mesh.animation', {
  ...address,
  animation: fixture.binding,
});
assert.equal(read(), before);
callImportMcp(root, 'change.apply', proposal);
const bound = read();
const target = JSON.parse(
  readFileSync(join(root, mesh.data.morph.morphPath), 'utf8'),
).targets[0].id;
const morphProposal = callImportMcp<Proposal>(root, 'scene.mesh.morph', {
  ...address,
  morph: { ...mesh.data.morph, weights: { [target]: -0.5 } },
});
assert.equal(read(), bound);
callImportMcp(root, 'change.apply', morphProposal);
const changedMorph = JSON.parse(read()).objects[0].components.find(
  (c: { id: string }) => c.id === mesh.id,
).data.morph;
assert.equal(
  loadProjectNodeMachineBinding(
    root,
    fixture.binding,
    mesh.data.mesh,
    changedMorph,
  ).sample(fixture.binding.machine.state.tick).weights?.[target],
  -0.5,
);
undo(morphProposal);
assert.equal(read(), bound);
const getAnimation = () =>
  JSON.parse(read()).objects[0].components.find(
    (c: { id: string }) => c.id === mesh.id,
  ).data.animation;
assert.deepEqual(getAnimation(), fixture.binding);
loadProjectNodeMachineBinding(
  root,
  getAnimation(),
  mesh.data.mesh,
  mesh.data.morph,
).sample(fixture.binding.machine.state.tick);
const updated = structuredClone(fixture.binding);
updated.machine.state.parameters.next = false;
const control = callImportMcp<Proposal>(root, 'scene.mesh.animation', {
  ...address,
  animation: updated,
});
assert.equal(read(), bound);
callImportMcp(root, 'change.apply', control);
assert.deepEqual(getAnimation(), updated);
undo(control);
assert.equal(read(), bound);
assert.throws(
  () =>
    callImportMcp(root, 'scene.animation.control', {
      ...address,
      tick: fixture.binding.machine.state.tick,
      control: { kind: 'seek', positionTick: 30 },
    }),
  /PARAMETER_CONTROL|参数控制/,
);
assert.equal(read(), bound);
undo(proposal);
assert.equal(read(), before);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      invalidTransitionRejected: true,
      staleMachineRejected: true,
      root,
      previewNoWrite: true,
      bindSaved: true,
      parameterSaved: true,
      controlInverse: true,
      bindInverse: true,
      morphOverrideInverse: true,
    },
    null,
    2,
  ),
);
console.log('PASS node machine scene MCP bind/parameter/inverse: ' + evidence);
