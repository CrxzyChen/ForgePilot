import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
const source = resolve(
    process.argv[2] ?? 'artifacts/p44-toon-BGuIki/projects/toon',
  ),
  rel = relative(resolve('artifacts'), source);
assert(rel && !rel.startsWith('..') && !isAbsolute(rel));
const evidence = mkdtempSync(resolve('artifacts/p44-scene-')),
  root = join(evidence, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (p) => !['.aigame', '.git', 'out'].includes(p.split(/[\\/]/).at(-1)!),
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
  const c = await changes.propose({
    summary: `Scene material test: ${command}`,
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
};
try {
  const resource = { path: 'models/toon.model.json', resourceId: 'mesh:toon' },
    resources = new ModelResourceService(root, player),
    before = resources.query(resource);
  await commit('model.resource.publish', {
    ...resource,
    expectedSourceHash: before.sourceHash,
    expectedManifestHash: before.manifestHash,
    expectedArtifactHash: before.artifactHash,
  });
  const published = resources.query(resource);
  assert.equal(published.status, 'ready');
  const preview = buildModelResourcePreview({
    kind: 'resource-preview',
    projectRoot: root,
    resourceId: resource.resourceId,
    expectedArtifactHash: published.artifactHash!,
    requestId: 'toon-scene',
    inspectorExecutable: player,
  });
  assert.deepEqual(
    preview.preview.draw.geometry.materials[0].toon,
    JSON.parse(
      readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
    ).toon,
  );
  assert.deepEqual(
    preview.preview.draw.geometry.materials[0].outline,
    JSON.parse(
      readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
    ).outline,
  );
  assert.deepEqual(
    preview.preview.draw.geometry.materials[0].emissiveFactor,
    JSON.parse(
      readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
    ).emissiveFactor,
  );
  const emissionBinding = JSON.parse(
    readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
  ).emissiveTexture;
  if (emissionBinding) {
    const asset = JSON.parse(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ).assets.find((a: { id: string }) => a.id === emissionBinding.resourceId);
    assert(
      preview.preview.draw.geometry.materials[0].emissiveTexture?.resourceId.startsWith(
        `image:sha256/${asset.sha256}/`,
      ),
    );
  }
  const scene = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  ).entry.scene;
  await commit('scene.object.create', {
    scene,
    id: 'test:toon',
    name: 'Toon sphere',
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:toon',
    type: 'render:mesh3d',
    data: {},
  });
  const sceneSource = readFileSync(join(root, scene), 'utf8'),
    component = JSON.parse(sceneSource)
      .objects.find((o: { id: string }) => o.id === 'test:toon')
      .components.find((c: { type: string }) => c.type === 'render:mesh3d');
  await commit('model.resource.bind', {
    ...resource,
    scene,
    objectId: 'test:toon',
    componentId: component.id,
    expectedSceneHash: modelSourceHash(sceneSource),
    expectedSourceHash: published.sourceHash,
    expectedManifestHash: published.manifestHash,
    expectedArtifactHash: published.artifactHash,
  });
  await commit('scene.object.create', {
    scene,
    id: 'test:camera',
    name: 'Test camera',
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
  console.log(
    JSON.stringify({
      result: 'passed',
      root,
      scene,
      artifactHash: published.artifactHash,
      resourcePreviewPreservesToon: true,
    }),
  );
} finally {
  registry.dispose();
}
