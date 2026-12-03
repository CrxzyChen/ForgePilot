import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { animationProjectDependencies } from '../studio/animation/animation-project-dependencies.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  fixture = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-unskinned-dependencies-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const read = (path: string) => {
  const source = readFileSync(join(root, path), 'utf8');
  return {
    path,
    source,
    hash: createHash('sha256').update(source).digest('hex'),
  };
};
const assets = JSON.parse(read('assets/asset-manifest.json').source).assets;
const asset = assets.find((a: { id: string }) => a.id === 'mesh:face');
const model = JSON.parse(read(asset.source.path).source),
  part = model.parts.find(
    (p: { geometry: { kind: string } }) => p.geometry.kind === 'controlMesh',
  );
const raw = structuredClone(fixture.source);
Object.assign(raw.meshes[0], {
  meshResourceId: asset.id,
  meshPartId: part.id,
  vertexIds: part.geometry.mesh.vertices.map((v: { id: string }) => v.id),
});
const source = parseAnimationSource(JSON.stringify(raw));
const linked = animationProjectDependencies(source, read);
assert.equal(linked.meshes.length, 0);
assert.equal(linked.nodeMeshes?.length, 1);
assert.equal(linked.nodeMeshes![0].vertexCount, raw.meshes[0].vertexIds.length);
assert(
  linked.guards.some(
    (g) =>
      g.path === asset.source.path && g.sha256 === read(asset.source.path).hash,
  ),
);
for (const mutate of [
  (v: typeof raw) => v.meshes[0].vertexIds.pop(),
  (v: typeof raw) => v.meshes[0].vertexIds.push('vertex:missing'),
  (v: typeof raw) => (v.meshes[0].meshResourceId = 'mesh:missing'),
]) {
  const value = structuredClone(raw);
  mutate(value);
  assert.throws(() =>
    animationProjectDependencies(
      parseAnimationSource(JSON.stringify(value)),
      read,
    ),
  );
}
assert.throws(
  () =>
    animationProjectDependencies(source, (p) => {
      const file = read(p);
      return p === asset.source.path ? { ...file, hash: '0'.repeat(64) } : file;
    }),
  /stale/,
);
const path = 'animations/unskinned.animation.json',
  content = JSON.stringify(source, null, 2) + '\n';
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Create explicit unskinned animation source',
    operations: [{ command: 'project.file.create', input: { path, content } }],
  },
);
callImportMcp(root, 'change.apply', proposal);
const expectedSourceHash = read(path).hash;
const query = callImportMcp<{ source: typeof source }>(
  root,
  'animation.query',
  { path, expectedSourceHash },
);
assert.deepEqual(query.source, source);
const dependencies = callImportMcp<typeof linked>(
  root,
  'animation.dependencies',
  { path, expectedSourceHash },
);
assert.deepEqual(dependencies, {
  path,
  sourceHash: expectedSourceHash,
  ...linked,
});
const describe = callImportMcp<{
  sourceSchemas: Record<string, unknown>;
  capability: { sourceVersions: string[] };
}>(root, 'animation.describe', {});
assert(describe.sourceSchemas['1.3.0']);
assert(describe.capability.sourceVersions.includes('1.3.0'));
const inverse = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo unskinned source creation',
  },
);
callImportMcp(root, 'change.apply', inverse);
assert.throws(() => read(path));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      dependencyGuards: linked.guards,
      stableVertices: raw.meshes[0].vertexIds.length,
      invalidDependenciesRejected: 4,
      mcpQueryAndDescribe: true,
      createInverse: true,
    },
    null,
    2,
  ),
);
console.log(output);
