import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { lanternFixtures } from './fixtures/p37-external-lantern.ts';
import { translatedImportSource } from './fixtures/p37-reimport-source.ts';
import { retexturedImportSource } from './fixtures/p37-reimport-texture-source.ts';
import { captureSharedImport } from './fixtures/p37-shared-import-capture.ts';
import { callImportMcp, checkImportMcpPreview } from './fixtures/check-import-mcp-preview.ts';
import { collectSelectedModelSource } from '../studio/model/model-source-selection.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import type { ProjectRuntimeResult } from '../studio/contracts/runtime-observation-types.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const format =
  process.argv.find((arg) => arg.startsWith('--format='))?.slice(9) ?? 'glb';
assert(format === 'glb' || format === 'gltf' || format === 'obj');
const fixture = lanternFixtures[format];
const gpu = process.argv.includes('--gpu');
const textureRevision = process.argv.includes('--texture-revision');
const mcp = process.argv.includes('--mcp');
const startedAt = Date.now();
const progress = (stage: string, detail: string) =>
  console.error(
    JSON.stringify({
      kind: 'p37-shared-import-progress',
      format,
      revisionKind: textureRevision ? 'source-texture' : 'source-placement',
      stage,
      detail,
      elapsedMs: Date.now() - startedAt,
    }),
  );
const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
for (const [path, expected] of Object.entries(fixture.hashes))
  assert.equal(hash(readFileSync(join(fixture.directory, path))), expected);
const source = collectSelectedModelSource(
  resolve(fixture.directory, fixture.entry),
);
const scratch = mkdtempSync(
  join(tmpdir(), `forgepilot-shared-reimport-${format}-`),
);
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'game',
  name: `Shared reimport ${format}`,
  preset: 'empty-3d',
  initializeGit: false,
});
const inspectorExecutable = resolve('target/debug/ai-game-player.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const service = new ModelImportService(project.root, inspectorExecutable);
const resources = new ModelResourceService(project.root, inspectorExecutable);
const read = (path: string) => readFileSync(join(project.root, path));
const putSource = (prefix: string, files: ReadonlyMap<string, Uint8Array>) => {
  const paths: string[] = [];
  for (const [path, bytes] of files) {
    const target = `incoming/${prefix}/${path}`;
    mkdirSync(dirname(join(project.root, target)), { recursive: true });
    writeFileSync(join(project.root, target), bytes);
    paths.push(target);
  }
  return {
    sourcePath: `incoming/${prefix}/${source.sourcePath}`,
    files: paths,
  };
};
const mcpMutationCommands: string[] = [];
const apply = async (command: string, input: Record<string, unknown>) => {
  progress('command-started', command);
  const request = {
    summary: command,
    operations: [{ command, input }],
  };
  const throughMcp =
    mcp &&
    (command.startsWith('model.import.') ||
      command.startsWith('model.resource.'));
  const proposal = throughMcp
    ? callImportMcp<{ id: string; status: string }>(
        project.root,
        'change.propose',
        request,
      )
    : await changes.propose(request);
  if (throughMcp) {
    assert.equal(proposal.status, 'awaitingApproval');
    // The agent cannot manufacture its own approval. This test's controller
    // exercises Studio's existing approval service before invoking MCP apply.
    assert.throws(
      () => callImportMcp(project.root, 'change.apply', { id: proposal.id }),
      /approval|approved/i,
    );
  }
  changes.approve(proposal.id);
  if (throughMcp) {
    const applied = callImportMcp<{ status: string }>(
      project.root,
      'change.apply',
      { id: proposal.id },
    );
    assert.equal(applied.status, 'applied');
    mcpMutationCommands.push(command);
  } else changes.apply(proposal.id);
  progress('command-applied', command);
  return proposal.id;
};
const imported = () => service.query({ importId: 'import:shared' });
const copied = () => service.query({ importId: 'import:independent' });
const publish = async (path: string, resourceId: string) => {
  const current = resources.query({ path, resourceId });
  const references = registry.execute('model.resource.references', {
    resourceId,
  }).data as { revision: string; complete: boolean };
  assert(references.complete);
  return await apply('model.resource.publish', {
    path,
    resourceId,
    expectedSourceHash: current.sourceHash,
    expectedManifestHash: current.manifestHash,
    expectedArtifactHash: current.artifactHash,
    expectedReferenceRevision: references.revision,
  });
};
try {
  const input = {
    importId: 'import:shared',
    modelId: 'model:shared',
    resourceId: 'asset:shared',
    ...putSource('original', source.files),
    materialPolicy: 'base-color-only',
    ...(format === 'obj'
      ? { objSettings: { metersPerUnit: 1, upAxis: 'Y' } }
      : {}),
  };
  const inspection = service.inspect(input);
  assert.equal(inspection.status, 'preview');
  await apply('model.import.create', {
    ...input,
    license: 'CC0-1.0',
    expectedSnapshotHash: inspection.report.snapshotHash,
    expectedSettingsHash: inspection.report.settingsHash,
  });
  const base = imported();
  await apply('model.import.edit', {
    importId: base.importId,
    expectedDescriptorHash: base.descriptorHash,
    operations: [
      ...base.document.nodes.map((node) => ({
        kind: 'node.rename',
        id: node.id,
        value: `Edited ${node.name}`,
      })),
      ...(textureRevision
        ? base.document.materials.map((material) => ({
            kind: 'material.rename',
            id: material.id,
            value: `Edited ${material.name}`,
          }))
        : []),
    ],
  });
  const edited = imported();
  await apply('model.import.duplicate', {
    sourceImportId: edited.importId,
    expectedDescriptorHash: edited.descriptorHash,
    importId: 'import:independent',
    modelId: 'model:independent',
    resourceId: 'asset:independent',
  });
  const independent = copied();
  await publish(edited.descriptorPath, edited.resourceId);
  await publish(independent.descriptorPath, independent.resourceId);
  const behaviorPath = 'scripts/behaviors/reimport-marker.ts';
  await apply('project.file.create', {
    path: behaviorPath,
    content: `import { defineBehavior } from '@aigame/sdk';
export default defineBehavior({onFixedUpdate(ctx) {
  const transform = ctx.get<{position:{x:number;y:number;z:number}}>('core:transform3d')!;
  ctx.set('core:transform3d', {...transform, position:{...transform.position,x:transform.position.x+0.001}});
}});
`,
  });
  const runtimePath = 'scripts/runtime.json',
    runtime = JSON.parse(read(runtimePath).toString());
  runtime.modules.push({
    id: 'behavior:reimport-marker',
    kind: 'behavior',
    source: behaviorPath,
  });
  await apply('project.file.write', {
    path: runtimePath,
    baseHash: hash(read(runtimePath)),
    content: JSON.stringify(runtime, null, 2) + '\n',
  });
  const scenePath = JSON.parse(read('project.aigame.json').toString()).entry
    .scene as string;
  const scene = (): SceneDocument => JSON.parse(read(scenePath).toString());
  const geometryBounds = buildImportedGeometry(edited.modelId, edited.document)
    .geometry.bounds!;
  const center = geometryBounds.min.map(
    (value, index) => (value + geometryBounds.max[index]) / 2,
  );
  const diameter = Math.max(
    ...geometryBounds.max.map(
      (value, index) => value - geometryBounds.min[index],
    ),
  );
  const spacing = diameter * 1.4;
  const cameraZ = geometryBounds.max[2] + spacing * 6;
  const initialX = new Map([
    ['object:first', gpu ? -spacing : 0],
    ['object:second', 0],
    ['object:independent', gpu ? spacing : 0],
  ]);
  for (const [objectId, model] of [
    ['object:first', edited],
    ['object:second', edited],
    ['object:independent', independent],
  ] as const) {
    await apply('scene.object.create', {
      scene: scenePath,
      id: objectId,
      name: objectId,
    });
    if (gpu) {
      const transform = scene()
        .objects.find((object) => object.id === objectId)!
        .components.find((component) => component.type === 'core:transform3d')!;
      await apply('scene.component.update', {
        scene: scenePath,
        objectId,
        componentId: transform.id,
        data: {
          ...transform.data,
          position: { x: initialX.get(objectId), y: 0, z: 0 },
        },
      });
    }
    await apply('scene.component.add', {
      scene: scenePath,
      objectId,
      type: 'render:mesh3d',
      data: {},
    });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId,
      type: 'physics:collider3d',
      data: { size: { x: 2, y: 3, z: 4 }, isTrigger: true },
    });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId,
      type: 'core:script',
      data: { path: behaviorPath, enabled: true },
    });
    const mesh = scene()
      .objects.find((object) => object.id === objectId)!
      .components.find((component) => component.type === 'render:mesh3d')!;
    const resource = resources.query({
      path: model.descriptorPath,
      resourceId: model.resourceId,
    });
    await apply('model.resource.bind', {
      path: model.descriptorPath,
      resourceId: model.resourceId,
      scene: scenePath,
      objectId,
      componentId: mesh.id,
      expectedSceneHash: hash(read(scenePath)),
      expectedSourceHash: resource.sourceHash,
      expectedManifestHash: resource.manifestHash,
      expectedArtifactHash: resource.artifactHash,
    });
  }
  if (gpu) {
    await apply('scene.object.create', {
      scene: scenePath,
      id: 'object:camera',
      name: 'Shared import camera',
    });
    const transform = scene()
      .objects.find((object) => object.id === 'object:camera')!
      .components.find((component) => component.type === 'core:transform3d')!;
    await apply('scene.component.update', {
      scene: scenePath,
      objectId: 'object:camera',
      componentId: transform.id,
      data: {
        ...transform.data,
        position: { x: center[0], y: center[1], z: cameraZ },
      },
    });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId: 'object:camera',
      type: 'render:camera3d',
      data: { primary: true, fieldOfView: 45 },
    });
  }
  const prefabPath = 'prefabs/shared-reimport.prefab.json';
  await apply('prefab.create', {
    scene: scenePath,
    objectId: 'object:first',
    path: prefabPath,
    name: 'Shared imported model',
  });
  const prefabBefore = read(prefabPath);
  const sceneBefore = read(scenePath),
    scriptsBefore = read(behaviorPath),
    runtimeBefore = read(runtimePath);
  const assets = () =>
    JSON.parse(read('assets/asset-manifest.json').toString()).assets;
  const projection = () =>
    projectSceneToRenderSnapshot({
      scene: scene(),
      assets: assets(),
    }).payload.drawables.filter((item) => item.primitive === 'mesh3d');
  const beforeDraw = projection();
  assert.equal(
    beforeDraw.filter((item) => item.asset?.id === edited.resourceId).length,
    2,
  );
  assert.equal(
    beforeDraw.filter((item) => item.asset?.id === independent.resourceId)
      .length,
    1,
  );
  const behavior = async () => {
    const result = (
      await registry.executeAsync('runtime.start', {
        scene: scenePath,
        ticks: 5,
        seed: 123,
        continuous: false,
      })
    ).data as ProjectRuntimeResult;
    assert.equal(
      result.status,
      'completed',
      JSON.stringify(result.diagnostics),
    );
    assert.equal(result.tick, 5);
    for (const id of ['object:first', 'object:second', 'object:independent']) {
      const transform = result.scene.objects
        .find((object) => object.id === id)!
        .components.find((component) => component.type === 'core:transform3d')!
        .data as { position: { x: number } };
      assert(
        Math.abs(transform.position.x - initialX.get(id)! - 0.005) < 1e-8,
        `${id} behavior must actually execute`,
      );
    }
    registry.execute('runtime.stop', {});
    return result.stateHash;
  };
  const beforeState = behavior();
  const builder = new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: inspectorExecutable,
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  const capture = (directory: string, executable: string, label: string) => {
    progress('capture-started', label);
    const frame = captureSharedImport({
      directory,
      executable,
      output: join(scratch, `${label}.png`),
      spacing,
      cameraDepth: cameraZ - center[2],
    });
    progress('capture-completed', label);
    return frame;
  };
  const beforeGpu = gpu
    ? await (async () => {
        const built = await builder.build('development');
        return capture(built.outputDirectory, built.executable, 'before');
      })()
    : null;
  const gpuEvidence: ReturnType<typeof capture>[] = [];
  const revisedFiles = textureRevision
    ? retexturedImportSource(source.sourcePath, source.files)
    : translatedImportSource(source.sourcePath, source.files, 0.25);
  const reimportInput = {
    importId: edited.importId,
    expectedDescriptorHash: edited.descriptorHash,
    ...putSource('revision', revisedFiles),
  };
  const pending = service.reimport(reimportInput, true);
  if (mcp) checkImportMcpPreview(project.root, reimportInput, pending.data);
  assert.equal(pending.data.affectedReferences.complete, true);
  assert.deepEqual(
    pending.data.affectedReferences.references
      .filter((item) => item.kind === 'scene')
      .map((item) => item.objectId)
      .sort(),
    ['object:first', 'object:second'],
  );
  assert(
    pending.data.affectedReferences.references.every(
      (item) =>
        [scenePath, prefabPath].includes(item.documentPath) &&
        item.resourceId === edited.resourceId,
    ),
  );
  assert.equal(
    pending.data.affectedReferences.references.filter(
      (item) => item.kind === 'prefab' && item.documentPath === prefabPath,
    ).length,
    1,
  );
  const resolutions =
    format === 'obj' || textureRevision
      ? edited
          .mapping!.entries.filter(
            (entry) => textureRevision || entry.kind === 'part',
          )
          .map((entry) => {
            const target = pending.data.report.identityCandidates.find(
              (candidate) =>
                candidate.sourceKey === entry.sourceKey &&
                candidate.kind === entry.kind,
            );
            assert(target);
            return { previousId: entry.id, sourceKey: target.sourceKey };
          })
      : [];
  if (format === 'obj' || textureRevision) {
    assert.equal(pending.data.status, 'conflict');
    await assert.rejects(
      async () =>
        await apply('model.import.reimport', {
          ...reimportInput,
          expectedSnapshotHash: pending.data.report.snapshotHash,
        }),
      /conflict/i,
    );
  }
  const ready = service.reimport({ ...reimportInput, resolutions }, true);
  if (mcp) {
    checkImportMcpPreview(
      project.root,
      { ...reimportInput, resolutions },
      ready.data,
    );
    assert.deepEqual(
      imported(),
      edited,
      'MCP previews do not apply authoring changes.',
    );
    assert.deepEqual(copied(), independent);
    assert.deepEqual(read(scenePath), sceneBefore);
  }
  assert.equal(ready.data.status, 'ready-to-reimport');
  const beforeResource = resources.query({
    path: edited.descriptorPath,
    resourceId: edited.resourceId,
  });
  const independentResource = resources.query({
    path: independent.descriptorPath,
    resourceId: independent.resourceId,
  });
  const independentArtifact = read(independentResource.artifactPath);
  const change = await apply('model.import.reimport', {
    ...reimportInput,
    resolutions,
    expectedSnapshotHash: ready.data.report.snapshotHash,
    expectedSettingsHash: ready.data.report.settingsHash,
  });
  assert.deepEqual(copied(), independent);
  assert.deepEqual(read(scenePath), sceneBefore);
  assert.deepEqual(
    projection(),
    beforeDraw,
    'Authoring reimport must not replace published mesh data.',
  );
  assert.equal(
    resources.query({
      path: edited.descriptorPath,
      resourceId: edited.resourceId,
    }).status,
    'stale',
  );
  const oldBounds = buildImportedGeometry(edited.modelId, edited.document)
    .geometry.bounds!;
  const nextBounds = buildImportedGeometry(edited.modelId, imported().document)
    .geometry.bounds!;
  if (textureRevision) {
    assert.deepEqual(imported().document.meshes, edited.document.meshes);
    assert.deepEqual(
      imported().document.materials.map((material) => [
        material.id,
        material.name,
      ]),
      edited.document.materials.map((material) => [material.id, material.name]),
    );
    assert.notEqual(imported().descriptorHash, edited.descriptorHash);
  }
  for (const side of ['min', 'max'] as const)
    for (let axis = 0; axis < 3; axis++)
      assert(
        Math.abs(
          nextBounds[side][axis] -
            oldBounds[side][axis] -
            (axis === 0 && !textureRevision ? 0.25 : 0),
        ) < 1e-4,
      );
  const referenceEdit = await apply('project.file.write', {
    path: prefabPath,
    baseHash: hash(prefabBefore),
    content: prefabBefore.toString() + '\n',
  });
  const staleReferenceResource = resources.query({
    path: edited.descriptorPath,
    resourceId: edited.resourceId,
  });
  assert.throws(
    () =>
      resources.publish({
        path: edited.descriptorPath,
        resourceId: edited.resourceId,
        expectedSourceHash: staleReferenceResource.sourceHash,
        expectedManifestHash: staleReferenceResource.manifestHash,
        expectedArtifactHash: staleReferenceResource.artifactHash,
        expectedReferenceRevision: ready.data.affectedReferences.revision,
      }),
    /references changed/i,
  );
  changes.rollback(referenceEdit);
  assert.deepEqual(read(prefabPath), prefabBefore);
  const publication = await publish(edited.descriptorPath, edited.resourceId);
  for (const previous of beforeDraw) {
    const next = projection().find((item) => item.id === previous.id)!;
    assert(next);
    if (previous.asset && previous.asset.id === edited.resourceId)
      assert.notEqual(next.asset?.sourceHash, previous.asset.sourceHash);
    else assert.deepEqual(next, previous);
  }
  assert.equal(
    behavior(),
    beforeState,
    'Model publication must retain deterministic behavior.',
  );
  assert.deepEqual(
    read(scenePath),
    sceneBefore,
    'Manual colliders, scripts and object/component identities are not rewritten.',
  );
  assert.deepEqual(read(behaviorPath), scriptsBefore);
  assert.deepEqual(read(prefabPath), prefabBefore);
  assert.deepEqual(read(runtimePath), runtimeBefore);
  assert.deepEqual(read(independentResource.artifactPath), independentArtifact);
  assert.deepEqual(copied(), independent);
  const packageEvidence: {
    profile: string;
    zipSha256: string;
    validatedMeshes: number;
    extracted: boolean;
  }[] = [];
  if (gpu || process.argv.includes('--packages')) {
    for (const profile of ['development', 'release'] as const) {
      progress('package-started', profile);
      const built = await builder.build(profile);
      assert(built.zipSha256);
      assert(built.reachability.scripts.includes(behaviorPath));
      assert.equal(hash(readFileSync(built.zipPath)), built.zipSha256);
      const unpack = join(scratch, `unpacked-${profile}`);
      const extraction = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Expand-Archive -LiteralPath $env:FORGEPILOT_TEST_ZIP -DestinationPath $env:FORGEPILOT_TEST_DESTINATION',
        ],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 120000,
          env: {
            ...process.env,
            FORGEPILOT_TEST_ZIP: built.zipPath,
            FORGEPILOT_TEST_DESTINATION: unpack,
          },
        },
      );
      assert.equal(
        extraction.status,
        0,
        extraction.stderr || extraction.stdout,
      );
      const portable = join(unpack, basename(built.outputDirectory));
      const player = spawnSync(
        join(portable, built.executable),
        ['--package', join(portable, 'game/player-package.json'), '--verify'],
        { cwd: portable, encoding: 'utf8', windowsHide: true, timeout: 45000 },
      );
      assert.equal(player.status, 0, player.stderr || player.stdout);
      const verified = JSON.parse(player.stdout);
      assert.equal(verified.validatedMeshCount, 2);
      assert.equal(verified.scriptStatus, 'completed');
      assert(verified.ticksExecuted > 0);
      if (beforeGpu) {
        const afterGpu = capture(
          portable,
          built.executable,
          `after-${profile}`,
        );
        assert.equal(afterGpu.width, beforeGpu.width);
        assert.equal(afterGpu.height, beforeGpu.height);
        assert.notEqual(afterGpu.bands[0].sha256, beforeGpu.bands[0].sha256);
        assert.notEqual(afterGpu.bands[1].sha256, beforeGpu.bands[1].sha256);
        assert.equal(
          afterGpu.bands[2].sha256,
          beforeGpu.bands[2].sha256,
          'Independent copy pixels must remain unchanged.',
        );
        gpuEvidence.push(afterGpu);
      }
      packageEvidence.push({
        profile,
        zipSha256: built.zipSha256,
        validatedMeshes: verified.validatedMeshCount,
        extracted: true,
      });
      progress('package-verified', profile);
    }
  }
  for (const id of [publication, change]) {
    if (!mcp) {
      changes.rollback(id);
      continue;
    }
    const target = changes.read(id);
    const inverse = callImportMcp<{ id: string; status: string }>(
      project.root,
      'change.propose_rollback',
      {
        id,
        expectedProposalHash: target.proposalHash,
        summary: `Restore ${id}`,
      },
    );
    assert.equal(inverse.status, 'awaitingApproval');
    assert.throws(
      () => callImportMcp(project.root, 'change.apply', { id: inverse.id }),
      /approval|approved/i,
    );
    changes.approve(inverse.id);
    assert.equal(
      callImportMcp<{ status: string }>(project.root, 'change.apply', {
        id: inverse.id,
      }).status,
      'applied',
    );
  }
  progress('rollback-applied', 'publication-and-reimport');
  assert.deepEqual(imported(), edited);
  assert.deepEqual(
    resources.query({
      path: edited.descriptorPath,
      resourceId: edited.resourceId,
    }),
    beforeResource,
  );
  assert.deepEqual(projection(), beforeDraw);
  assert.equal(behavior(), beforeState);
  if (beforeGpu) {
    const restored = await builder.build('development');
    const frame = capture(
      restored.outputDirectory,
      restored.executable,
      'restored',
    );
    assert.deepEqual(
      frame.bands,
      beforeGpu.bands,
      'Rollback restores all three native GPU bands.',
    );
    gpuEvidence.push(frame);
  }
  if (mcp) {
    for (const command of [
      'model.import.create',
      'model.import.edit',
      'model.import.duplicate',
      'model.import.reimport',
      'model.resource.publish',
      'model.resource.bind',
    ]) {
      assert(
        mcpMutationCommands.includes(command),
        `Missing MCP write: ${command}`,
      );
    }
  }
  console.log(
    JSON.stringify({
      gate: 'External shared/copy reimport',
      format,
      revisionKind: textureRevision ? 'source-texture' : 'source-placement',
      mcpReimportParity: mcp,
      mcpMutationCommands,
      rollbackTransport: mcp
        ? 'mcp-approved-inverse-changeset'
        : 'shared-studio-change-set-service',
      projectRoot: project.root,
      sharedInstances: 2,
      independentInstances: 1,
      nonemptyImpact: true,
      prefabImpact: true,
      staleReferenceRejected: true,
      explicitConflictResolution: format === 'obj' || textureRevision,
      publishSeparate: true,
      realBehaviorFiveTicks: true,
      manualCollidersUnchanged: true,
      independentSnapshotUnchanged: true,
      exactUndo: true,
      nativeGpu: beforeGpu
        ? { before: beforeGpu, afterAndRestored: gpuEvidence }
        : false,
      gamePackages: packageEvidence,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
  manager.closeProject();
}
