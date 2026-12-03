import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh, linkAnimationModel, linkAnimationNodeMesh } from '../studio/animation/animation-mesh-link.ts';
import { animationProjectDependencies } from '../studio/animation/animation-project-dependencies.ts';
const sourceText = readFileSync('tests/fixtures/animation/deformation-strip.animation.json', 'utf8');
const modelText = readFileSync('tests/fixtures/animation/deformation-strip.model.json', 'utf8');
const source = parseAnimationSource(sourceText), first = source.skins[0]!;
source.skins = Array.from({ length: 9 }, (_, i) => ({ ...structuredClone(first), id: `skin:part-${i}` }));
source.meshes = [{ id: 'mesh-binding:part-node', meshResourceId: first.meshResourceId,
  meshPartId: first.meshPartId, bindMatrix: structuredClone(first.bindMatrix),
  vertexIds: first.vertices.map(row => row.vertexId), nodeId: 'node:unused-by-link' }];
let sourceReads = 0;
const resource = { id: first.meshResourceId, get source() { sourceReads++; return modelText; } };
const before = JSON.stringify(source), batch = linkAnimationModel(source, resource);
assert.equal(sourceReads, 1, 'All ten bindings share one validated parse of immutable source.');
assert.equal(batch.skins.size, 9); assert.equal(batch.nodes.size, 1);
for (const skin of source.skins) assert.deepEqual(batch.skins.get(skin.id), linkAnimationMesh(source, skin.id, resource));
assert.deepEqual(batch.nodes.get(source.meshes[0]!.id), linkAnimationNodeMesh(source, source.meshes[0]!.id, resource));
assert.equal(JSON.stringify(source), before);
const cases = ['ten-bindings-one-parse', 'single-and-batch-positions-identical', 'source-unchanged'];
const modelHash = createHash('sha256').update(modelText).digest('hex');
const manifest = JSON.stringify({ schemaVersion: '1.0.0', assets: [{ id: resource.id, kind: 'mesh', status: 'ready',
  source: { type: 'model-recipe', path: 'models/fixture.model.json', sourceHash: modelHash, modelId: JSON.parse(modelText).modelId } }] });
let modelReads = 0;
const dependencies = animationProjectDependencies(source, path => {
  if (path === 'assets/asset-manifest.json') return { path, source: manifest, hash: createHash('sha256').update(manifest).digest('hex') };
  assert.equal(path, 'models/fixture.model.json'); modelReads++;
  return { path, source: modelText, hash: modelHash };
});
assert.equal(modelReads, 1); assert.equal(dependencies.meshes.length, 9); assert.equal(dependencies.nodeMeshes?.length, 1);
assert.equal(dependencies.guards.length, 2);
cases.push('registered-resource-read-once-with-all-bindings-and-guards');
for (const [name, edit] of [
  ['last-part-missing', (s: typeof source) => { s.skins[8]!.meshPartId = 'part:missing'; }],
  ['last-part-unweighted', (s: typeof source) => { s.skins[8]!.vertices.pop(); }],
  ['last-part-stale-vertex', (s: typeof source) => { s.skins[8]!.vertices[0]!.vertexId = 'vertex:missing'; }],
  ['node-incomplete', (s: typeof source) => { s.meshes![0]!.vertexIds.pop(); }],
] as const) {
  const invalid = structuredClone(source); edit(invalid);
  assert.throws(() => linkAnimationModel(invalid, resource)); cases.push(name);
}
assert.throws(() => linkAnimationModel(source, { id: 'model:other', source: modelText }));
assert.throws(() => linkAnimationModel(source, { id: resource.id, source: '{' }));
cases.push('resource-identity-rejected', 'parser-cannot-be-bypassed');
const out = mkdtempSync(resolve('artifacts/animation-mesh-batch-'));
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const result = { status: 'PASS', cases, bindings: 10, batchSourceReads: 1,
  sourceSha256: hash(sourceText), modelSha256: hash(modelText),
  implementationSha256: hash(readFileSync('studio/animation/animation-mesh-link.ts', 'utf8')) };
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ out, ...result }));
