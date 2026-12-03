import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { controlBustFixture } from './fixtures/control-bust.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import type { controlTopologyReport } from '../studio/model/control-topology-report.ts';
const evidence = evidenceRun('p42-bust');
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'bust',
  name: 'Continuous bust fixture',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
try {
  const recipe = controlBustFixture(),
    source = JSON.stringify(recipe),
    artifact = buildModelArtifact(source);
  const geometry = recipe.parts[0].geometry;
  assert.equal(geometry.kind, 'controlMesh');
  if (geometry.kind !== 'controlMesh') throw new Error('fixture');
  const mesh = geometry.mesh;
  assert.equal(
    mesh.vertices.length - mesh.edges.length + mesh.faces.length,
    2,
    'Single closed sphere-topology bust',
  );
  assert(
    mesh.edges.every(
      (edge) =>
        mesh.faces.filter((face) => face.edges.includes(edge.id)).length === 2,
    ),
  );
  const visited = new Set([mesh.vertices[0].id]);
  for (let count = -1; count !== visited.size;) {
    count = visited.size;
    for (const edge of mesh.edges)
      if (edge.vertices.some((id) => visited.has(id)))
        edge.vertices.forEach((id) => visited.add(id));
  }
  assert.equal(
    visited.size,
    mesh.vertices.length,
    'Shoulder, neck and face must be one connected component',
  );
  assert(
    artifact.geometry.meshes.every((mesh) =>
      mesh.normals.every(Number.isFinite),
    ),
  );
  const before = mesh.vertices.find((v) => v.id === 'vertex:cheek-front-r2')!;
  const operations = [
    {
      kind: 'mesh.vertices.set',
      partId: 'part:bust',
      vertices: [
        {
          id: before.id,
          position: [
            before.position[0] + 0.015,
            before.position[1],
            before.position[2],
          ],
        },
      ],
    },
    {
      kind: 'mesh.vertices.mirror',
      partId: 'part:bust',
      axis: 'x',
      plane: 0,
      pairs: [{ sourceId: before.id, targetId: 'vertex:cheek-front-l2' }],
    },
  ];
  const edited = applyModelOperations(source, operations),
    candidate = JSON.parse(edited);
  const left = candidate.parts[0].geometry.mesh.vertices.find(
    (v: { id: string }) => v.id === 'vertex:cheek-front-l2',
  );
  assert.equal(left.position[0], -(before.position[0] + 0.015));
  assert.notEqual(
    buildModelArtifact(edited).artifactHash,
    artifact.artifactHash,
  );
  const path = 'models/bust.model.json';
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const original = readFileSync(join(project.root, path), 'utf8');
  registry.execute('model.edit', {
    path,
    expectedSourceHash: modelSourceHash(original),
    operations,
  });
  registry.execute('history.undo');
  assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
  if (process.argv.includes('--mcp')) {
    for (const bundled of [false, true]) {
      const selected = callImportMcp<{
        sourceHash: string;
        element: { id: string };
        source?: string;
      }>(
        project.root,
        'model.query',
        {
          path,
          selection: { partId: 'part:bust', kind: 'vertex', id: before.id },
        },
        { bundled },
      );
      assert.equal(selected.element.id, before.id);
      assert.equal(selected.sourceHash, modelSourceHash(original));
      assert.equal(selected.source, undefined);
      const split = {
        kind: 'mesh.edge.split',
        partId: 'part:bust',
        edgeId: mesh.edges[0].id,
        vertexId: 'vertex:mcp-split',
        firstEdgeId: 'edge:mcp-first',
        secondEdgeId: 'edge:mcp-second',
        fraction: 0.5,
      };
      const preview = callImportMcp<{
        topology: ReturnType<typeof controlTopologyReport>;
      }>(
        project.root,
        'model.preview',
        {
          command: 'model.edit',
          input: {
            path,
            expectedSourceHash: selected.sourceHash,
            operations: [split],
          },
        },
        { bundled },
      );
      assert.deepEqual(
        preview.topology.parts.items[0].edges.replacements.items,
        [
          {
            oldId: split.edgeId,
            newIds: ['edge:mcp-first', 'edge:mcp-second'],
          },
        ],
      );
      callImportMcp(
        project.root,
        'model.query',
        {
          path,
          selection: {
            partId: 'part:bust',
            kind: 'vertex',
            id: 'vertex:missing',
          },
        },
        { bundled, expectError: true },
      );
      assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
    }
  }
  if (process.argv.includes('--observe')) {
    const observation = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(original),
    });
    const report = observation.data as { images: Array<{ data: string }> };
    assert.equal(report.images.length, 3);
    report.images.forEach((image, i) =>
      writeFileSync(
        join(evidence, `view-${i}.png`),
        Buffer.from(image.data, 'base64'),
      ),
    );
    writeFileSync(
      join(evidence, 'observation.json'),
      JSON.stringify(observation.data, null, 2),
    );
    registry.execute('model.edit', {
      path,
      expectedSourceHash: modelSourceHash(original),
      operations,
    });
    const editedSource = readFileSync(join(project.root, path), 'utf8');
    const editedObservation = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(editedSource),
    });
    const editedReport = editedObservation.data as {
      images: Array<{ data: string }>;
    };
    assert.equal(editedReport.images.length, 3);
    editedReport.images.forEach((image, i) => {
      assert.notEqual(
        image.data,
        report.images[i].data,
        'Mirrored cheek edit must change each observed view',
      );
      writeFileSync(
        join(evidence, `edited-view-${i}.png`),
        Buffer.from(image.data, 'base64'),
      );
    });
    writeFileSync(
      join(evidence, 'edited-observation.json'),
      JSON.stringify(editedObservation.data, null, 2),
    );
    registry.execute('history.undo');
    assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
  }
  console.log(
    JSON.stringify({
      result: 'passed',
      evidence,
      vertices: mesh.vertices.length,
      faces: mesh.faces.length,
      triangles: artifact.triangleCount,
      continuousTopology: true,
      mirrorEditUndo: true,
      copilotAuthored: false,
      visualAcceptance: false,
    }),
  );
} finally {
  registry.dispose();
  manager.closeProject();
}
