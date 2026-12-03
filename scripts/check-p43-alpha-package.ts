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
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

// Consume the spatial-alpha fixture; never modify an owner's working project.
const source = resolve(
  process.argv[2] ?? 'artifacts/p43-alpha-texture-2Fiy6x/projects/mask',
);
const rel = relative(resolve('artifacts'), source);
assert(rel && !rel.startsWith('..') && !isAbsolute(rel));
const evidence = mkdtempSync(resolve('artifacts/p43-alpha-package-'));
const root = join(evidence, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (path) =>
    !['out', '.aigame', '.git'].includes(path.split(/[\\/]/).at(-1)!),
});
const player = resolve('target/debug/ai-game-player.exe');
const kernelCliPath = resolve('target/debug/kernelctl.exe');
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
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const commit = async (command: string, input: Record<string, unknown>) => {
  const change = await changes.propose({
    summary: `Alpha package: ${command}`,
    operations: [{ command, input }],
  });
  changes.approve(change.id);
  return changes.apply(change.id);
};
try {
  const resource = {
    path: 'models/mask.model.json',
    resourceId: 'mesh:mask-depth',
  };
  const resources = new ModelResourceService(root, player);
  const before = resources.query(resource);
  await commit('model.resource.publish', {
    ...resource,
    expectedSourceHash: before.sourceHash,
    expectedManifestHash: before.manifestHash,
    expectedArtifactHash: before.artifactHash,
  });
  const published = resources.query(resource);
  assert.equal(published.status, 'ready');
  const glb = readFileSync(join(root, published.artifactPath));
  const document = readGlbContainer(glb).document;
  const materials = document.materials as Array<{
    alphaMode?: string;
    alphaCutoff?: number;
    doubleSided?: boolean;
  }>;
  assert(
    materials.some(
      (row) =>
        row.alphaMode === 'MASK' && row.alphaCutoff === 0.5 && row.doubleSided,
    ),
  );
  const scene = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  ).entry.scene;
  await commit('scene.object.create', {
    scene,
    id: 'test:mask',
    name: 'Alpha depth mesh',
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:mask',
    type: 'render:mesh3d',
    data: {},
  });
  const sceneBytes = readFileSync(join(root, scene));
  const component = JSON.parse(sceneBytes.toString())
    .objects.find((row: { id: string }) => row.id === 'test:mask')
    .components.find((row: { type: string }) => row.type === 'render:mesh3d');
  await commit('model.resource.bind', {
    ...resource,
    scene,
    objectId: 'test:mask',
    componentId: component.id,
    expectedSceneHash: hash(sceneBytes),
    expectedSourceHash: published.sourceHash,
    expectedManifestHash: published.manifestHash,
    expectedArtifactHash: published.artifactHash,
  });
  await commit('scene.object.create', {
    scene,
    id: 'test:camera',
    name: 'Alpha test camera',
  });
  const camera = JSON.parse(
    readFileSync(join(root, scene), 'utf8'),
  ).objects.find((row: { id: string }) => row.id === 'test:camera');
  await commit('scene.component.update', {
    scene,
    objectId: camera.id,
    componentId: camera.components.find(
      (row: { type: string }) => row.type === 'core:transform3d',
    ).id,
    data: {
      position: { x: 0, y: 0, z: 4 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
  });
  await commit('scene.component.add', {
    scene,
    objectId: camera.id,
    type: 'render:camera3d',
    data: { primary: true, fieldOfView: 45 },
  });
  const build = new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: player,
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  const report = await build.build('release');
  assert.equal(hash(readFileSync(report.zipPath)), report.zipSha256);
  const verification = spawnSync(
    join(report.outputDirectory, report.executable),
    [
      '--package',
      join(report.outputDirectory, 'game/player-package.json'),
      '--verify',
    ],
    {
      cwd: report.outputDirectory,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
    },
  );
  assert.equal(
    verification.status,
    0,
    verification.stderr || verification.stdout,
  );
  assert.equal(JSON.parse(verification.stdout).validatedMeshCount, 1);
  const capture = join(evidence, 'package.png');
  const smoke = spawnSync(
    join(report.outputDirectory, report.executable),
    [
      '--package',
      join(report.outputDirectory, 'game/player-package.json'),
      '--smoke',
      '3',
      '--smoke-capture',
      capture,
    ],
    {
      cwd: report.outputDirectory,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
    },
  );
  assert.equal(smoke.status, 0, smoke.stderr || smoke.stdout);
  assert.equal(JSON.parse(smoke.stdout).capturedGpuFrame, true);
  const pixels = readRgbaCapture(capture).pixels;
  let red = 0,
    blue = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = pixels.subarray(i, i + 3);
    if (r > 60 && r > g * 2 && r > b * 2) red++;
    if (b > 60 && b > r * 2 && b > g * 2) blue++;
  }
  assert(
    red > 1000 && blue > 1000 && red / blue > 0.7 && red / blue < 1.4,
    JSON.stringify({ red, blue }),
  );
  const result = {
    gate: 'P43 alpha scene publication and release package',
    result: 'passed',
    evidence,
    zipPath: report.zipPath,
    zipSha256: report.zipSha256,
    materialMaskPreserved: true,
    sceneBindingApplied: true,
    packagedPlayerValidatedMeshCount: 1,
    packageGpuCapture: capture,
    red,
    blue,
  };
  writeFileSync(
    join(evidence, 'evidence.json'),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
} finally {
  registry.dispose();
}
