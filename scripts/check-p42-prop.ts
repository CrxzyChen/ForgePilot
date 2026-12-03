import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { controlPropFixture } from './fixtures/control-prop.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const evidence = mkdtempSync(resolve('artifacts/p42-prop-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'vessel',
  name: 'P42 continuous prop',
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
try {
  const recipe = controlPropFixture();
  const geometry = recipe.parts[0].geometry;
  assert.equal(geometry.kind, 'controlMesh');
  if (geometry.kind !== 'controlMesh') throw new Error('fixture');
  const mesh = geometry.mesh;
  assert.equal(mesh.vertices.length - mesh.edges.length + mesh.faces.length, 2);
  assert(
    mesh.edges.every(
      (edge) =>
        mesh.faces.filter((face) => face.edges.includes(edge.id)).length === 2,
    ),
  );
  const visited = new Set([mesh.vertices[0].id]);
  for (let previous = -1; previous !== visited.size;) {
    previous = visited.size;
    for (const edge of mesh.edges)
      if (edge.vertices.some((id) => visited.has(id)))
        edge.vertices.forEach((id) => visited.add(id));
  }
  assert.equal(
    visited.size,
    mesh.vertices.length,
    'Wall, lip and floor must be one connected mesh',
  );
  const path = 'models/vessel.model.json';
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const original = readFileSync(join(project.root, path), 'utf8');
  const originalHash = modelSourceHash(original);
  const artifact = buildModelArtifact(original);
  const flat = structuredClone(recipe);
  if (flat.parts[0].geometry.kind !== 'controlMesh') throw new Error('fixture');
  flat.parts[0].geometry.subdivision = 0;
  assert(
    buildModelArtifact(JSON.stringify(flat)).triangleCount <
      artifact.triangleCount,
  );
  for (const output of artifact.geometry.meshes)
    for (let i = 0; i < output.normals.length; i += 3) {
      assert(
        Math.abs(Math.hypot(...output.normals.slice(i, i + 3)) - 1) < 1e-6,
        'Finite unit normals',
      );
    }
  const operations = [
    {
      kind: 'mesh.vertices.set',
      partId: 'part:vessel',
      vertices: [
        { id: 'vertex:belly-right', position: [0.43, 0.28, 0] },
        { id: 'vertex:inner-belly-right', position: [0.39, 0.28, 0] },
      ],
    },
    {
      kind: 'mesh.vertices.mirror',
      partId: 'part:vessel',
      axis: 'x',
      plane: 0,
      pairs: [
        { sourceId: 'vertex:belly-right', targetId: 'vertex:belly-left' },
        {
          sourceId: 'vertex:inner-belly-right',
          targetId: 'vertex:inner-belly-left',
        },
      ],
    },
  ];
  const expected = applyModelOperations(original, operations);
  assert.equal(
    JSON.parse(expected).parts[0].geometry.mesh.vertices.find(
      (v: { id: string }) => v.id === 'vertex:belly-left',
    ).position[0],
    -0.43,
  );
  const input = { path, expectedSourceHash: originalHash, operations };
  if (process.argv.includes('--mcp'))
    for (const bundled of [false, true]) {
      const result = callImportMcp<{ sourceHash: string }>(
        project.root,
        'model.query',
        { path },
        { bundled },
      );
      assert.equal(result.sourceHash, originalHash);
      callImportMcp(
        project.root,
        'model.preview',
        { command: 'model.edit', input },
        { bundled },
      );
      assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
    }
  const change = await changes.propose({
    summary: 'Widen the vessel symmetrically, retaining wall thickness',
    operations: [{ command: 'model.edit', input }],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  assert.equal(readFileSync(join(project.root, path), 'utf8'), expected);
  const reopened = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  try {
    const result = reopened.execute('model.query', { path }).data as {
      sourceHash: string;
    };
    assert.equal(result.sourceHash, modelSourceHash(expected));
    assert.equal(
      buildModelArtifact(readFileSync(join(project.root, path), 'utf8'))
        .artifactHash,
      buildModelArtifact(expected).artifactHash,
    );
  } finally {
    reopened.dispose();
  }
  const images: Record<string, string[]> = {};
  async function observe(label: string, source: string) {
    const result = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(source),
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
  if (process.argv.includes('--observe')) await observe('edited', expected);
  changes.rollback(change.id);
  assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
  if (process.argv.includes('--observe')) {
    await observe('original', original);
    assert(
      images.original.some(
        (file, i) => !readFileSync(file).equals(readFileSync(images.edited[i])),
      ),
      'Shape edit must change observed output',
    );
  }
  const report = {
    result: 'passed',
    evidence,
    sourceHash: originalHash,
    editedSourceHash: modelSourceHash(expected),
    artifactHash: artifact.artifactHash,
    triangles: artifact.triangleCount,
    continuousTopology: true,
    mirroredWallEdit: true,
    reopenRebuild: true,
    exactRollback: true,
    images,
    copilotAuthored: false,
    visualAcceptance: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  registry.dispose();
  manager.closeProject();
}
