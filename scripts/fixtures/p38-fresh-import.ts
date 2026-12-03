import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../../studio/model/model-import-service.ts';

/** Independent four-face fixture; deliberately does not use ForgePilot's exporter. */
export async function freshObservationImport(format: string) {
  assert(['glb', 'gltf', 'obj'].includes(format));
  const scratch = mkdtempSync(join(tmpdir(), `p38-fresh-${format}-`));
  mkdirSync(join(scratch, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(scratch, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: join(scratch, 'projects'),
    directoryName: 'game',
    name: `Fresh ${format} observation`,
    preset: 'empty-3d',
    initializeGit: false,
  });
  mkdirSync(join(root, 'incoming'));
  const positions = [0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0, 1];
  const indices = [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3];
  const bytes = Buffer.alloc(72);
  positions.forEach((value, i) => bytes.writeFloatLE(value, i * 4));
  indices.forEach((value, i) => bytes.writeUInt16LE(value, 48 + i * 2));
  const document = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Tetrahedron', mesh: 0 }],
    meshes: [
      {
        primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }],
      },
    ],
    materials: [
      {
        name: 'Red',
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [1, 0, 0, 1],
          metallicFactor: 0,
          roughnessFactor: 1,
        },
      },
    ],
    buffers: [
      { byteLength: 72, ...(format === 'gltf' ? { uri: 'geometry.bin' } : {}) },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 48 },
      { buffer: 0, byteOffset: 48, byteLength: 24 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 4,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [3, 2, 1],
      },
      { bufferView: 1, componentType: 5123, count: 12, type: 'SCALAR' },
    ],
  };
  const files: string[] = [];
  const put = (name: string, content: string | Buffer) => {
    const path = `incoming/${name}`;
    writeFileSync(join(root, path), content);
    files.push(path);
  };
  if (format === 'obj') {
    put(
      'model.obj',
      'mtllib model.mtl\no Tetrahedron\n' +
        Array.from(
          { length: 4 },
          (_, i) => `v ${positions.slice(i * 3, i * 3 + 3).join(' ')}`,
        ).join('\n') +
        '\nusemtl Red\n' +
        Array.from(
          { length: 4 },
          (_, i) =>
            `f ${indices
              .slice(i * 3, i * 3 + 3)
              .map((index) => index + 1)
              .join(' ')}`,
        ).join('\n') +
        '\n',
    );
    put('model.mtl', 'newmtl Red\nKd 1 0 0\n');
  } else if (format === 'gltf') {
    put('model.gltf', JSON.stringify(document));
    put('geometry.bin', bytes);
  } else {
    const source = Buffer.from(JSON.stringify(document));
    const json = Buffer.alloc(Math.ceil(source.length / 4) * 4, 32);
    source.copy(json);
    const glb = Buffer.alloc(28 + json.length + bytes.length);
    glb.writeUInt32LE(0x46546c67, 0);
    glb.writeUInt32LE(2, 4);
    glb.writeUInt32LE(glb.length, 8);
    glb.writeUInt32LE(json.length, 12);
    glb.writeUInt32LE(0x4e4f534a, 16);
    json.copy(glb, 20);
    glb.writeUInt32LE(bytes.length, 20 + json.length);
    glb.writeUInt32LE(0x004e4942, 24 + json.length);
    bytes.copy(glb, 28 + json.length);
    put('model.glb', glb);
  }
  const kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  });
  const service = new ModelImportService(
    root,
    resolve('target/debug/ai-game-player.exe'),
  );
  const input = {
    importId: 'import:observation',
    modelId: 'model:observation',
    resourceId: 'asset:observation',
    sourcePath: `incoming/model.${format}`,
    files,
    missingNormals: 'generate-flat',
    materialPolicy: 'base-color-only',
    ...(format === 'obj'
      ? { objSettings: { metersPerUnit: 1, upAxis: 'Y' } }
      : {}),
  };
  const inspection = service.inspect(input);
  assert.equal(inspection.status, 'preview', JSON.stringify(inspection.report));
  const proposal = await changes.propose({
    summary: 'Import independent observation fixture',
    operations: [
      {
        command: 'model.import.create',
        input: {
          ...input,
          license: 'CC0-1.0',
          expectedSnapshotHash: inspection.report.snapshotHash,
          expectedSettingsHash: inspection.report.settingsHash,
        },
      },
    ],
  });
  changes.approve(proposal.id); // Test controller approval; not an agent self-approval tool.
  changes.apply(proposal.id);
  return root;
}
