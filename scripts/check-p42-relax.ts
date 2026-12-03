import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { controlBustFixture } from './fixtures/control-bust.ts';
import { relaxControlVertices } from '../studio/model/control-mesh-relax.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { MODEL_OPERATION_SCHEMA } from '../studio/model/model-operation-schema.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const recipe = controlBustFixture(),
  geometry = recipe.parts[0].geometry;
assert(geometry.kind === 'controlMesh');
const mesh = geometry.mesh,
  before = structuredClone(mesh),
  ids = [
    'vertex:cheek-front',
    'vertex:cheek-front-r1',
    'vertex:cheek-front-l1',
  ];
const result = relaxControlVertices(mesh, ids, 0.25, 2);
assert.deepEqual(mesh, before);
assert.deepEqual(result.edges, mesh.edges);
assert.deepEqual(result.faces, mesh.faces);
assert.notDeepEqual(result.vertices, mesh.vertices);
for (const vertex of result.vertices)
  if (!ids.includes(vertex.id))
    assert.deepEqual(
      vertex,
      mesh.vertices.find((v) => v.id === vertex.id),
    );
assert.deepEqual(
  relaxControlVertices(mesh, [...ids].reverse(), 0.25, 2),
  result,
);
const reversed = structuredClone(mesh);
reversed.edges.reverse();
assert.deepEqual(
  relaxControlVertices(reversed, ids, 0.25, 2).vertices,
  result.vertices,
);
const first = mesh.vertices.find((v) => v.id === ids[0])!,
  ring = mesh.edges
    .filter((e) => e.vertices.includes(first.id))
    .map((e) => e.vertices.find((id) => id !== first.id)!)
    .sort();
const expected = first.position.map(
  (v, axis) =>
    v +
    (ring.reduce(
      (s, id) => s + mesh.vertices.find((v) => v.id === id)!.position[axis],
      0,
    ) /
      ring.length -
      v) *
      0.25,
);
assert.deepEqual(
  relaxControlVertices(mesh, [first.id], 0.25, 1).vertices.find(
    (v) => v.id === first.id,
  )!.position,
  expected,
);
const crease = mesh.edges.find((e) => e.vertices.includes(first.id))!;
assert.throws(
  () => relaxControlVertices(mesh, [first.id], 0.25, 1, [crease.id]),
  /fixed boundary or crease/,
);
const open = structuredClone(mesh);
open.faces = open.faces.filter((f) => f.id !== 'face:base');
assert.throws(
  () => relaxControlVertices(open, ['vertex:chest-front'], 0.25, 1),
  /fixed boundary or crease/,
);
for (const input of [
  [[], 0.25, 1],
  [[ids[0], ids[0]], 0.25, 1],
  [['vertex:missing'], 0.25, 1],
  [ids, NaN, 1],
  [ids, 0, 1],
  [ids, 1.1, 1],
  [ids, 0.25, 0],
  [ids, 0.25, 21],
  [ids, 0.25, 1.5],
])
  assert.throws(() => relaxControlVertices(mesh, input[0], input[1], input[2]));
const operations = [
  {
    kind: 'mesh.vertices.relax',
    partId: 'part:bust',
    vertexIds: ids,
    strength: 0.25,
    iterations: 2,
  },
];
const validate = new Ajv2020({ strict: false }).compile(MODEL_OPERATION_SCHEMA);
assert(validate(operations));
assert(!validate([{ ...operations[0], iterations: 21 }]));
assert.deepEqual(
  JSON.parse(applyModelOperations(JSON.stringify(recipe), operations)).parts[0]
    .geometry.mesh,
  result,
);
const evidence = mkdtempSync(resolve('artifacts/p42-relax-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'bust',
  name: 'Local shape relaxation',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe'),
  registry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath,
    playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
  });
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath,
  registry,
});
try {
  const path = 'models/bust.model.json';
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const original = readFileSync(join(project.root, path), 'utf8'),
    input = { path, expectedSourceHash: modelSourceHash(original), operations };
  for (const bundled of [
    false,
    ...(process.argv.includes('--bundled') ? [true] : []),
  ]) {
    callImportMcp(
      project.root,
      'model.preview',
      { command: 'model.edit', input },
      { bundled },
    );
    assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
  }
  const observe = async (name: string) => {
    const source = readFileSync(join(project.root, path), 'utf8'),
      r = await registry.executeAsync('model.observe', {
        path,
        expectedSourceHash: modelSourceHash(source),
        views: ['front', 'perspective'],
      });
    const images = (r.data as { images: { data: string }[] }).images;
    images.forEach((im, i) =>
      writeFileSync(
        join(evidence, `${name}-${i}.png`),
        Buffer.from(im.data, 'base64'),
      ),
    );
    return images;
  };
  const initial = await observe('before');
  const change = await changes.propose({
    summary: 'Local cage relaxation',
    operations: [{ command: 'model.edit', input }],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  assert.equal(
    readFileSync(join(project.root, path), 'utf8'),
    applyModelOperations(original, operations),
  );
  const after = await observe('after');
  assert(after.some((im, i) => im.data !== initial[i].data));
  changes.rollback(change.id);
  assert.equal(readFileSync(join(project.root, path), 'utf8'), original);
  const evidenceReport = {
    result: 'passed',
    evidence,
    root: project.root,
    explicitSelection: true,
    boundaryAndCreasePinned: true,
    deterministicJacobi: true,
    topologyUnchanged: true,
    sourceAndBundledMcp: process.argv.includes('--bundled'),
    exactRollback: true,
    copilotAuthored: false,
    visualAcceptance: false,
  };
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(evidenceReport, null, 2),
  );
  console.log(JSON.stringify(evidenceReport));
} finally {
  registry.dispose();
}
