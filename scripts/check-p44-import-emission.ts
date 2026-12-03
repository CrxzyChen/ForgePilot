import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { checkImportEmissionPackage } from './fixtures/check-import-emission-package.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-import-emission-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p44-scene-FpC2OD/project'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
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
    summary: 'Imported emission channel verification',
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  return c;
};
try {
  const assets = JSON.parse(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ).assets,
    mesh = assets.find((a: { id: string }) => a.id === 'mesh:toon'),
    image = assets.find((a: { id: string }) => a.id === 'image:base');
  const bytes = readFileSync(join(root, mesh.path));
  mkdirSync(join(root, 'incoming'));
  writeFileSync(join(root, 'incoming/emission.glb'), bytes);
  const args = {
    importId: 'import:emission',
    modelId: 'model:import-emission',
    resourceId: 'mesh:import-emission',
    sourcePath: 'incoming/emission.glb',
    files: ['incoming/emission.glb'],
    license: 'test-generated',
  };
  const inspected = service.inspect(args);
  assert.equal(inspected.status, 'preview');
  await commit('model.import.create', {
    ...args,
    expectedSnapshotHash: inspected.report.snapshotHash,
  });
  const original = service.query({ importId: args.importId }),
    id = original.document.materials[0].id,
    descriptor = readFileSync(join(root, original.descriptorPath));
  const input = {
    importId: args.importId,
    expectedDescriptorHash: original.descriptorHash,
    operations: [
      {
        kind: 'material.texture',
        id,
        channel: 'emissiveTexture',
        value: { resourceId: image.id, sha256: image.sha256 },
      },
      { kind: 'material.emissive', id, value: [0.2, 0.4, 0.6] },
    ],
  };
  for (const bundled of [
    false,
    ...(process.argv.includes('--bundled') ? [true] : []),
  ]) {
    callImportMcp(root, 'model.import.preview_edit', input, { bundled });
    assert.deepEqual(
      readFileSync(join(root, original.descriptorPath)),
      descriptor,
    );
  }
  const edit = await commit('model.import.edit', input),
    edited = service.query({ importId: args.importId });
  assert.equal(
    edited.document.materials[0].emissiveTexture!.imageHash,
    image.sha256,
  );
  assert.deepEqual(
    edited.document.materials[0].emissiveFactor,
    [0.2, 0.4, 0.6],
  );
  assert.deepEqual(
    edited.document.materials[0].baseColorTexture,
    original.document.materials[0].baseColorTexture,
  );
  const response = await registry.executeAsync('model.observe', {
    path: edited.descriptorPath,
    expectedSourceHash: edited.descriptorHash,
    views: ['front'],
  });
  writeFileSync(
    join(evidence, 'edited.png'),
    Buffer.from(
      (response.data as { images: { data: string }[] }).images[0].data,
      'base64',
    ),
  );
  const pixels = readRgbaCapture(join(evidence, 'edited.png')).pixels;
  let blue = 0;
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i] < 3 && pixels[i + 1] < 3 && pixels[i + 2] > 100) blue++;
  assert(blue > 1000);
  const imageBytes = readFileSync(join(root, image.path));
  try {
    writeFileSync(join(root, image.path), Buffer.from('changed externally'));
    assert.equal(
      service.query({ importId: args.importId }).document.materials[0]
        .emissiveTexture!.imageHash,
      image.sha256,
    );
  } finally {
    writeFileSync(join(root, image.path), imageBytes);
  }
  const reimportArgs = {
      ...args,
      expectedDescriptorHash: edited.descriptorHash,
    },
    preview = service.reimport(reimportArgs, true);
  assert.equal(preview.data.status, 'ready-to-reimport');
  assert.equal(
    preview.data.document!.materials[0].emissiveTexture!.imageHash,
    image.sha256,
  );
  const reimport = await commit('model.import.reimport', {
    ...reimportArgs,
    expectedSnapshotHash: preview.data.report.snapshotHash,
  });
  assert.deepEqual(
    service.query({ importId: args.importId }).document.materials[0]
      .emissiveFactor,
    [0.2, 0.4, 0.6],
  );
  const delivery = process.argv.includes('--package')
    ? await checkImportEmissionPackage(
        root,
        evidence,
        original.descriptorPath,
        changes,
        image.sha256,
      )
    : null;
  changes.rollback(reimport.id);
  changes.rollback(edit.id);
  assert.deepEqual(
    readFileSync(join(root, original.descriptorPath)),
    descriptor,
  );
  assert.deepEqual(readFileSync(join(root, args.sourcePath)), bytes);
  const result = {
    result: 'passed',
    evidence,
    root,
    descriptorPath: original.descriptorPath,
    sourceAndBundledMcp: process.argv.includes('--bundled'),
    baseColorUnchanged: true,
    bluePixels: blue,
    immutableImageSnapshot: true,
    reimportRetainsEmission: true,
    delivery,
    exactRollback: true,
    copilotAuthored: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  registry.dispose();
}
