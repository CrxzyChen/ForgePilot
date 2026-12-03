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
const evidence = mkdtempSync(resolve('artifacts/p44-pbr-import-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p43-normal-authoring-XJ8fqT/projects/normal'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
mkdirSync(join(root, 'incoming'));
const textureMode = process.argv.includes('--texture');
const original = readFileSync(
  resolve(
    textureMode
      ? 'artifacts/p44-pbr-texture-lLAP75/mapped.glb'
      : 'artifacts/p44-pbr-native-4YGcKq/metal-polished.glb',
  ),
);
writeFileSync(join(root, 'incoming/metal.glb'), original);
const player = resolve('target/debug/ai-game-player.exe'),
  registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    playerExecutablePath: player,
  }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  }),
  service = new ModelImportService(root, player);
const commit = async (command: string, input: Record<string, unknown>) => {
  const c = await changes.propose({
    summary: 'PBR import editing acceptance',
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  return c;
};
try {
  const args = {
    importId: 'import:pbr',
    modelId: 'model:pbr',
    resourceId: 'mesh:pbr',
    sourcePath: 'incoming/metal.glb',
    files: ['incoming/metal.glb'],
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
  const input = {
    importId: args.importId,
    expectedDescriptorHash: current.descriptorHash,
    operations: [
      { kind: 'material.pbr', id, value: { metallic: 0.7, roughness: 0.8 } },
      ...(textureMode
        ? [
            {
              kind: 'material.texture',
              id,
              channel: 'metallicRoughnessTexture',
              value: { resourceId: replacement.id, sha256: replacement.sha256 },
            },
          ]
        : []),
    ],
  };
  callImportMcp(root, 'model.import.preview_edit', input, {
    bundled: process.argv.includes('--bundled'),
  });
  assert.deepEqual(readFileSync(join(root, current.descriptorPath)), before);
  assert.throws(() =>
    service.edit({
      ...input,
      operations: [
        { kind: 'material.pbr', id, value: { metallic: 2, roughness: 0 } },
      ],
    }),
  );
  const edit = await commit('model.import.edit', input),
    edited = service.query({ importId: args.importId });
  assert.deepEqual(edited.document.materials[0].pbr, {
    metallic: 0.7,
    roughness: 0.8,
  });
  const reArgs = { ...args, expectedDescriptorHash: edited.descriptorHash },
    re = service.reimport(reArgs, true),
    applied = await commit('model.import.reimport', {
      ...reArgs,
      expectedSnapshotHash: re.data.report.snapshotHash,
    });
  const retained = service.query({ importId: args.importId });
  assert.deepEqual(retained.document.materials[0].pbr, {
    metallic: 0.7,
    roughness: 0.8,
  });
  if (textureMode)
    assert.equal(
      retained.document.materials[0].metallicRoughnessTexture?.imageHash,
      replacement.sha256,
    );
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
  assert.deepEqual(worker.draw.geometry.materials[0].pbr, {
    metallic: 0.7,
    roughness: 0.8,
  });
  const preview = service.previewData({
    importId: args.importId,
    expectedDescriptorHash: retained.descriptorHash,
  });
  if (textureMode)
    assert(worker.draw.geometry.materials[0].metallicRoughnessTexture);
  const glb = exportImportedModelGlb({
    modelId: args.modelId,
    name: 'Edited',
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
  const material = (
    readGlbContainer(glb.bytes).document.materials as {
      pbrMetallicRoughness: {
        metallicFactor: number;
        roughnessFactor: number;
        metallicRoughnessTexture?: unknown;
      };
    }[]
  )[0];
  assert.equal(material.pbrMetallicRoughness.metallicFactor, 0.7);
  assert.equal(material.pbrMetallicRoughness.roughnessFactor, 0.8);
  if (textureMode)
    assert(material.pbrMetallicRoughness.metallicRoughnessTexture);
  const remove = await commit('model.import.edit', {
    importId: args.importId,
    expectedDescriptorHash: retained.descriptorHash,
    operations: [{ kind: 'material.pbr', id, value: null }],
  });
  assert.equal(
    service.query({ importId: args.importId }).document.materials[0].pbr,
    undefined,
  );
  changes.rollback(remove.id);
  changes.rollback(applied.id);
  changes.rollback(edit.id);
  assert.deepEqual(readFileSync(join(root, current.descriptorPath)), before);
  assert.deepEqual(readFileSync(join(root, 'incoming/metal.glb')), original);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        previewNoWrite: true,
        reimportRetains: true,
        builtWorkerRetains: true,
        exportRetains: true,
        removeAndRollback: true,
        originalBytesUnchanged: true,
        visualAcceptance: false,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ result: 'passed', evidence }));
} finally {
  registry.dispose();
}
