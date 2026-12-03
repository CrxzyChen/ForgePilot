import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { readStaticGltfImages } from '../studio/model/model-gltf-image.ts';
import { modelPng } from './fixtures/model-png.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS } from '../studio/model/material-textures.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-texture-publish-'));
const allChannels = process.argv.includes('--all-channels');
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'texture',
  name: 'Texture publication',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve(
  'target/debug',
  process.platform === 'win32' ? 'kernelctl.exe' : 'kernelctl',
);
const player = resolve(
  'target/debug',
  process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
);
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
const service = new ModelResourceService(root, player);
const path = 'models/paint.model.json',
  resourceId = 'mesh:paint';
const imagePath = 'assets/paint.png',
  manifestPath = 'assets/asset-manifest.json';
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const read = (path: string) => readFileSync(join(root, path));
const setImage = (bytes: Buffer) => {
  writeFileSync(join(root, imagePath), bytes);
  const manifest = JSON.parse(read(manifestPath).toString('utf8'));
  const asset = {
    id: 'image:paint',
    path: imagePath,
    kind: 'image',
    status: 'ready',
    mime: 'image/png',
    bytes: bytes.length,
    sha256: hash(bytes),
  };
  manifest.assets = [
    ...manifest.assets.filter((row: { id: string }) => row.id !== asset.id),
    asset,
  ];
  writeFileSync(
    join(root, manifestPath),
    JSON.stringify(manifest, null, 2) + '\n',
  );
};
const query = () => service.query({ path, resourceId });
const rpc = (name: string, args: Record<string, unknown>) => {
  const result = spawnSync(
    process.execPath,
    [
      resolve(
        process.argv.includes('--bundled')
          ? 'dist/electron/engine-mcp/server.js'
          : 'studio/server/engine-mcp-server.ts',
      ),
      '--project',
      root,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      env: { ...process.env, AIGAME_STUDIO_KERNEL_CLI: kernelCliPath },
      input:
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }) + '\n',
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const reply = JSON.parse(result.stdout.trim());
  assert.equal(reply.error, undefined, result.stdout);
  assert.notEqual(reply.result.isError, true, result.stdout);
  return reply.result.structuredContent;
};
const propose = () => {
  const current = query();
  assert.deepEqual(rpc('model.resource.query', { path, resourceId }), current);
  const proposed = rpc('change.propose', {
    summary: 'Publish textured model',
    operations: [
      {
        command: 'model.resource.publish',
        input: {
          path,
          resourceId,
          expectedSourceHash: current.sourceHash,
          expectedManifestHash: current.manifestHash,
          expectedArtifactHash: current.artifactHash,
        },
      },
    ],
  });
  return changes.read(proposed.id);
};
try {
  registry.execute('model.create', {
    path,
    expectedSourceHash: null,
    recipe: {
      schemaVersion: allChannels ? '1.1.0' : '1.0.0',
      generatorVersion: allChannels
        ? 'forgepilot-static-2'
        : 'forgepilot-static-1',
      modelId: 'model:paint',
      name: 'Paint',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:paint',
          name: 'Paint',
          baseColor: [1, 1, 1, 1],
          baseColorTexture: { resourceId: 'image:paint' },
          ...(allChannels
            ? {
                pbr: { metallic: 0.5, roughness: 0.5 },
                emissiveFactor: [0.1, 0.2, 0.3],
                emissiveTexture: { resourceId: 'image:paint' },
                normalTexture: { resourceId: 'image:paint', scale: 0.5 },
                metallicRoughnessTexture: { resourceId: 'image:paint' },
                occlusionTexture: { resourceId: 'image:paint', strength: 0.6 },
              }
            : {}),
        },
      ],
      parts: [
        {
          id: 'part:plane',
          name: 'Plane',
          parentId: null,
          materialId: 'material:paint',
          geometry: { kind: 'plane', size: [2, 2] },
          transform: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    },
  });
  assert.equal(query().status, 'invalid');
  const original = modelPng(3, 255);
  setImage(original);
  let eventLoopResponsive = false;
  setImmediate(() => {
    eventLoopResponsive = true;
  });
  const preview = await registry.readModelTexturePreview(
    'image:paint',
    hash(original),
  );
  assert.equal(preview.width, 3);
  assert.equal(
    eventLoopResponsive,
    true,
    'Native decode must not block the event loop.',
  );
  assert.equal(preview.sha256, hash(original));
  assert.deepEqual(
    Buffer.from(preview.dataUrl.split(',')[1], 'base64'),
    original,
  );
  await assert.rejects(
    registry.readModelTexturePreview('image:paint', '0'.repeat(64)),
    /refresh the resource list/,
  );
  assert.equal(query().status, 'unpublished');
  const first = propose();
  changes.approve(first.id);
  writeFileSync(join(root, imagePath), modelPng(4, 255));
  assert.equal(query().status, 'invalid');
  assert.throws(() => changes.apply(first.id));
  writeFileSync(join(root, imagePath), original);
  assert.equal(changes.apply(first.id).status, 'applied');
  assert.equal(query().status, 'ready');
  const before = query();
  const oldGlb = read(before.artifactPath);
  const decoded = readGlbContainer(oldGlb);
  if (allChannels) {
    const plan = planGltfImport({
      importId: 'import:all-channels',
      sourcePath: 'paint.glb',
      files: new Map([['paint.glb', oldGlb]]),
      inspectorExecutable: player,
      materialPolicy: 'strict',
    });
    assert.equal(plan.report.compatibility, 'supported');
    assert(plan.document);
    for (const channel of ALL_MATERIAL_TEXTURE_CHANNELS)
      assert.equal(
        plan.document.materials[0][channel]?.imageHash,
        hash(original),
        channel,
      );
    assert.equal(
      (decoded.document.images as unknown[]).length,
      1,
      'Five bindings to one image should keep a single embedded image.',
    );
  }
  assert.deepEqual(
    readStaticGltfImages(
      decoded.document,
      [decoded.binary!],
      new Map(),
      player,
    )[0].bytes,
    original,
  );
  const replacement = modelPng(5, 255);
  setImage(replacement);
  assert.equal(query().status, 'stale');
  assert(
    query().diagnostics.some(
      (row) => row.code === 'MODEL_RESOURCE_TEXTURE_STALE',
    ),
  );
  assert.equal(query().canPublish, true);
  const next = propose();
  changes.approve(next.id);
  changes.apply(next.id);
  assert.equal(query().status, 'ready');
  assert.notEqual(query().artifactHash, before.artifactHash);
  changes.rollback(next.id);
  assert.deepEqual(read(before.artifactPath), oldGlb);
  assert.deepEqual(
    read(imagePath),
    replacement,
    'Rollback must not replace a shared image resource.',
  );
  assert.equal(query().status, 'stale');
  assert.equal(
    query().sourceHash,
    before.sourceHash,
    'Texture changes do not rewrite model source.',
  );
  const cancelled = registry.readModelTexturePreview(
    'image:paint',
    hash(replacement),
  );
  registry.dispose();
  await assert.rejects(cancelled, /cancelled/i);
  const result = {
    result: 'passed',
    allChannels,
    bundledMcp: process.argv.includes('--bundled'),
    sharedImageDependencyClosure: true,
    guardedApproval: true,
    staleRebuild: true,
    exactRollbackPreservesSharedImage: true,
    gpuRendering: false,
    copilotAuthored: false,
  };
  const evidence = evidenceRun('p43-texture-publication');
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ ...result, evidence }));
  console.log(
    'PASS textured project publication, real GLB image bytes, approval CAS, dependency staleness, rebuild and exact rollback preserving shared texture.',
  );
} finally {
  registry.dispose();
}
