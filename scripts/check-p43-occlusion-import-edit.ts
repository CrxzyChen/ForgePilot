import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { startImportedPreview } from '../studio/model/model-import-preview-executor.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
const evidence = mkdtempSync(resolve('artifacts/p43-occlusion-import-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p43-normal-authoring-XJ8fqT/projects/normal'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
mkdirSync(join(root, 'incoming'), { recursive: true });
const original = readFileSync(
  resolve('artifacts/p43-occlusion-native-HkQT88/diffuse-128-1.glb'),
);
writeFileSync(join(root, 'incoming/ao.glb'), original);
const player = resolve('target/debug/ai-game-player.exe'),
  kernelCliPath = resolve('target/debug/kernelctl.exe'),
  registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: player,
  }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  }),
  service = new ModelImportService(root, player);
const commit = async (command: string, input: Record<string, unknown>) => {
  const c = await changes.propose({
    summary: 'AO import editing acceptance',
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  return c;
};
try {
  const args = {
    importId: 'import:ao',
    modelId: 'model:ao',
    resourceId: 'mesh:ao',
    sourcePath: 'incoming/ao.glb',
    files: ['incoming/ao.glb'],
    license: 'test-generated',
  };
  const inspected = service.inspect(args);
  assert.equal(inspected.status, 'preview');
  await commit('model.import.create', {
    ...args,
    expectedSnapshotHash: inspected.report.snapshotHash,
  });
  const current = service.query({ importId: args.importId }),
    before = readFileSync(join(root, current.descriptorPath)),
    id = current.document.materials[0].id;
  const replacement = JSON.parse(
    readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
  ).assets.find((asset: { id: string }) => asset.id === 'image:normal');
  assert(replacement);
  const input = {
    importId: args.importId,
    expectedDescriptorHash: current.descriptorHash,
    operations: [
      { kind: 'material.alpha', id, value: { alphaMode: 'BLEND' } },
      { kind: 'material.color', id, value: [0.6, 0.4, 0.3, 0] },
      { kind: 'material.occlusion-strength', id, value: 0 },
      {
        kind: 'material.texture',
        id,
        channel: 'occlusionTexture',
        value: { resourceId: replacement.id, sha256: replacement.sha256 },
      },
    ],
  };
  callImportMcp(root, 'model.import.preview_edit', input, { bundled: true });
  assert.deepEqual(readFileSync(join(root, current.descriptorPath)), before);
  for (const value of [-1, 2, '0'])
    assert.throws(() =>
      service.edit({
        ...input,
        operations: [{ kind: 'material.occlusion-strength', id, value }],
      }),
    );
  assert.deepEqual(readFileSync(join(root, current.descriptorPath)), before);
  const edit = await commit('model.import.edit', input),
    edited = service.query({ importId: args.importId });
  assert.equal(edited.document.materials[0].occlusionTexture?.strength, 0);
  assert.equal(
    edited.document.materials[0].occlusionTexture?.imageHash,
    replacement.sha256,
  );
  const reArgs = { ...args, expectedDescriptorHash: edited.descriptorHash },
    re = service.reimport(reArgs, true),
    applied = await commit('model.import.reimport', {
      ...reArgs,
      expectedSnapshotHash: re.data.report.snapshotHash,
    });
  const retained = service.query({ importId: args.importId });
  assert.deepEqual(
    retained.document.materials[0].occlusionTexture,
    edited.document.materials[0].occlusionTexture,
  );
  assert.equal(retained.document.materials[0].alphaMode, 'BLEND');
  assert.equal(retained.document.materials[0].baseColor[3], 0);
  const worker = await startImportedPreview(
    {
      projectRoot: root,
      importId: args.importId,
      expectedDescriptorHash: retained.descriptorHash,
      inspectorExecutable: player,
    },
    {
      workerUrl: pathToFileURL(
        resolve('dist/electron/import-preview-worker/worker.js'),
      ),
    },
  ).result;
  assert.equal(worker.draw.geometry.materials[0].occlusionTexture?.strength, 0);
  const preview = service.previewData({
    importId: args.importId,
    expectedDescriptorHash: retained.descriptorHash,
  });
  assert.equal(worker.draw.geometry.materials[0].alphaMode, 'BLEND');
  assert.equal(worker.draw.geometry.materials[0].baseColor[3], 0);
  const glb = exportImportedModelGlb({
    modelId: args.modelId,
    name: 'Edited AO',
    sourceHash: retained.descriptorHash,
    document: retained.document,
    images: new Map(
      preview.imageSources.map((image) => [
        image.sha256,
        {
          bytes: Buffer.from(image.bytes),
          mimeType: image.mimeType as 'image/png' | 'image/jpeg',
        },
      ]),
    ),
    inspectorExecutable: player,
  });
  assert.equal(
    (
      readGlbContainer(glb.bytes).document.materials as {
        occlusionTexture: { strength: number };
      }[]
    )[0].occlusionTexture.strength,
    0,
  );
  const exported = (
    readGlbContainer(glb.bytes).document.materials as {
      alphaMode: string;
      pbrMetallicRoughness: { baseColorFactor: number[] };
    }[]
  )[0];
  assert.equal(exported.alphaMode, 'BLEND');
  assert.equal(exported.pbrMetallicRoughness.baseColorFactor[3], 0);
  const remove = await commit('model.import.edit', {
    importId: args.importId,
    expectedDescriptorHash: retained.descriptorHash,
    operations: [
      {
        kind: 'material.texture',
        id,
        channel: 'occlusionTexture',
        value: null,
      },
    ],
  });
  const removed = service.query({ importId: args.importId });
  assert.equal(removed.document.materials[0].occlusionTexture, undefined);
  assert.throws(() =>
    service.edit({
      importId: args.importId,
      expectedDescriptorHash: removed.descriptorHash,
      operations: [{ kind: 'material.occlusion-strength', id, value: 0.5 }],
    }),
  );
  changes.rollback(remove.id);
  changes.rollback(applied.id);
  changes.rollback(edit.id);
  assert.deepEqual(readFileSync(join(root, current.descriptorPath)), before);
  assert.deepEqual(readFileSync(join(root, 'incoming/ao.glb')), original);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        blendModeAndZeroAlpha: true,
        bundledMcpPreview: true,
        invalidAtomic: true,
        replacementKeepsZero: true,
        reimportRetains: true,
        builtWorkerRetains: true,
        exportRetains: true,
        removeAndRollback: true,
        originalBytesUnchanged: true,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ result: 'passed', evidence }));
} finally {
  registry.dispose();
}
