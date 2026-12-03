import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
const source = resolve(process.argv[2] ?? 'artifacts/p44-scene-iMBcZr/project');
const inside = relative(resolve('artifacts'), source);
assert(inside && !inside.startsWith('..') && !isAbsolute(inside));
const evidence = mkdtempSync(resolve('artifacts/p44-direction-package-')),
  root = join(evidence, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
const player = resolve('target/debug/ai-game-player.exe'),
  kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
  playerExecutablePath: player,
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
try {
  const direction = JSON.parse(
    readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
  ).toon.lightDirection;
  assert.deepEqual(direction, [-1, 0, 0]);
  const resource = { path: 'models/toon.model.json', resourceId: 'mesh:toon' };
  const service = new ModelResourceService(root, player),
    before = service.query(resource);
  const proposal = await changes.propose({
    summary: 'Rebuild bound Toon resource with saved local light direction',
    operations: [
      {
        command: 'model.resource.publish',
        input: {
          ...resource,
          expectedSourceHash: before.sourceHash,
          expectedManifestHash: before.manifestHash,
          expectedArtifactHash: before.artifactHash,
        },
      },
    ],
  });
  changes.approve(proposal.id);
  changes.apply(proposal.id);
  const after = new ModelResourceService(root, player).query(resource);
  assert.equal(after.status, 'ready');
  const builder = new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: player,
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  const report = await builder.build('release');
  const compatibility = JSON.parse(
    readFileSync(
      join(report.outputDirectory, 'MODEL-EXPORT-COMPATIBILITY.json'),
      'utf8',
    ),
  );
  assert.equal(compatibility.schemaVersion, '1.0.0');
  assert.equal(compatibility.models.length, 1);
  assert.equal(compatibility.models[0].resourceId, resource.resourceId);
  assert.equal(compatibility.models[0].artifactHash, after.artifactHash);
  assert.deepEqual(
    compatibility.models[0].exportCompatibility,
    after.exportCompatibility,
  );
  assert(report.files['MODEL-EXPORT-COMPATIBILITY.json']);
  assert.equal(
    createHash('sha256').update(readFileSync(report.zipPath)).digest('hex'),
    report.zipSha256,
  );
  const glbs = Object.keys(report.files).filter((path) =>
    path.endsWith('.glb'),
  );
  assert.equal(glbs.length, 1);
  const document = readGlbContainer(
    readFileSync(join(report.outputDirectory, glbs[0])),
  ).document as {
    materials: Array<{
      extras?: { forgepilotToon?: { lightDirection?: number[] } };
    }>;
  };
  assert.deepEqual(
    document.materials[0].extras?.forgepilotToon?.lightDirection,
    direction,
  );
  const run = (args: string[]) => {
    const result = spawnSync(
      join(report.outputDirectory, report.executable),
      [
        '--package',
        join(report.outputDirectory, 'game/player-package.json'),
        ...args,
      ],
      {
        cwd: report.outputDirectory,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 45000,
      },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  };
  assert.equal(run(['--verify']).validatedMeshCount, 1);
  assert.equal(
    run(['--smoke', '3', '--smoke-capture', join(evidence, 'package.png')])
      .capturedGpuFrame,
    true,
  );
  const rebuilt = await new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: player,
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  }).build('release');
  assert.equal(rebuilt.reproducibleCoreHash, report.reproducibleCoreHash);
  assert.equal(rebuilt.files[glbs[0]], report.files[glbs[0]]);
  const result = {
    result: 'passed',
    evidence,
    localDirection: direction,
    resourceReopenReady: true,
    packageGlbPreservesDirection: true,
    packagedCompatibilityReport: true,
    rebuildCoreExact: true,
    zipPath: rebuilt.zipPath,
    zipSha256: rebuilt.zipSha256,
    independentEnvironment: false,
    visualAcceptance: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  registry.dispose();
}
