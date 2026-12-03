import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { isAnimationBackgroundProposal } from '../studio/animation/animation-background-proposal.ts';
import { ANIMATION_SCENE_COMMAND_SCHEMAS } from '../studio/animation/animation-scene-schemas.ts';
import { importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';

const output = mkdtempSync(resolve('artifacts/p52-binding-background-'));
const root = join(output, 'project');
cpSync(JSON.parse(readFileSync(process.argv[2], 'utf8')).root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const options = {
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
};
const registry = new StudioCommandRegistry(options);
const changes = new StudioChangeSetService({ ...options, registry });
const scenePath = 'scenes/main.game.json';
const original = registry.readText(scenePath).source;
const scene = JSON.parse(original);
const owner = scene.objects.find(
  (o: { components: { data: { morph?: unknown } }[] }) =>
    o.components.some((c) => c.data.morph),
);
assert(owner);
const mesh = owner.components.find(
  (c: { data: { morph?: unknown } }) => c.data.morph,
);
const proposal = {
  summary: 'Detach expression binding',
  operations: [
    {
      command: 'scene.mesh.morph',
      input: {
        scene: scenePath,
        objectId: owner.id,
        componentId: mesh.id,
        morph: null,
      },
    },
  ],
};
for (const command of Object.keys(ANIMATION_SCENE_COMMAND_SCHEMAS))
  assert(isAnimationBackgroundProposal({ operations: [{ command }] }), command);
assert(
  !isAnimationBackgroundProposal({
    operations: [{ command: 'scene.component.remove' }],
  }),
);
assert(
  !isAnimationBackgroundProposal({ operations: [{ command: 'toString' }] }),
);
let pulses = 0;
const timer = setInterval(() => pulses++, 5);
try {
  const controller = new AbortController();
  const pending = changes.propose(proposal, { signal: controller.signal });
  assert.equal(
    importedPreviewProcessCount(),
    1,
    'Binding proposal must start a worker',
  );
  controller.abort();
  await assert.rejects(pending, /cancel|abort/i);
  assert.equal(changes.list().length, 0);
  const sync = await changes.propose(proposal);
  const built = await changes.propose(proposal);
  assert.equal(built.proposalHash, sync.proposalHash);
  assert.deepEqual(built.files, sync.files);
  assert.equal(registry.readText(scenePath).source, original);
  const stopApproval = new AbortController();
  const approving = changes.approveAsync(built.id, undefined, {
    signal: stopApproval.signal,
  });
  assert.equal(importedPreviewProcessCount(), 1);
  stopApproval.abort();
  await assert.rejects(approving, /cancel|abort/i);
  assert.equal(changes.read(built.id).status, 'awaitingApproval');
  const approved = await changes.approveAsync(built.id);
  assert.equal(approved.status, 'approved');
  assert.equal(registry.readText(scenePath).source, original);
  changes.apply(built.id);
  const saved = JSON.parse(registry.readText(scenePath).source);
  assert(
    !saved.objects
      .find((o: { id: string }) => o.id === owner.id)
      .components.find((c: { id: string }) => c.id === mesh.id).data.morph,
  );
  changes.rollback(built.id);
  assert.equal(registry.readText(scenePath).source, original);
  assert.equal(importedPreviewProcessCount(), 0);
  assert(pulses > 5);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        root,
        routedSceneCommands: Object.keys(ANIMATION_SCENE_COMMAND_SCHEMAS),
        testedCommand: 'scene.mesh.morph',
        proposalWorker: true,
        approvalWorker: true,
        proposalCancellationNoPersistence: true,
        approvalCancellationNoGrant: true,
        synchronousProposalParity: true,
        exactInverse: true,
        processesReleased: true,
        pulses,
      },
      null,
      2,
    ),
  );
  console.log(
    `PASS scene animation binding background proposal/approval, cancellation, exact inverse: ${output}`,
  );
} finally {
  clearInterval(timer);
  registry.dispose();
}
