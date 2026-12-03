import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { createHash } from 'node:crypto';
const root = mkdtempSync(resolve('artifacts/p48-republish-')),
  project = join(root, 'project');
cpSync(resolve(process.argv[2]), project, {
  recursive: true,
  filter: (p) => !['.aigame', '.git'].includes(p.split(/[\\/]/).at(-1)!),
});
const player = resolve('target/debug/ai-game-player.exe'),
  kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project,
  kernelCliPath,
  playerExecutablePath: player,
});
const changes = new StudioChangeSetService({
  projectRoot: project,
  kernelCliPath,
  registry,
});
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const manifest = JSON.parse(
    readFileSync(join(project, 'assets/asset-manifest.json'), 'utf8'),
  ),
  asset = manifest.assets.find((a: { kind: string }) => a.kind === 'mesh');
const modelPath = asset.source.path,
  original = readFileSync(join(project, modelPath)),
  model = JSON.parse(original.toString());
const snapshot = JSON.parse(readFileSync(resolve(process.argv[3]), 'utf8')),
  binding = snapshot.payload.drawables[0].animation;
const commit = async (command: string, input: Record<string, unknown>) => {
  const p = await changes.propose({
    summary: 'Animation material publish regression',
    operations: [{ command, input }],
  });
  changes.applyFromCodexToolCall(p.id, p.proposalHash);
  return p;
};
try {
  const edit = await commit('model.edit', {
    path: modelPath,
    expectedSourceHash: hash(original),
    operations: [
      {
        kind: 'material.set',
        material: {
          ...model.materials[0],
          outline: { width: 0.06, color: [1, 0, 0] },
        },
      },
    ],
  });
  const service = new ModelResourceService(project, player),
    resource = { path: modelPath, resourceId: asset.id },
    before = service.query(resource);
  const publish = await commit('model.resource.publish', {
    ...resource,
    expectedSourceHash: before.sourceHash,
    expectedManifestHash: before.manifestHash,
    expectedArtifactHash: before.artifactHash,
  });
  const after = service.query(resource);
  assert.equal(after.status, 'ready', JSON.stringify(after.diagnostics));
  const packet = buildAnimationResourcePreview({
    kind: 'animation-resource-preview',
    requestId: 'republish',
    projectRoot: project,
    inspectorExecutable: player,
    resourceId: asset.id,
    expectedArtifactHash: after.artifactHash!,
    expectedSourceHash: hash(readFileSync(join(project, binding.sourcePath))),
    binding,
  });
  assert(packet.parts.length > 0);
  writeFileSync(
    join(root, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        project,
        artifactHash: after.artifactHash,
        vertexCount: packet.parts.reduce((n, p) => n + p.vertexCount, 0),
        edit: edit.id,
        publish: publish.id,
      },
      null,
      2,
    ),
  );
  // Keep published test project for subsequent actual Studio/Player captures.
  const rollback = await changes.proposeRollback({
    id: publish.id,
    expectedProposalHash: publish.proposalHash,
    summary: 'Verify republish rollback',
  });
  changes.applyFromCodexToolCall(rollback.id, rollback.proposalHash);
  assert.equal(service.query(resource).artifactHash, before.artifactHash);
  const redo = await changes.proposeRollback({
    id: rollback.id,
    expectedProposalHash: rollback.proposalHash,
    summary: 'Restore published capture fixture',
  });
  changes.applyFromCodexToolCall(redo.id, redo.proposalHash);
  console.log(
    'PASS material edit, native approval, republish animation mapping, rollback/restore',
    root,
  );
} finally {
  registry.dispose();
}
