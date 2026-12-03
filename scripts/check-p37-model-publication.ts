import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { ProjectError } from '../studio/contracts/project.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p37-publication-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
mkdirSync(join(scratch, 'projects'));
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'model',
  name: 'Model resource gate',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const hash = (value: Buffer) =>
  createHash('sha256').update(value).digest('hex');
const read = (path: string) => readFileSync(join(project.root, path));
const path = 'models/desk.model.json';
const manifestPath = 'assets/asset-manifest.json';
const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:desk',
  name: 'Desk',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:wood', name: 'Wood', baseColor: [0.3, 0.2, 0.1, 1] },
  ],
  parts: [
    {
      id: 'part:top',
      name: 'Top',
      parentId: null,
      materialId: 'material:wood',
      geometry: { kind: 'box', size: [2, 0.1, 1] },
      transform: {
        translation: [0, 1, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
try {
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const source = read(path),
    manifest = read(manifestPath);
  const args = {
    path,
    resourceId: 'test:asset/desk',
    expectedSourceHash: hash(source),
    expectedManifestHash: hash(manifest),
    expectedArtifactHash: null,
  };
  const plan = new ModelResourceService(project.root).publish(args);
  const queryArgs = { path, resourceId: args.resourceId };
  const query = () => new ModelResourceService(project.root).query(queryArgs);
  assert.equal(query().status, 'unpublished');
  assert.equal(query().artifactHash, null);
  assert.equal(query().manifestHash, args.expectedManifestHash);
  assert.equal(
    existsSync(join(project.root, plan.data.path)),
    false,
    'Planning cannot publish',
  );
  assert.deepEqual(read(manifestPath), manifest);
  const proposed = await changes.propose({
    summary: 'Publish static desk resource',
    operations: [{ command: 'model.resource.publish', input: args }],
  });
  assert.equal(
    existsSync(join(project.root, plan.data.path)),
    false,
    'ChangeSet proposal cannot publish',
  );
  assert.throws(() => changes.apply(proposed.id), /审批|approval|批准/i);
  changes.approve(proposed.id);
  assert.equal(changes.apply(proposed.id).status, 'applied');
  const glb = read(plan.data.path);
  assert.equal(query().status, 'ready');
  assert.equal(query().canPublish, true);
  const rpc = spawnSync(
    process.execPath,
    [
      resolve(
        process.argv.includes('--bundled')
          ? 'dist/electron/engine-mcp/server.js'
          : 'studio/server/engine-mcp-server.ts',
      ),
      '--project',
      project.root,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
      env: {
        ...process.env,
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
      },
      input:
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'model.resource.query', arguments: queryArgs },
          },
        ]
          .map((row) => JSON.stringify(row))
          .join('\n') + '\n',
    },
  );
  assert.equal(rpc.status, 0, rpc.stderr);
  const replies = new Map(
    rpc.stdout
      .trim()
      .split('\n')
      .map((line) => {
        const r = JSON.parse(line);
        return [r.id, r.result];
      }),
  );
  assert(
    replies
      .get(1)
      .tools.some(
        (tool: { name: string }) => tool.name === 'model.resource.query',
      ),
  );
  assert.deepEqual(replies.get(2).structuredContent, query());
  assert.equal(
    'source' in query(),
    false,
    'Resource query does not disclose model source',
  );
  assert.equal(hash(glb), plan.data.artifactHash);
  assert.equal(glb.readUInt32LE(0), 0x46546c67);
  const published = JSON.parse(read(manifestPath).toString());
  const asset = published.assets.find(
    (row: { id: string }) => row.id === args.resourceId,
  );
  assert.equal(asset.source.sourceHash, args.expectedSourceHash);
  assert.equal(asset.sha256, hash(glb));
  assert.equal(
    JSON.parse(read(asset.importSettings).toString()).artifactHash,
    hash(glb),
  );
  assert.equal(JSON.parse(read(asset.provenance).toString()).sourcePath, path);
  assert.deepEqual(read(path), source);
  registry.execute('history.undo', {});
  assert.deepEqual(read(manifestPath), manifest);
  assert.equal(existsSync(join(project.root, plan.data.path)), false);
  assert.equal(existsSync(join(project.root, asset.importSettings)), false);
  assert.equal(existsSync(join(project.root, asset.provenance)), false);
  registry.execute('history.redo', {});
  assert.deepEqual(read(plan.data.path), glb);
  const currentManifest = read(manifestPath);
  const replacement = {
    ...args,
    expectedManifestHash: hash(currentManifest),
    expectedArtifactHash: hash(glb),
  };
  assert.throws(
    () => registry.execute('model.resource.publish', args),
    /manifest changed/,
  );
  assert.deepEqual(read(manifestPath), currentManifest);
  // A real scene reference must be blocked before the existing bundle is replaced.
  const projectManifest = JSON.parse(read('project.aigame.json').toString());
  const scenePath = projectManifest.entry.scene;
  const sceneBefore = read(scenePath);
  const scene = JSON.parse(sceneBefore.toString());
  scene.objects.push({
    id: 'test:desk-instance',
    name: 'Desk',
    enabled: true,
    parentId: null,
    order: scene.objects.length,
    components: [
      {
        id: 'test:desk-mesh',
        type: 'render:mesh3d',
        enabled: true,
        data: { mesh: args.resourceId, primitive: 'box', color: '#ffffff' },
      },
    ],
  });
  writeFileSync(join(project.root, scenePath), JSON.stringify(scene));
  const build = new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  // This block is inserted before the source edit: exercise an integrity failure first.
  writeFileSync(join(project.root, plan.data.path), 'corrupt');
  for (const profile of ['development', 'release'] as const) {
    const configPath = existsSync(
      join(project.root, `build/windows.${profile}.json`),
    )
      ? `build/windows.${profile}.json`
      : 'build/windows.release.json';
    const version = JSON.parse(read(configPath).toString()).version ?? '0.1.0';
    const bundle = join(
      project.root,
      'out',
      `windows-${profile}`,
      `Model-resource-gate-${version}-${profile}-win-x64`,
    );
    mkdirSync(bundle, { recursive: true });
    const marker = join(bundle, 'previous-build.txt');
    writeFileSync(marker, 'retain previous package');
    await assert.rejects(
      () => build.build(profile),
      (error: unknown) =>
        error instanceof ProjectError &&
        error.code === 'BUILD_MODEL_RESOURCE_NOT_READY',
    );
    assert.equal(readFileSync(marker, 'utf8'), 'retain previous package');
  }
  writeFileSync(join(project.root, plan.data.path), glb);
  writeFileSync(join(project.root, scenePath), sceneBefore);
  const settingsBefore = read(asset.importSettings);
  writeFileSync(join(project.root, asset.importSettings), '{}');
  assert.equal(query().status, 'invalid');
  assert.equal(query().canPublish, false);
  assert(
    query().diagnostics.some(
      (item) => item.code === 'MODEL_RESOURCE_INTEGRITY',
    ),
  );
  assert.throws(
    () =>
      new ModelResourceService(project.root).publish({
        ...replacement,
        expectedSourceHash: hash(read(path)),
      }),
    /metadata is missing\/changed/,
  );
  assert.deepEqual(read(plan.data.path), glb);
  writeFileSync(join(project.root, asset.importSettings), settingsBefore);
  const oldAdapterSettings = JSON.parse(settingsBefore.toString());
  oldAdapterSettings.exporterVersion = 'forgepilot-glb/obsolete';
  const oldAdapterBytes = Buffer.from(JSON.stringify(oldAdapterSettings));
  const oldAdapterManifest = JSON.parse(currentManifest.toString());
  oldAdapterManifest.assets.find(
    (row: { id: string }) => row.id === args.resourceId,
  ).importSettingsSha256 = hash(oldAdapterBytes);
  writeFileSync(join(project.root, asset.importSettings), oldAdapterBytes);
  writeFileSync(
    join(project.root, manifestPath),
    JSON.stringify(oldAdapterManifest),
  );
  assert.equal(query().status, 'stale');
  assert.equal(query().canPublish, true);
  assert(
    query().diagnostics.some(
      (item) => item.code === 'MODEL_RESOURCE_ADAPTER_STALE',
    ),
  );
  writeFileSync(join(project.root, asset.importSettings), settingsBefore);
  writeFileSync(join(project.root, manifestPath), currentManifest);
  writeFileSync(join(project.root, plan.data.path), 'broken glb');
  assert.equal(query().status, 'invalid');
  assert(
    query().diagnostics.some(
      (item) =>
        item.code === 'MODEL_RESOURCE_INTEGRITY' &&
        item.path === plan.data.path,
    ),
  );
  writeFileSync(join(project.root, plan.data.path), glb);
  assert.throws(
    () =>
      new ModelResourceService(project.root).publish({
        ...replacement,
        path: '../escape.model.json',
      }),
    /project-owned/,
  );
  registry.execute('model.edit', {
    path,
    expectedSourceHash: args.expectedSourceHash,
    operations: [{ kind: 'model.rename', name: 'Wider desk' }],
  });
  assert.equal(query().status, 'stale');
  assert.equal(query().canPublish, true);
  assert(
    query().diagnostics.some((item) => item.code === 'MODEL_RESOURCE_STALE'),
  );
  writeFileSync(join(project.root, scenePath), JSON.stringify(scene));
  for (const profile of ['development', 'release'] as const)
    await assert.rejects(
      () => build.build(profile),
      (error: unknown) =>
        error instanceof ProjectError &&
        error.code === 'BUILD_MODEL_RESOURCE_NOT_READY',
    );
  writeFileSync(join(project.root, scenePath), sceneBefore);
  assert.throws(
    () => registry.execute('model.resource.publish', replacement),
    /source changed/,
  );
  assert.deepEqual(
    read(plan.data.path),
    glb,
    'Stale source publication retains last valid artifact',
  );
  const next = new ModelResourceService(project.root).publish({
    ...replacement,
    expectedSourceHash: hash(read(path)),
  });
  registry.execute('model.resource.publish', {
    ...replacement,
    expectedSourceHash: hash(read(path)),
  });
  assert.equal(hash(read(next.data.path)), next.data.artifactHash);
  assert.notEqual(next.data.artifactHash, hash(glb));
  registry.execute('history.undo', {});
  assert.deepEqual(read(plan.data.path), glb);
  assert.deepEqual(read(manifestPath), currentManifest);
  console.log(
    `PASS model resource planning, binary ChangeSet approval/apply, exact undo/redo, source/manifest CAS, integrity/staleness queries, ${process.argv.includes('--bundled') ? 'bundled' : 'source'} MCP parity and Development/Release invalid-resource rejection preserving prior bundle. This gate excludes UI and actual mesh rendering.`,
  );
} finally {
  registry.dispose();
  manager.closeProject();
}
