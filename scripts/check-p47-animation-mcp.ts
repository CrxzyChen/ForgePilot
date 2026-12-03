import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { ProjectError } from '../studio/contracts/project.ts';
import { AnimationSourceError } from '../studio/contracts/animation-source.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ANIMATION_CAPABILITY, ANIMATION_READ_COMMANDS } from '../studio/animation/animation-query-schemas.ts';

const directory = mkdtempSync(resolve('artifacts/p47-animation-mcp-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(directory, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: directory,
  name: 'Animation Protocol Fixture',
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  const catalog = callImportMcp<{
    commands: string[];
    tools: string[];
    animation: unknown;
  }>(project.root, 'capabilities.list', {});
  assert.deepEqual(catalog.animation, ANIMATION_CAPABILITY);
  assert(
    ANIMATION_CAPABILITY.supported.includes(
      'retarget-binding-1.4-donor-clock-target-skin-studio-and-native-rendering',
    ),
  );
  assert(
    !ANIMATION_CAPABILITY.unavailable.includes(
      'interactive-rigging-weights-ik-and-retargeting',
    ),
  );
  for (const name of ANIMATION_READ_COMMANDS) {
    assert(catalog.commands.includes(name));
    assert(catalog.tools.includes(name));
  }
  mkdirSync(join(project.root, 'animations'));
  const relative = 'animations/analytic.animation.json';
  const absolute = join(project.root, relative);
  const fixture = readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  );
  writeFileSync(absolute, fixture);
  const initialModel = readFileSync(
    'tests/fixtures/animation/deformation-strip.model.json',
    'utf8',
  );
  mkdirSync(join(project.root, 'models'), { recursive: true });
  writeFileSync(join(project.root, 'models/strip.model.json'), initialModel);
  const initialManifestPath = join(project.root, 'assets/asset-manifest.json');
  const initialManifest = JSON.parse(readFileSync(initialManifestPath, 'utf8'));
  initialManifest.assets.push({
    id: 'model:analytic-strip',
    kind: 'mesh',
    status: 'ready',
    source: {
      type: 'model-recipe',
      path: 'models/strip.model.json',
      modelId: 'model:analytic-strip',
      sourceHash: createHash('sha256').update(initialModel).digest('hex'),
    },
  });
  writeFileSync(initialManifestPath, JSON.stringify(initialManifest));

  const input = {
    path: relative,
    expectedSourceHash: registry.readText(relative).hash,
  };
  const before = registry.snapshot().history;
  for (const name of [
    'animation.describe',
    'animation.query',
    'animation.validate',
    'animation.sample',
  ]) {
    const args =
      name === 'animation.describe'
        ? {}
        : name === 'animation.sample'
          ? {
              ...input,
              clipId: 'clip:exercise',
              simulationTick: 30,
              simulationTicksPerSecond: 60,
            }
          : input;
    const direct = registry.execute(name, args);
    assert.deepEqual(
      callImportMcp(project.root, name, args),
      JSON.parse(JSON.stringify(direct.data)),
      name,
    );
  }
  assert.deepEqual(registry.snapshot().history, before);
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  const stale = callImportMcp<{ code: string; details: { path: string }[] }>(
    project.root,
    'animation.query',
    { ...input, expectedSourceHash: '0'.repeat(64) },
    { expectError: true },
  );
  assert.equal(stale.code, 'ANIMATION_SOURCE_STALE');
  assert.equal(stale.details[0].path, '/expectedSourceHash');
  assert.throws(
    () => registry.execute('animation.query', { ...input, unexpected: true }),
    AnimationSourceError,
  );
  assert.throws(() =>
    registry.execute('animation.query', {
      ...input,
      path: 'animations/../../outside.animation.json',
    }),
  );
  writeFileSync(absolute, '{"schemaVersion":"unsupported"}');
  const invalid = callImportMcp<{
    valid: boolean;
    diagnostics: { code: string }[];
  }>(project.root, 'animation.validate', {
    path: relative,
    expectedSourceHash: registry.readText(relative).hash,
  });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.diagnostics[0].code, 'ANIMATION_SHAPE');
  writeFileSync(absolute, fixture);
  const changes = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const edited = JSON.parse(fixture);
  edited.clips[0].tracks[0].keys[1].value = [4, 0, 0];
  const previewInput = { ...input, source: edited };
  const preview = callImportMcp<{
    operations: { command: string; input: Record<string, unknown> }[];
  }>(project.root, 'animation.preview', previewInput);
  assert.deepEqual(
    preview,
    registry.execute('animation.preview', previewInput).data,
  );
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  const change = await changes.propose({
    summary: 'Animation source edit',
    operations: preview.operations,
  });
  assert.equal(change.status, 'awaitingApproval');
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  assert.throws(
    () => changes.apply(change.id),
    (error) =>
      error instanceof ProjectError &&
      error.code === 'CHANGESET_APPROVAL_REQUIRED',
  );
  // Test the production native-tool admission boundary in this isolated fixture.
  writeFileSync(
    join(project.root, 'models/strip.model.json'),
    initialModel + ' ',
  );
  assert.throws(
    () => registry.execute('animation.preview', previewInput),
    AnimationSourceError,
  );
  assert.throws(
    () =>
      registry.execute('project.file.write', {
        path: relative,
        baseHash: input.expectedSourceHash,
        content: JSON.stringify(edited),
      }),
    AnimationSourceError,
  );
  assert.throws(
    () => changes.applyFromCodexToolCall(change.id, change.proposalHash),
    (e) => e instanceof ProjectError && e.code === 'CHANGESET_BASE_CHANGED',
  );
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  writeFileSync(join(project.root, 'models/strip.model.json'), initialModel);
  changes.applyFromCodexToolCall(change.id, change.proposalHash);
  assert.equal(
    JSON.parse(readFileSync(absolute, 'utf8')).clips[0].tracks[0].keys[1]
      .value[0],
    4,
  );
  const inverse = await changes.proposeRollback({
    id: change.id,
    expectedProposalHash: change.proposalHash,
    summary: 'Restore exact animation source',
  });
  changes.applyFromCodexToolCall(inverse.id, inverse.proposalHash);
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  assert(
    readFileSync(join(project.root, '.aigame/audit.jsonl'), 'utf8').includes(
      inverse.id,
    ),
  );
  const invalidAnimation = structuredClone(edited);
  invalidAnimation.skins[0].vertices[0].influences[0].weight = 0.5;
  assert.throws(
    () =>
      registry.execute('project.file.write', {
        path: relative,
        baseHash: registry.readText(relative).hash,
        content: JSON.stringify(invalidAnimation),
      }),
    AnimationSourceError,
  );
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  const creationPath = 'animations/created.animation.json';
  const creationPreview = callImportMcp<{
    operations: { command: string; input: Record<string, unknown> }[];
  }>(project.root, 'animation.preview', {
    path: creationPath,
    expectedSourceHash: null,
    source: edited,
  });
  assert(!existsSync(join(project.root, creationPath)));
  const creation = await changes.propose({
    summary: 'Create animation source',
    operations: creationPreview.operations,
  });
  assert(!existsSync(join(project.root, creationPath)));
  changes.applyFromCodexToolCall(creation.id, creation.proposalHash);
  const createdBytes = readFileSync(join(project.root, creationPath), 'utf8');
  const reopenedRegistry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  try {
    const revision = reopenedRegistry.readText(creationPath);
    const result = reopenedRegistry.execute('animation.sample', {
      path: creationPath,
      expectedSourceHash: revision.hash,
      clipId: 'clip:exercise',
      simulationTick: 30,
      simulationTicksPerSecond: 60,
    }).data as {
      sample: { poses: { id: string; pose: { translation: number[] } }[] };
    };
    assert.equal(
      result.sample.poses.find((p) => p.id === 'bone:root')!.pose
        .translation[0],
      2,
    );
  } finally {
    reopenedRegistry.dispose();
  }
  const deletion = await changes.proposeRollback({
    id: creation.id,
    expectedProposalHash: creation.proposalHash,
    summary: 'Rollback animation creation',
  });
  writeFileSync(join(project.root, creationPath), createdBytes + ' ');
  assert.throws(
    () => changes.applyFromCodexToolCall(deletion.id, deletion.proposalHash),
    (e) => e instanceof ProjectError && e.code === 'CHANGESET_BASE_CHANGED',
  );
  assert.equal(
    readFileSync(join(project.root, creationPath), 'utf8'),
    createdBytes + ' ',
  );
  writeFileSync(join(project.root, creationPath), createdBytes);
  changes.applyFromCodexToolCall(deletion.id, deletion.proposalHash);
  assert(!existsSync(join(project.root, creationPath)));
  assert.equal(readFileSync(absolute, 'utf8'), fixture);
  writeFileSync(
    join(project.root, 'invalid.txt'),
    JSON.stringify(invalidAnimation),
  );
  for (const command of ['project.file.rename', 'project.file.duplicate']) {
    assert.throws(
      () =>
        registry.execute(command, {
          from: 'invalid.txt',
          to: 'animations/invalid.animation.json',
        }),
      AnimationSourceError,
    );
    assert(existsSync(join(project.root, 'invalid.txt')));
    assert(
      !existsSync(join(project.root, 'animations/invalid.animation.json')),
    );
  }
  const modelSource = readFileSync(
    'tests/fixtures/animation/deformation-strip.model.json',
    'utf8',
  );
  const animationSource = readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  );
  mkdirSync(join(project.root, 'models'), { recursive: true });
  writeFileSync(join(project.root, 'models/strip.model.json'), modelSource);
  writeFileSync(
    join(project.root, 'animations/strip.animation.json'),
    animationSource,
  );
  const manifestPath = join(project.root, 'assets/asset-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.assets = manifest.assets.filter(
    (row: { id: string }) => row.id !== 'model:analytic-strip',
  );
  manifest.assets.push({
    id: 'model:analytic-strip',
    kind: 'mesh',
    status: 'ready',
    source: {
      type: 'model-recipe',
      path: 'models/strip.model.json',
      modelId: 'model:analytic-strip',
      sourceHash: createHash('sha256').update(modelSource).digest('hex'),
    },
  });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const dependencyArgs = {
    path: 'animations/strip.animation.json',
    expectedSourceHash: registry.readText('animations/strip.animation.json')
      .hash,
  };
  const dependencies = callImportMcp<{
    meshes: { vertexCount: number }[];
    guards: { path: string; sha256: string }[];
  }>(project.root, 'animation.dependencies', dependencyArgs);
  assert.deepEqual(
    dependencies,
    registry.execute('animation.dependencies', dependencyArgs).data,
  );
  assert.equal(dependencies.meshes[0].vertexCount, 6);
  assert.equal(dependencies.guards.length, 2);
  writeFileSync(
    join(project.root, 'models/strip.model.json'),
    modelSource + ' ',
  );
  const staleDependency = callImportMcp<{ code: string }>(
    project.root,
    'animation.dependencies',
    dependencyArgs,
    { expectError: true },
  );
  assert.equal(staleDependency.code, 'ANIMATION_DEPENDENCY');
  writeFileSync(join(project.root, 'models/strip.model.json'), modelSource);
  manifest.assets.push(manifest.assets.at(-1));
  writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.throws(
    () => registry.execute('animation.dependencies', dependencyArgs),
    AnimationSourceError,
  );
  manifest.assets.pop();
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const combinedPaths = [
    'models/strip.model.json',
    'assets/asset-manifest.json',
    relative,
    'animations/strip.animation.json',
  ];
  const beforeCombined = new Map(
    combinedPaths.map((path) => [path, registry.readText(path)]),
  );
  // Rename one authoring vertex across model topology and both dependent skins.
  const oldVertex = 'vertex:upper-left',
    newVertex = 'vertex:tip-left';
  const renamedModel = modelSource.replaceAll(oldVertex, newVertex);
  const updatedManifest = structuredClone(manifest);
  updatedManifest.assets.find(
    (row: { id: string }) => row.id === 'model:analytic-strip',
  ).source.sourceHash = createHash('sha256').update(renamedModel).digest('hex');
  const candidates = [
    renamedModel,
    JSON.stringify(updatedManifest),
    fixture.replaceAll(oldVertex, newVertex),
    animationSource.replaceAll(oldVertex, newVertex),
  ];
  const invalidCandidates = [...candidates];
  invalidCandidates[3] = animationSource.replaceAll(
    oldVertex,
    'vertex:missing',
  );
  await assert.rejects(
    async () =>
      await changes.propose({
        summary: 'Reject mismatched dependent skin',
        operations: combinedPaths.map((path, index) => ({
          command: 'project.file.write',
          input: {
            path,
            baseHash: beforeCombined.get(path)!.hash,
            content: invalidCandidates[index],
          },
        })),
      }),
  );
  for (const path of combinedPaths)
    assert.equal(
      registry.readText(path).source,
      beforeCombined.get(path)!.source,
    );
  const combined = await changes.propose({
    summary: 'Atomically rename model vertex and dependent skin references',
    operations: combinedPaths.map((path, index) => ({
      command: 'project.file.write',
      input: {
        path,
        baseHash: beforeCombined.get(path)!.hash,
        content: candidates[index],
      },
    })),
  });
  for (const path of combinedPaths)
    assert.equal(
      registry.readText(path).source,
      beforeCombined.get(path)!.source,
    );
  changes.applyFromCodexToolCall(combined.id, combined.proposalHash);
  for (let index = 0; index < combinedPaths.length; index++)
    assert.equal(
      registry.readText(combinedPaths[index]).source,
      candidates[index],
    );
  const linkedAfter = registry.execute('animation.dependencies', {
    path: relative,
    expectedSourceHash: registry.readText(relative).hash,
  }).data as { meshes: { vertexCount: number }[] };
  assert.equal(linkedAfter.meshes[0].vertexCount, 6);
  const undoCombined = await changes.proposeRollback({
    id: combined.id,
    expectedProposalHash: combined.proposalHash,
    summary: 'Restore topology, source registration and both skins',
  });
  changes.applyFromCodexToolCall(undoCombined.id, undoCombined.proposalHash);
  for (const path of combinedPaths)
    assert.equal(
      registry.readText(path).source,
      beforeCombined.get(path)!.source,
    );
  const report = {
    status: 'PASS',
    sourceHash: input.expectedSourceHash,
    commands: 6,
    transport: 'real stdio Engine MCP',
    checks: [
      'shared result parity',
      'no source/history mutation',
      'stale revision',
      'field diagnostics',
      'unexpected field rejection',
      'path traversal rejection',
      'create preview and proposal do not write',
      'creation reopen preserves sampled pose',
      'rollback conflict preserves later edits',
      'creation rollback preserves unrelated source',
      'rename and duplicate validate animation protocol',
      'registered model source and vertex resolution',
      'dependency source hash and duplicate resource rejection',
      'dependency validation is mandatory for preview and generic writes',
      'dependency mutation invalidates approved animation proposal',
      'multi-file topology and skin identity migration applies and rolls back exact bytes',
      'invalid multi-file candidate leaves every project file unchanged',
      'capability catalog discovers all animation commands and explicit unsupported runtime scope',
    ],
    scope:
      'Read baseline plus source preview, native-tool admission, validation and exact rollback; GPU and external mesh dependencies are not accepted',
  };
  writeFileSync(
    join(directory, 'report.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify({ ...report, evidence: directory }, null, 2));
} finally {
  registry.dispose();
  manager.closeProject();
}
