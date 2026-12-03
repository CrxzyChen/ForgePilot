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
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { startImportedPreview } from '../studio/model/model-import-preview-executor.ts';
import { pathToFileURL } from 'node:url';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p43-normal-import-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p43-normal-authoring-XJ8fqT/projects/normal'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
mkdirSync(join(root, 'incoming'));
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
    summary: 'Normal import fidelity check',
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  return c;
};
try {
  const original = readFileSync(
      resolve('artifacts/p43-normal-authoring-XJ8fqT/normal.glb'),
    ),
    container = readGlbContainer(original);
  const doc = structuredClone(container.document) as {
    buffers: { uri?: string; byteLength: number }[];
    meshes: { primitives: { attributes: Record<string, number> }[] }[];
  };
  doc.buffers[0].uri = 'mesh.bin';
  for (const mesh of doc.meshes)
    for (const primitive of mesh.primitives)
      delete primitive.attributes.TANGENT;
  writeFileSync(join(root, 'incoming/generated.gltf'), JSON.stringify(doc));
  writeFileSync(
    join(root, 'incoming/mesh.bin'),
    container.binary!.slice(0, doc.buffers[0].byteLength),
  );
  writeFileSync(join(root, 'incoming/authored.glb'), original);
  const results = [];
  for (const mode of ['authored', 'generated']) {
    const sourcePath = `incoming/${mode}.${mode === 'authored' ? 'glb' : 'gltf'}`,
      files =
        mode === 'authored' ? [sourcePath] : [sourcePath, 'incoming/mesh.bin'];
    const args = {
      importId: `import:${mode}`,
      modelId: `model:${mode}`,
      resourceId: `mesh:${mode}`,
      sourcePath,
      files,
      license: 'test-generated',
    };
    const inspected = service.inspect(args);
    assert.equal(inspected.status, 'preview');
    assert(!inspected.report.limitations.includes('NORMAL_TEXTURE'));
    await commit('model.import.create', {
      ...args,
      expectedSnapshotHash: inspected.report.snapshotHash,
    });
    const current = service.query({ importId: args.importId }),
      descriptor = readFileSync(join(root, current.descriptorPath)),
      material = current.document.materials[0];
    assert.equal(material.normalTexture?.scale, 1);
    assert(
      current.document.meshes.every((mesh) => mesh.geometry.tangents?.length),
    );
    if (mode === 'generated')
      assert(
        current.report.conversions.includes('GENERATED_MIKKTSPACE_TANGENTS'),
      );
    const preview = service.previewData({
      importId: args.importId,
      expectedDescriptorHash: current.descriptorHash,
    });
    if (process.argv.includes('--bundled')) {
      const worker = await startImportedPreview(
        {
          projectRoot: root,
          importId: args.importId,
          expectedDescriptorHash: current.descriptorHash,
          inspectorExecutable: player,
        },
        {
          workerUrl: pathToFileURL(
            resolve('dist/electron/import-preview-worker/worker.js'),
          ),
        },
      ).result;
      assert.deepEqual(worker.materials, current.document.materials);
      assert(
        worker.draw.geometry.meshes.every((mesh) => mesh.tangents?.length),
      );
    }
    const exported = exportImportedModelGlb({
      modelId: args.modelId,
      name: mode,
      sourceHash: current.descriptorHash,
      document: preview.document,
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
    writeFileSync(join(evidence, `${mode}.glb`), exported.bytes);
    const roundtrip = planGltfImport({
      importId: `import:roundtrip-${mode}`,
      sourcePath: 'model.glb',
      files: new Map([['model.glb', exported.bytes]]),
      inspectorExecutable: player,
    });
    assert(roundtrip.document);
    assert.deepEqual(
      roundtrip.document.materials[0].normalTexture,
      material.normalTexture,
    );
    assert.deepEqual(
      roundtrip.document.meshes[0].geometry.tangents,
      current.document.meshes[0].geometry.tangents,
    );
    const observation = await registry.executeAsync('model.observe', {
      path: current.descriptorPath,
      expectedSourceHash: current.descriptorHash,
      views: ['front'],
    });
    const capture = join(evidence, `${mode}.png`);
    writeFileSync(
      capture,
      Buffer.from(
        (observation.data as { images: { data: string }[] }).images[0].data,
        'base64',
      ),
    );
    assert.deepEqual(
      readRgbaCapture(capture).pixels,
      readRgbaCapture(
        resolve('artifacts/p43-normal-authoring-XJ8fqT/normal.png'),
      ).pixels,
    );
    const image = JSON.parse(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ).assets.find((asset: { id: string }) => asset.id === 'image:normal');
    const editInput = {
      importId: args.importId,
      expectedDescriptorHash: current.descriptorHash,
      operations: [
        { kind: 'material.rename', id: material.id, value: 'Normal retained' },
        {
          kind: 'material.texture',
          id: material.id,
          channel: 'normalTexture',
          value: { resourceId: image.id, sha256: image.sha256 },
        },
        { kind: 'material.normal-scale', id: material.id, value: 0 },
      ],
    };
    callImportMcp(root, 'model.import.preview_edit', editInput, {
      bundled: process.argv.includes('--bundled'),
    });
    assert.deepEqual(
      readFileSync(join(root, current.descriptorPath)),
      descriptor,
    );
    const rename = await commit('model.import.edit', editInput);
    const edited = service.query({ importId: args.importId }),
      reArgs = { ...args, expectedDescriptorHash: edited.descriptorHash },
      re = service.reimport(reArgs, true);
    assert.equal(re.data.status, 'ready-to-reimport');
    const applied = await commit('model.import.reimport', {
      ...reArgs,
      expectedSnapshotHash: re.data.report.snapshotHash,
    });
    const retained = service.query({ importId: args.importId });
    assert.equal(retained.document.materials[0].name, 'Normal retained');
    assert.equal(retained.document.materials[0].normalTexture?.scale, 0);
    assert.equal(
      retained.document.materials[0].normalTexture?.imageHash,
      image.sha256,
    );
    const zeroObservation = await registry.executeAsync('model.observe', {
      path: retained.descriptorPath,
      expectedSourceHash: retained.descriptorHash,
      views: ['front'],
    });
    const zeroPath = join(evidence, `${mode}-zero.png`);
    writeFileSync(
      zeroPath,
      Buffer.from(
        (zeroObservation.data as { images: { data: string }[] }).images[0].data,
        'base64',
      ),
    );
    assert.deepEqual(
      readRgbaCapture(zeroPath).pixels,
      readRgbaCapture(resolve('artifacts/p43-normal-authoring-XJ8fqT/zero.png'))
        .pixels,
    );
    changes.rollback(applied.id);
    changes.rollback(rename.id);
    assert.deepEqual(
      readFileSync(join(root, current.descriptorPath)),
      descriptor,
    );
    if (mode === 'authored') {
      const localInput = {
        importId: args.importId,
        expectedDescriptorHash: current.descriptorHash,
        operations: [
          {
            kind: 'node.add-parametric',
            id: 'part:local-normal',
            value: {
              name: 'Local normal sphere',
              parentId: null,
              materialId: material.id,
              geometry: { kind: 'sphere', radius: 0.4, segments: 16, rings: 8 },
              parameters: [],
            },
          },
          {
            kind: 'node.geometry',
            id: 'part:local-normal',
            value: {
              geometry: { kind: 'sphere', radius: 0.6, segments: 16, rings: 8 },
              parameters: [],
            },
          },
        ],
      };
      callImportMcp(root, 'model.import.preview_edit', localInput, {
        bundled: process.argv.includes('--bundled'),
      });
      const local = await commit('model.import.edit', localInput),
        localQuery = service.query({ importId: args.importId });
      const localMesh = localQuery.document.meshes.find(
        (mesh) => mesh.partId === 'part:local-normal',
      );
      assert(localMesh?.geometry.tangents?.length);
      assert.equal(
        localQuery.document.meshes.length,
        current.document.meshes.length + 1,
      );
      const localObservation = await registry.executeAsync('model.observe', {
        path: localQuery.descriptorPath,
        expectedSourceHash: localQuery.descriptorHash,
        views: ['perspective'],
      });
      writeFileSync(
        join(evidence, 'local-normal-sphere.png'),
        Buffer.from(
          (localObservation.data as { images: { data: string }[] }).images[0]
            .data,
          'base64',
        ),
      );
      changes.rollback(local.id);
      assert.deepEqual(
        readFileSync(join(root, current.descriptorPath)),
        descriptor,
      );
    }
    results.push({
      mode,
      tangentCount: current.document.meshes[0].geometry.tangents!.length,
      normalRetained: true,
      reimportPreservesEdit: true,
      exportRoundtrip: true,
      rollbackExact: true,
      nativePixelsMatchSource: true,
    });
  }
  assert.deepEqual(readFileSync(join(root, 'incoming/authored.glb')), original);
  console.log(
    JSON.stringify({
      result: 'passed',
      evidence,
      results,
      visualAcceptance: false,
    }),
  );
} finally {
  registry.dispose();
}
