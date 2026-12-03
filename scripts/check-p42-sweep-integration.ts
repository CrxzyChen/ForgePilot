import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { defaultSweep } from '../studio/model/model-sweep.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { spawnSync } from 'node:child_process';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

const evidence = mkdtempSync(resolve('artifacts/p42-sweep-integration-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'sweep',
  name: 'Sweep integration',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const hash = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');
const read = (path: string) => readFileSync(join(project.root, path));
try {
  const path = 'models/sweep.model.json',
    recipe = controlPropFixture();
  recipe.modelId = 'model:swept-pipe';
  recipe.name = 'Editable swept pipe';
  recipe.parts[0].name = 'Swept pipe';
  recipe.parts[0].geometry = defaultSweep();
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const source = read(path).toString(),
    manifest = read('assets/asset-manifest.json');
  const geometry = defaultSweep();
  geometry.path[1].position = [0.12, 0.45, 0.05];
  geometry.path[1].roll = 0.35;
  geometry.uvMapping = {
    seamPointId: geometry.profile[0].id,
    scale: [1, 1],
    offset: [0, 0],
  };
  const operations = [
    { kind: 'part.update', partId: recipe.parts[0].id, patch: { geometry } },
  ];
  const input = { path, expectedSourceHash: hash(source), operations };
  const expected = applyModelOperations(source, operations);
  for (const bundled of [false, true]) {
    const preview = callImportMcp<{
      files: { after: Array<{ content: string }> };
    }>(
      project.root,
      'model.preview',
      { command: 'model.edit', input },
      { bundled },
    );
    assert.equal(preview.files.after[0].content, expected);
    assert.equal(read(path).toString(), source);
    callImportMcp(
      project.root,
      'model.preview',
      {
        command: 'model.edit',
        input: { ...input, expectedSourceHash: '0'.repeat(64) },
      },
      { bundled, expectError: true },
    );
  }
  const change = await changes.propose({
    summary: 'Edit swept path and UV mapping',
    operations: [{ command: 'model.edit', input }],
  });
  assert.throws(() => changes.apply(change.id));
  changes.approve(change.id); // Isolated test-controller approval, not production self-approval.
  changes.apply(change.id);
  assert.equal(read(path).toString(), expected);
  const images: Record<string, string[]> = {};
  async function observe(label: string, current: string) {
    const result = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: hash(current),
    });
    const report = result.data as { images: Array<{ data: string }> };
    assert.equal(report.images.length, 3);
    images[label] = report.images.map((image, index) => {
      const file = join(evidence, `${label}-${index}.png`);
      writeFileSync(file, Buffer.from(image.data, 'base64'));
      return file;
    });
    writeFileSync(
      join(evidence, `${label}-observation.json`),
      JSON.stringify(result.data, null, 2),
    );
  }
  await observe('edited', expected);
  const resources = new ModelResourceService(project.root);
  const args = {
    path,
    resourceId: 'sweep-test:asset/pipe',
    expectedSourceHash: hash(expected),
    expectedManifestHash: hash(manifest),
    expectedArtifactHash: null,
  };
  const plan = resources.publish(args);
  assert(!existsSync(join(project.root, plan.data.path)));
  const publication = await changes.propose({
    summary: 'Publish swept pipe',
    operations: [{ command: 'model.resource.publish', input: args }],
  });
  assert.throws(() => changes.apply(publication.id));
  changes.approve(publication.id);
  changes.apply(publication.id);
  const artifact = read(plan.data.path);
  assert.equal(hash(artifact), plan.data.artifactHash);
  const query = resources.query({ path, resourceId: args.resourceId });
  assert.equal(query.status, 'ready');
  for (const bundled of [false, true])
    assert.deepEqual(
      callImportMcp(
        project.root,
        'model.resource.query',
        { path, resourceId: args.resourceId },
        { bundled },
      ),
      query,
    );
  const scene = JSON.parse(read('project.aigame.json').toString()).entry
    .scene as string;
  const sceneBefore = read(scene),
    objectId = 'sweep-test:pipe';
  const setup = await changes.propose({
    summary: 'Create sweep display object',
    operations: [
      {
        command: 'scene.object.create',
        input: { scene, id: objectId, name: 'Swept pipe' },
      },
      {
        command: 'scene.component.add',
        input: { scene, objectId, type: 'render:mesh3d', data: {} },
      },
    ],
  });
  changes.approve(setup.id);
  changes.apply(setup.id);
  const object = JSON.parse(read(scene).toString()).objects.find(
    (o: { id: string }) => o.id === objectId,
  );
  const component = object.components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  );
  const binding = await changes.propose({
    summary: 'Bind published swept pipe',
    operations: [
      {
        command: 'model.resource.bind',
        input: {
          path,
          resourceId: args.resourceId,
          scene,
          objectId,
          componentId: component.id,
          expectedSceneHash: hash(read(scene)),
          expectedSourceHash: query.sourceHash,
          expectedManifestHash: query.manifestHash,
          expectedArtifactHash: query.artifactHash,
        },
      },
    ],
  });
  changes.approve(binding.id);
  changes.apply(binding.id);
  const cameraSetup = await changes.propose({
    summary: 'Frame sweep for package observation',
    operations: [
      {
        command: 'scene.object.create',
        input: { scene, id: 'sweep-test:camera', name: 'Sweep camera' },
      },
      {
        command: 'scene.component.add',
        input: {
          scene,
          objectId: 'sweep-test:camera',
          type: 'render:camera3d',
          data: { primary: true, fieldOfView: 45 },
        },
      },
    ],
  });
  changes.approve(cameraSetup.id);
  changes.apply(cameraSetup.id);
  const camera = JSON.parse(read(scene).toString()).objects.find(
    (o: { id: string }) => o.id === 'sweep-test:camera',
  );
  const framing = await changes.propose({
    summary: 'Set camera viewing distance',
    operations: [
      {
        command: 'scene.component.update',
        input: {
          scene,
          objectId: camera.id,
          componentId: camera.components.find(
            (c: { type: string }) => c.type === 'core:transform3d',
          ).id,
          data: {
            position: { x: 0, y: 0.35, z: 1.6 },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: 1, y: 1, z: 1 },
          },
        },
      },
    ],
  });
  changes.approve(framing.id);
  changes.apply(framing.id);
  const builder = new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  const build = await builder.build('release');
  assert.equal(hash(readFileSync(build.zipPath)), build.zipSha256);
  const run = (args: string[]) => {
    const result = spawnSync(
      join(build.outputDirectory, build.executable),
      [
        '--package',
        join(build.outputDirectory, 'game/player-package.json'),
        ...args,
      ],
      {
        cwd: build.outputDirectory,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 45000,
      },
    );
    assert.equal(
      result.status,
      0,
      result.stderr || result.stdout || String(result.error),
    );
    return JSON.parse(result.stdout);
  };
  assert(run(['--verify']).validatedMeshCount >= 1);
  const capture = join(evidence, 'packaged.png');
  assert.equal(
    run(['--smoke', '3', '--smoke-capture', capture]).capturedGpuFrame,
    true,
  );
  writeFileSync(
    join(evidence, 'build-report.json'),
    JSON.stringify(build, null, 2),
  );
  const pixels = readRgbaCapture(capture).pixels;
  let visiblePixels = 0;
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i] > 80 && pixels[i + 1] > 80 && pixels[i + 2] > 80)
      visiblePixels++;
  assert(
    visiblePixels > 2000,
    'Packaged sweep must be large enough to inspect, not merely a nonempty frame',
  );
  changes.rollback(framing.id);
  changes.rollback(cameraSetup.id);
  changes.rollback(binding.id);
  changes.rollback(setup.id);
  assert.deepEqual(read(scene), sceneBefore);
  changes.rollback(publication.id);
  assert.deepEqual(read('assets/asset-manifest.json'), manifest);
  assert(!existsSync(join(project.root, plan.data.path)));
  changes.rollback(change.id);
  assert.equal(read(path).toString(), source);
  await observe('original', source);
  assert(
    images.original.some(
      (file, i) => !readFileSync(file).equals(readFileSync(images.edited[i])),
    ),
  );
  const report = {
    result: 'passed',
    evidence,
    sourceHash: hash(source),
    editedSourceHash: hash(expected),
    artifactHash: hash(artifact),
    sourceAndBundledMcp: true,
    staleRejected: true,
    approvalRollback: true,
    publishedResource: true,
    images,
    copilotAuthored: false,
    gameBinding: true,
    packageVerified: true,
    packageCapture: capture,
    zipSha256: build.zipSha256,
    independentMachineTested: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  registry.dispose();
  manager.closeProject();
}
