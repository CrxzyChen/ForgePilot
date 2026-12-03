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
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { ModelImportResourceService } from '../studio/model/model-import-resource-service.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const evidence = mkdtempSync(resolve('artifacts/p44-export-resource-'));
const root = join(evidence, 'project');
cpSync(resolve('artifacts/p44-material-slot-10evSO/project'), root, {
  recursive: true,
  filter: (path) =>
    !['.git', '.aigame', 'out'].includes(path.split(/[\\/]/).at(-1)!),
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const playerExecutablePath = resolve('target/debug/ai-game-player.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
  playerExecutablePath,
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
const modes = process.argv.includes('--bundled') ? [false, true] : [false];
const query = (input: Record<string, unknown>, imported = false) =>
  imported
    ? new ModelImportResourceService(root, playerExecutablePath).query(input)
    : new ModelResourceService(root, playerExecutablePath).query(input);
const publish = async (input: Record<string, unknown>, imported = false) => {
  const before = query(input, imported);
  assert(before.exportCompatibility);
  for (const bundled of modes) {
    const result = callImportMcp<typeof before>(
      root,
      'model.resource.query',
      input,
      { bundled },
    );
    assert.deepEqual(result.exportCompatibility, before.exportCompatibility);
    assert.equal(result.sourceHash, before.sourceHash);
  }
  const args = {
    ...input,
    expectedSourceHash: before.sourceHash,
    expectedManifestHash: before.manifestHash,
    expectedArtifactHash: before.artifactHash,
  };
  for (const bundled of modes) {
    const proposed = callImportMcp<{ id: string }>(
      root,
      'change.propose',
      {
        summary: 'Inspect export compatibility before publishing',
        operations: [{ command: 'model.resource.publish', input: args }],
      },
      { bundled },
    );
    const preview = callImportMcp<{
      files: Array<{ afterText: string | null }>;
    }>(root, 'change.read', { id: proposed.id }, { bundled });
    const settings = preview.files
      .map((file) => {
        try {
          return JSON.parse(file.afterText ?? 'null');
        } catch {
          return null;
        }
      })
      .find((file) => file?.exportCompatibility);
    assert.deepEqual(settings?.exportCompatibility, before.exportCompatibility);
    assert.equal(query(input, imported).manifestHash, before.manifestHash);
  }
  const change = await changes.propose({
    summary: 'Verify export compatibility publication',
    operations: [{ command: 'model.resource.publish', input: args }],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  const after = query(input, imported);
  assert.equal(after.status, 'ready');
  assert(after.metadata);
  const settings = JSON.parse(
    readFileSync(join(root, after.metadata.importSettings), 'utf8'),
  );
  assert.deepEqual(settings.exportCompatibility, before.exportCompatibility);
  if (!imported)
    assert.equal(settings.materialSubset, 'forgepilot-static-materials-v1');
  changes.rollback(change.id);
  assert.equal(query(input, imported).manifestHash, before.manifestHash);
  assert.equal(query(input, imported).artifactHash, before.artifactHash);
  const repeated = await changes.propose({
    summary: 'Publish verified export report',
    operations: [{ command: 'model.resource.publish', input: args }],
  });
  changes.approve(repeated.id);
  changes.apply(repeated.id);
  return query(input, imported);
};
try {
  const recipe = await publish({
    path: 'models/toon.model.json',
    resourceId: 'mesh:toon',
  });
  assert(
    recipe.exportCompatibility!.materials.some((material) =>
      material.warnings.some(
        (warning) => warning.code === 'TOON_IGNORED_BY_STANDARD_VIEWER',
      ),
    ),
  );
  const sourcePath = join(root, 'models/toon.model.json');
  const sourceBytes = readFileSync(sourcePath);
  const artifactPath = join(root, recipe.artifactPath);
  const artifactBytes = readFileSync(artifactPath);
  writeFileSync(sourcePath, '{}');
  const invalidSource = query({
    path: 'models/toon.model.json',
    resourceId: 'mesh:toon',
  });
  assert.equal(invalidSource.status, 'invalid');
  assert.equal(invalidSource.exportCompatibility, null);
  assert(invalidSource.diagnostics.length > 0);
  writeFileSync(sourcePath, sourceBytes);
  writeFileSync(artifactPath, Buffer.from('corrupted regression artifact'));
  const invalidArtifact = query({
    path: 'models/toon.model.json',
    resourceId: 'mesh:toon',
  });
  assert.equal(invalidArtifact.status, 'invalid');
  assert(invalidArtifact.diagnostics.length > 0);
  // Current authoring remains valid; its report must not imply the corrupt artifact is ready.
  assert.deepEqual(
    invalidArtifact.exportCompatibility,
    recipe.exportCompatibility,
  );
  writeFileSync(artifactPath, artifactBytes);
  assert.equal(
    query({ path: 'models/toon.model.json', resourceId: 'mesh:toon' }).status,
    'ready',
  );
  mkdirSync(join(root, 'incoming'), { recursive: true });
  writeFileSync(
    join(root, 'incoming/report.glb'),
    readFileSync(join(root, recipe.artifactPath)),
  );
  const imports = new ModelImportService(root, playerExecutablePath);
  const args = {
    importId: 'import:report',
    modelId: 'model:report',
    resourceId: 'mesh:report',
    sourcePath: 'incoming/report.glb',
    files: ['incoming/report.glb'],
    license: 'test-generated',
  };
  const inspected = imports.inspect(args);
  assert.equal(inspected.status, 'preview');
  const change = await changes.propose({
    summary: 'Import locally generated regression asset',
    operations: [
      {
        command: 'model.import.create',
        input: {
          ...args,
          expectedSnapshotHash: inspected.report.snapshotHash,
          expectedSettingsHash: inspected.report.settingsHash,
        },
      },
    ],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  const imported = imports.query({ importId: args.importId });
  const result = await publish(
    { path: imported.descriptorPath, resourceId: args.resourceId },
    true,
  );
  assert(
    result.exportCompatibility!.materials.some((material) =>
      material.warnings.some(
        (warning) => warning.code === 'TOON_IGNORED_BY_STANDARD_VIEWER',
      ),
    ),
  );
  const report = {
    result: 'passed',
    evidence,
    recipeAndImported: true,
    sourceMcp: true,
    bundledMcp: modes.includes(true),
    previewNoWrite: true,
    persistedReport: true,
    exactRollbackHashes: true,
    invalidSourceAndArtifactRecovery: true,
    copilotAuthored: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  registry.dispose();
}
