import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { MODEL_LIMITS, parseModelRecipe } from '../studio/model/model-recipe.ts';
import { ModelBuildJobs } from '../studio/model/model-build-jobs.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { startModelBuild } from '../studio/model/model-build-executor.ts';
import { composeProject } from '../studio/project/template-composer.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
const root = mkdtempSync(resolve('artifacts/model-source-capacity-'));
composeProject({
  destination: root,
  templateRoot: resolve('templates'),
  preset: 'empty-3d',
  name: 'Capacity test',
  namespace: 'capacity-test',
  engineVersion: 'test',
});
mkdirSync(join(root, 'models'), { recursive: true });
const vertices = [],
  edges: Array<{ id: string; vertices: [string, string] }> = [],
  faces = [];
const edgeIds = new Map<string, string>(),
  n = 64;
const vertex = (x: number, y: number) => `vertex:surface-${x}-${y}`;
for (let y = 0; y <= n; y++)
  for (let x = 0; x <= n; x++)
    vertices.push({ id: vertex(x, y), position: [x / n, y / n, 0] });
function edge(a: string, b: string) {
  const key = [a, b].sort().join('|');
  let id = edgeIds.get(key);
  if (!id) {
    id = `edge:surface-${edges.length}`;
    edgeIds.set(key, id);
    edges.push({ id, vertices: [a, b] });
  }
  return id;
}
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const v = [
      vertex(x, y),
      vertex(x + 1, y),
      vertex(x + 1, y + 1),
      vertex(x, y + 1),
    ];
    faces.push({
      id: `face:surface-${x}-${y}`,
      vertices: v,
      edges: v.map((a, i) => edge(a, v[(i + 1) % 4])),
    });
  }
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:capacity',
  name: 'Capacity surface',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:clay', name: 'Clay', baseColor: [0.6, 0.6, 0.6, 1] },
  ],
  parts: [
    {
      id: 'part:surface',
      name: 'Surface',
      parentId: null,
      materialId: 'material:clay',
      geometry: {
        kind: 'controlMesh',
        mesh: { schemaVersion: '1.0.0', vertices, edges, faces },
        shading: 'smooth',
        subdivision: 0,
      },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const source = JSON.stringify(recipe, null, 2) + '\n',
  path = 'models/surface.model.json';
assert(Buffer.byteLength(source) > 2_000_000);
parseModelRecipe(source);
writeFileSync(join(root, path), source);
const edited = applyModelOperations(source, [
  {
    kind: 'mesh.vertices.set',
    partId: 'part:surface',
    vertices: [{ id: vertex(32, 32), position: [0.5, 0.5, 0.02] }],
  },
]);
assert.notEqual(modelSourceHash(edited), modelSourceHash(source));
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const input = {
    path,
    expectedSourceHash: modelSourceHash(source),
    operations: [
      {
        kind: 'mesh.vertices.set',
        partId: 'part:surface',
        vertices: [{ id: vertex(32, 32), position: [0.5, 0.5, 0.02] }],
      },
    ],
  };
  registry.execute('model.preview', { command: 'model.edit', input });
  assert(readFileSync(join(root, path), 'utf8') === source);
  const proposal = await changes.propose({
    summary: 'Large surface edit',
    operations: [{ command: 'model.edit', input }],
  });
  assert.throws(() => changes.apply(proposal.id));
  changes.approve(proposal.id);
  changes.apply(proposal.id);
  assert(readFileSync(join(root, path), 'utf8') === edited);
  changes.rollback(proposal.id);
  assert(readFileSync(join(root, path), 'utf8') === source);
} finally {
  registry.dispose();
}
writeFileSync(join(root, path), edited);
let jobs = new ModelBuildJobs(root);
const input = {
  path,
  expectedSourceHash: modelSourceHash(edited),
  idempotencyKey: 'capacity',
};
const job = jobs.start(input);
assert.equal((await jobs.wait(job.id)).status, 'succeeded');
jobs = new ModelBuildJobs(root);
assert.equal(jobs.get(job.id).sourceHash, modelSourceHash(edited));
assert.equal(jobs.artifact(job.id).triangleCount, n * n * 2);
assert.equal(jobs.start(input).id, job.id);
const cancelled = jobs.start({ ...input, idempotencyKey: 'cancel' });
jobs.cancel(cancelled.id);
await jobs.wait(cancelled.id);
jobs.resume(cancelled.id);
assert.equal((await jobs.wait(cancelled.id)).status, 'succeeded');
// Boundary serialization: valid whitespace doubles in the persisted JSON string.
const small = JSON.stringify({ ...recipe, parts: [] });
const boundary =
  small + '\n'.repeat(MODEL_LIMITS.sourceBytes - Buffer.byteLength(small));
parseModelRecipe(boundary);
writeFileSync(join(root, path), boundary);
const last = jobs.start({
  path,
  expectedSourceHash: modelSourceHash(boundary),
  idempotencyKey: 'boundary',
});
assert.equal((await jobs.wait(last.id)).status, 'succeeded');
assert.equal(
  new ModelBuildJobs(root).get(last.id).sourceHash,
  modelSourceHash(boundary),
);
assert.throws(() => parseModelRecipe(boundary + ' '));
await assert.rejects(startModelBuild(boundary + ' ').result);
assert.equal(readFileSync(join(root, path), 'utf8'), boundary);
writeFileSync(
  join(root, 'evidence.json'),
  JSON.stringify(
    {
      result: 'passed',
      sourceBytes: Buffer.byteLength(source),
      limit: MODEL_LIMITS.sourceBytes,
      vertices: vertices.length,
      faces: faces.length,
      worker: true,
      reopen: true,
      cancelResume: true,
      boundary: true,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    result: 'passed',
    root,
    sourceBytes: Buffer.byteLength(source),
  }),
);
