import assert from 'node:assert/strict';
import {
  cpSync,
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, relative, isAbsolute, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
assert(process.argv[2], 'Pass normal-authoring project path');
const source = resolve(process.argv[2]),
  rel = relative(resolve('artifacts'), source);
assert(rel && !rel.startsWith('..') && !isAbsolute(rel));
const evidence = mkdtempSync(resolve('artifacts/p43-normal-package-')),
  root = join(evidence, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (path) =>
    !['.git', '.aigame', 'out'].includes(path.split(/[\\/]/).at(-1)!),
});
const player = resolve('target/debug/ai-game-player.exe'),
  kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: player,
  }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  });
const commit = async (command: string, input: Record<string, unknown>) => {
  const change = await changes.propose({
    summary: 'Normal material package validation',
    operations: [{ command, input }],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  return change.id;
};
try {
  const pbrMode = process.argv.includes('--pbr'),
    pbrTextureMode = process.argv.includes('--pbr-texture');
  if (pbrMode || pbrTextureMode) {
    const path = 'assets/materials/normal.material.json',
      q = registry.execute('material.query', { path }).data as {
        sourceHash: string;
        manifestHash: string;
        material: Record<string, unknown>;
      };
    await commit('material.edit', {
      path,
      expectedSourceHash: q.sourceHash,
      expectedManifestHash: q.manifestHash,
      material: {
        ...q.material,
        pbr: { metallic: 1, roughness: 0.2 },
        ...(pbrTextureMode
          ? { metallicRoughnessTexture: { resourceId: 'image:normal' } }
          : {}),
      },
    });
  }
  const scene = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  ).entry.scene;
  const resources = new ModelResourceService(root, player),
    resource = { path: 'models/normal.model.json', resourceId: 'mesh:normal' };
  const publish = async () => {
    const q = resources.query(resource);
    await commit('model.resource.publish', {
      ...resource,
      expectedSourceHash: q.sourceHash,
      expectedManifestHash: q.manifestHash,
      expectedArtifactHash: q.artifactHash,
    });
    return resources.query(resource);
  };
  const published = await publish();
  assert.equal(published.status, 'ready');
  await commit('scene.object.create', {
    scene,
    id: 'test:normal',
    name: 'Normal plane',
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:normal',
    type: 'render:mesh3d',
    data: {},
  });
  const text = readFileSync(join(root, scene), 'utf8'),
    object = JSON.parse(text).objects.find(
      (o: { id: string }) => o.id === 'test:normal',
    ),
    component = object.components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    );
  await commit('model.resource.bind', {
    ...resource,
    scene,
    objectId: object.id,
    componentId: component.id,
    expectedSceneHash: modelSourceHash(text),
    expectedSourceHash: published.sourceHash,
    expectedManifestHash: published.manifestHash,
    expectedArtifactHash: published.artifactHash,
  });
  await commit('scene.object.create', {
    scene,
    id: 'test:camera',
    name: 'Camera',
  });
  const camera = JSON.parse(
    readFileSync(join(root, scene), 'utf8'),
  ).objects.find((o: { id: string }) => o.id === 'test:camera');
  await commit('scene.component.update', {
    scene,
    objectId: camera.id,
    componentId: camera.components.find(
      (c: { type: string }) => c.type === 'core:transform3d',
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
  await commit('scene.object.create', {
    scene,
    id: 'test:light',
    name: 'Light',
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:light',
    type: 'render:directional-light',
    data: { color: '#ffffff', intensity: 1 },
  });
  const builder = new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: player,
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  const report = await builder.build('release');
  assert.equal(
    createHash('sha256').update(readFileSync(report.zipPath)).digest('hex'),
    report.zipSha256,
  );
  const run = (directory: string, name: string) => {
    const invoke = (args: string[]) => {
      const result = spawnSync(
        join(directory, report.executable),
        ['--package', join(directory, 'game/player-package.json'), ...args],
        { cwd: directory, windowsHide: true, encoding: 'utf8', timeout: 45000 },
      );
      assert.equal(
        result.status,
        0,
        result.stderr || result.stdout || String(result.error),
      );
      return JSON.parse(result.stdout);
    };
    assert(invoke(['--verify']).validatedMeshCount >= 1);
    const path = join(evidence, `${name}.png`);
    assert(invoke(['--smoke', '3', '--smoke-capture', path]).capturedGpuFrame);
    return readRgbaCapture(path).pixels;
  };
  const original = run(report.outputDirectory, 'normal');
  const retainedZip = join(evidence, 'normal-enabled.zip');
  copyFileSync(report.zipPath, retainedZip);
  assert.equal(
    createHash('sha256').update(readFileSync(retainedZip)).digest('hex'),
    report.zipSha256,
  );
  const extracted = join(evidence, 'fresh extracted game');
  mkdirSync(extracted);
  const listing = spawnSync('tar.exe', ['-tf', report.zipPath], {
    windowsHide: true,
    encoding: 'utf8',
  });
  assert.equal(listing.status, 0, listing.stderr);
  for (const entry of listing.stdout.trim().split(/\r?\n/))
    assert(
      !entry.startsWith('/') &&
        !entry.includes(':') &&
        !entry.split(/[\\/]/).includes('..'),
    );
  const extraction = spawnSync(
    'tar.exe',
    ['-xf', report.zipPath, '-C', extracted],
    { windowsHide: true, encoding: 'utf8', timeout: 45000 },
  );
  assert.equal(extraction.status, 0, extraction.stderr);
  assert.deepEqual(
    run(join(extracted, basename(report.outputDirectory)), 'extracted'),
    original,
  );
  const path = 'assets/materials/normal.material.json',
    q = registry.execute('material.query', { path }).data as {
      sourceHash: string;
      manifestHash: string;
      material: Record<string, unknown>;
    };
  const edit = await commit('material.edit', {
    path,
    expectedSourceHash: q.sourceHash,
    expectedManifestHash: q.manifestHash,
    material: {
      ...q.material,
      ...(pbrTextureMode
        ? { metallicRoughnessTexture: undefined }
        : pbrMode
          ? { pbr: { metallic: 1, roughness: 0.8 } }
          : { normalTexture: { resourceId: 'image:normal', scale: 0 } }),
    },
  });
  assert.notEqual(resources.query(resource).status, 'ready');
  const offPublication = await publish();
  assert.equal(offPublication.status, 'ready');
  const offReport = await builder.build('release'),
    off = run(offReport.outputDirectory, 'zero');
  let changed = 0;
  for (let i = 0; i < original.length; i += 4)
    if (Math.abs(original[i] - off[i]) > 3) changed++;
  assert(
    changed > 1000,
    `Normal material not visible in packaged game: ${changed}`,
  );
  // The isolated delivery project is evidence; do not rewind a material beneath a published resource.
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        pbrMode,
        zipSha256: report.zipSha256,
        extractedFrameExact: true,
        changedPixels: changed,
        staleMaterialDetected: true,
        materialEdit: edit,
        independentMachineTested: false,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ result: 'passed', evidence, changedPixels: changed }),
  );
} finally {
  registry.dispose();
}
