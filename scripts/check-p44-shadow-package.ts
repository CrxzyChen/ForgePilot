import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import { resolve, join, relative, isAbsolute, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { modelPng } from './fixtures/model-png.ts';
assert(process.argv[2], 'Pass an isolated shadow-observation project');
const source = resolve(process.argv[2]),
  relativeSource = relative(resolve('artifacts'), source);
assert(
  relativeSource &&
    !relativeSource.startsWith('..') &&
    !isAbsolute(relativeSource),
);
const ambientMode = process.argv.includes('--ambient');
const aoMode = process.argv.includes('--ao');
assert(!(aoMode && ambientMode), 'Choose one material/light comparison');
const blendMode = process.argv.includes('--blend');
assert(
  !(blendMode && (aoMode || ambientMode)),
  'Choose one material/light comparison',
);
const evidence = mkdtempSync(resolve('artifacts/p44-shadow-package-')),
  root = join(evidence, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
// Synthetic setup only: a midgray AO channel gives a measurable ambient contrast.
// The reused normal-map fixture has R=230, too close to neutral for this threshold.
if (aoMode) {
  const manifestPath = join(root, 'assets/asset-manifest.json'),
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')),
    asset = manifest.assets.find(
      (a: { id: string }) => a.id === 'image:normal',
    );
  assert(asset);
  const bytes = modelPng(2, 255, 2, [128, 255, 0]);
  writeFileSync(join(root, asset.path), bytes);
  asset.bytes = bytes.length;
  asset.sha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(manifestPath, JSON.stringify(manifest));
}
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
  const proposal = await changes.propose({
    summary: 'Shadow package validation',
    operations: [{ command, input }],
  });
  changes.approve(proposal.id);
  changes.apply(proposal.id);
};
try {
  const scene = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  ).entry.scene;
  const object = (id: string) =>
    JSON.parse(readFileSync(join(root, scene), 'utf8')).objects.find(
      (o: { id: string }) => o.id === id,
    );
  const resource =
    aoMode || blendMode
      ? { path: 'models/ao-one.model.json', resourceId: 'mesh:ao-one' }
      : { path: 'models/shadow.model.json', resourceId: 'mesh:shadow' };
  if (blendMode) {
    const path = 'assets/materials/ao.material.json',
      material = JSON.parse(readFileSync(join(root, path), 'utf8')),
      hashes = registry.execute('material.query', { path }).data as {
        sourceHash: string;
        manifestHash: string;
      };
    material.alphaMode = 'BLEND';
    material.baseColor[3] = 0.25;
    await commit('material.edit', {
      path,
      material,
      expectedSourceHash: hashes.sourceHash,
      expectedManifestHash: hashes.manifestHash,
    });
  }
  const service = new ModelResourceService(root, player);
  let q = service.query(resource);
  await commit('model.resource.publish', {
    ...resource,
    expectedSourceHash: q.sourceHash,
    expectedManifestHash: q.manifestHash,
    expectedArtifactHash: q.artifactHash,
  });
  q = service.query(resource);
  await commit('scene.object.create', {
    scene,
    id: 'test:model',
    name: 'Shadow model',
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:model',
    type: 'render:mesh3d',
  });
  await commit('model.resource.bind', {
    ...resource,
    scene,
    objectId: 'test:model',
    componentId: object('test:model').components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    ).id,
    expectedSceneHash: modelSourceHash(readFileSync(join(root, scene), 'utf8')),
    expectedSourceHash: q.sourceHash,
    expectedManifestHash: q.manifestHash,
    expectedArtifactHash: q.artifactHash,
  });
  for (const id of ['test:camera', 'test:light'])
    await commit('scene.object.create', { scene, id, name: id });
  const transform = async (id: string, data: unknown) =>
    await commit('scene.component.update', {
      scene,
      objectId: id,
      componentId: object(id).components.find(
        (c: { type: string }) => c.type === 'core:transform3d',
      ).id,
      data,
    });
  await transform('test:camera', {
    position: { x: 0, y: 0, z: 4 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:camera',
    type: 'render:camera3d',
    data: { primary: true, fieldOfView: 45 },
  });
  await transform('test:light', {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 60, y: -45, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:light',
    type: 'render:directional-light',
  });
  const componentId = object('test:light').components.find(
    (c: { type: string }) => c.type === 'render:directional-light',
  ).id;
  if (!aoMode && !blendMode)
    await commit('scene.light.shadow', {
      scene,
      objectId: 'test:light',
      componentId,
      shadow: {
        version: 1,
        center: [0, 0, 0],
        radius: 3,
        resolution: 1024,
        bias: 0.002,
      },
    });
  if (aoMode || blendMode) {
    await commit('scene.component.update', {
      scene,
      objectId: 'test:light',
      componentId,
      data: { intensity: 0 },
    });
    await commit('scene.light.ambient', {
      scene,
      objectId: 'test:light',
      componentId,
      ambientIntensity: 1,
    });
  }
  if (ambientMode) {
    await commit('scene.component.update', {
      scene,
      objectId: 'test:light',
      componentId,
      data: { intensity: 0 },
    });
    await commit('scene.light.ambient', {
      scene,
      objectId: 'test:light',
      componentId,
      ambientIntensity: 0,
    });
  }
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
    const png = join(evidence, `${name}.png`),
      result = spawnSync(
        join(directory, report.executable),
        [
          '--package',
          join(directory, 'game/player-package.json'),
          '--smoke',
          '3',
          '--smoke-capture',
          png,
        ],
        { cwd: directory, windowsHide: true, encoding: 'utf8', timeout: 45000 },
      );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert(JSON.parse(result.stdout).capturedGpuFrame);
    return readRgbaCapture(png).pixels;
  };
  const on = run(report.outputDirectory, 'on');
  copyFileSync(report.zipPath, join(evidence, 'shadow-enabled.zip'));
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
  const extract = spawnSync(
    'tar.exe',
    ['-xf', report.zipPath, '-C', extracted],
    { windowsHide: true, encoding: 'utf8', timeout: 45000 },
  );
  assert.equal(extract.status, 0, extract.stderr);
  assert.deepEqual(
    run(join(extracted, basename(report.outputDirectory)), 'extracted'),
    on,
  );
  if (aoMode || blendMode) {
    const path = 'assets/materials/ao.material.json',
      material = JSON.parse(readFileSync(join(root, path), 'utf8'));
    if (blendMode) {
      assert.equal(material.alphaMode, 'BLEND');
      assert.equal(material.baseColor[3], 0.25);
      material.baseColor[3] = 1;
    } else {
      assert.equal(material.occlusionTexture.strength, 1);
      material.occlusionTexture.strength = 0;
    }
    const hashes = registry.execute('material.query', { path }).data as {
      sourceHash: string;
      manifestHash: string;
    };
    await commit('material.edit', {
      path,
      material,
      expectedSourceHash: hashes.sourceHash,
      expectedManifestHash: hashes.manifestHash,
    });
    assert.equal(service.query(resource).status, 'stale');
    const next = service.query(resource);
    await commit('model.resource.publish', {
      ...resource,
      expectedSourceHash: next.sourceHash,
      expectedManifestHash: next.manifestHash,
      expectedArtifactHash: next.artifactHash,
    });
    assert.equal(service.query(resource).status, 'ready');
  } else if (ambientMode)
    await commit('scene.light.ambient', {
      scene,
      objectId: 'test:light',
      componentId,
      ambientIntensity: 1,
    });
  else
    await commit('scene.light.shadow', {
      scene,
      objectId: 'test:light',
      componentId,
      shadow: null,
    });
  const offReport = await builder.build('release'),
    off = run(offReport.outputDirectory, 'off');
  let darker = 0;
  for (let i = 0; i < on.length; i += 4) if (off[i] - on[i] > 20) darker++;
  assert(
    darker > 500,
    `Packaged ${blendMode ? 'BLEND' : aoMode ? 'AO' : ambientMode ? 'ambient fill' : 'shadow'} not visible: ${darker}`,
  );
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        ambientMode,
        aoMode,
        blendMode,
        zipSha256: report.zipSha256,
        extractedExact: true,
        darkerPixels: darker,
        independentMachine: false,
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      result: 'passed',
      ambientMode,
      aoMode,
      blendMode,
      evidence,
      darkerPixels: darker,
    }),
  );
} finally {
  registry.dispose();
}
