import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { MODEL_GENERATOR_VERSION } from '../studio/model/model-types.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { materialChannels } from '../studio/model/material-channels.ts';
import { parseMaterialSource } from '../studio/model/material-source.ts';

const evidence = mkdtempSync(resolve('artifacts/p44-material-slot-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p44-toon-4LQPwp/projects/toon'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
const path = 'models/toon.model.json',
  source = readFileSync(join(root, path), 'utf8'),
  recipe = JSON.parse(source);
const material = {
  id: recipe.materials[0].id,
  name: 'Resolved shader channels',
  baseColor: [0.3, 0.2, 0.1, 1],
  doubleSided: true,
  alphaMode: 'MASK',
  alphaCutoff: 0.4,
  toon: {
    threshold: 0.5,
    softness: 0.1,
    shadowColor: [0.2, 0.2, 0.3],
    bands: 4,
    lightDirection: [-1, 0.2, 0.4],
  },
  outline: { width: 0.02, color: [0.01, 0.01, 0.01] },
  emissiveFactor: [0.1, 0.2, 0.3],
};
if (process.argv.includes('--pbr')) {
  delete (material as { toon?: unknown }).toon;
  Object.assign(material, { pbr: { metallic: 1, roughness: 0.3 } });
}
const channelSource = parseMaterialSource(
    JSON.stringify({
      schemaVersion: '1.0.0',
      materialId: 'material:test',
      name: 'Test',
      baseColor: [1, 1, 1, 1],
      pbr: { metallic: 0.8, roughness: 0.4 },
      normalTexture: { resourceId: 'image:test', scale: 2 },
    }),
  ),
  channels = materialChannels(channelSource);
assert.deepEqual(channels.pbr, channelSource.pbr);
assert.deepEqual(channels.normalTexture, channelSource.normalTexture);
assert(!('materialId' in channels) && !('name' in channels));
channels.normalTexture!.scale = 0;
assert.equal(channelSource.normalTexture!.scale, 2);
const operations = [{ kind: 'material.set', material }],
  input = { path, expectedSourceHash: modelSourceHash(source), operations };
const expected = applyModelOperations(source, operations);
assert.deepEqual(JSON.parse(expected).materials[0], material);
for (const patch of [
  { emissiveFactor: [2, 0, 0] },
  { toon: { ...material.toon, bands: 9 } },
  { toon: { ...material.toon, lightDirection: [0, 0, 0] } },
  { outline: { ...material.outline, width: -1 } },
  { privateHandle: 0 },
])
  assert.throws(() =>
    applyModelOperations(source, [
      { kind: 'material.set', material: { ...material, ...patch } },
    ]),
  );
const old = JSON.stringify({
  ...recipe,
  schemaVersion: '1.0.0',
  generatorVersion: MODEL_GENERATOR_VERSION,
  materials: [{ id: material.id, name: 'Old', baseColor: [1, 1, 1, 1] }],
});
assert.throws(() => applyModelOperations(old, operations));
assert.deepEqual(
  JSON.parse(
    applyModelOperations(old, [
      { kind: 'model.upgrade', schemaVersion: '1.1.0' },
      ...operations,
    ]),
  ).materials[0],
  material,
);
const kernelCliPath = resolve('target/debug/kernelctl.exe'),
  registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  });
try {
  for (const bundled of [
    false,
    ...(process.argv.includes('--bundled') ? [true] : []),
  ]) {
    const preview = callImportMcp<{
      files: { after: Array<{ path: string }> };
    }>(root, 'model.preview', { command: 'model.edit', input }, { bundled });
    assert(preview.files.after.some((file) => file.path === path));
    assert.equal(readFileSync(join(root, path), 'utf8'), source);
  }
  const change = await changes.propose({
    summary: 'Preserve shader channels in material slot',
    operations: [{ command: 'model.edit', input }],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  assert.deepEqual(
    JSON.parse(readFileSync(join(root, path), 'utf8')).materials[0],
    material,
  );
  changes.rollback(change.id);
  assert.equal(readFileSync(join(root, path), 'utf8'), source);
  // Leave an isolated, all-channel shared source for the real copy/detach UI test.
  const sharedPath = 'assets/materials/toon.material.json',
    shared = registry.execute('material.query', { path: sharedPath }).data as {
      sourceHash: string;
      manifestHash: string;
    };
  const { id: _slot, ...channels } = material;
  const sharedChange = await changes.propose({
    summary: 'Prepare isolated shader binding fixture',
    operations: [
      {
        command: 'material.edit',
        input: {
          path: sharedPath,
          expectedSourceHash: shared.sourceHash,
          expectedManifestHash: shared.manifestHash,
          material: {
            ...channels,
            schemaVersion: '1.0.0',
            materialId: 'material:toon',
          },
        },
      },
    ],
  });
  changes.approve(sharedChange.id);
  changes.apply(sharedChange.id);
  const result = {
    result: 'passed',
    evidence,
    sourceMcpPreview: true,
    bundledMcpPreview: process.argv.includes('--bundled'),
    slotChannels: true,
    unknownAndInvalidRejected: true,
    explicitUpgrade: true,
    exactRollback: true,
    copilotAuthored: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  registry.dispose();
}
