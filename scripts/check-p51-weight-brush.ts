import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { brushAnimationWeights, type WeightBrushOptions } from '../studio/animation/animation-weight-brush.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
import type { AnimationVector3 } from '../studio/contracts/animation-bindings.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-weight-brush-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const before = readFileSync(join(root, base.sourcePath), 'utf8');
const source = parseAnimationSource(before),
  skin = source.skins[0];
const [a, b] = skin.bindings.map((b) => b.boneId);
const analytic = structuredClone(source);
const ids = skin.vertices.slice(0, 3).map((v) => v.vertexId);
for (const v of analytic.skins[0].vertices.slice(0, 3))
  v.influences = [{ boneId: b, weight: 1 }];
const positions = new Map<string, AnimationVector3>(
  ids.map((id, i) => [id, [i * 0.5, 0, 0]]),
);
const options: WeightBrushOptions = {
  skinId: skin.id,
  boneId: a,
  fallbackBoneId: b,
  vertexIds: ids,
  radius: 1,
  hardness: 0,
  strength: 0.5,
  targetWeight: 1,
  maxInfluences: 2,
  centers: [[0, 0, 0]],
};
const first = brushAnimationWeights(analytic, positions, options);
const weight = (s: typeof source, index: number) =>
  s.skins[0].vertices[index].influences.find((i) => i.boneId === a)?.weight ??
  0;
assert.equal(weight(first.source, 0), 0.5);
assert.equal(weight(first.source, 1), 0.25);
assert.equal(weight(first.source, 2), 0);
assert.equal(first.reports.length, 2);
const masked = brushAnimationWeights(analytic, positions, {
  ...options,
  centers: [
    [0, 0, 0],
    [0, 0, 0],
  ],
  centerVertexIds: [[ids[0]], [ids[1]]],
});
assert.equal(weight(masked.source, 0), 0.5);
assert.equal(weight(masked.source, 1), 0.25);
assert.deepEqual(
  brushAnimationWeights(analytic, positions, {
    ...options,
    centerVertexIds: [[]],
  }).source,
  analytic,
);
for (const centerVertexIds of [
  [],
  [[ids[0], ids[0]]],
  [['unknown:vertex']],
  [[ids[0]], [ids[1]]],
])
  assert.throws(() =>
    brushAnimationWeights(analytic, positions, { ...options, centerVertexIds }),
  );
assert.equal(
  weight(
    brushAnimationWeights(analytic, positions, {
      ...options,
      centers: [
        [0, 0, 0],
        [0, 0, 0],
      ],
    }).source,
    0,
  ),
  0.75,
);
assert.deepEqual(
  brushAnimationWeights(analytic, positions, { ...options, strength: 0 })
    .source,
  analytic,
);
assert.equal(
  weight(
    brushAnimationWeights(analytic, positions, {
      ...options,
      vertexIds: [ids[0]],
    }).source,
    1,
  ),
  0,
);
assert.throws(() =>
  brushAnimationWeights(analytic, positions, {
    ...options,
    boneId: b,
    fallbackBoneId: null,
    targetWeight: 0,
  }),
);
const reduced = brushAnimationWeights(analytic, positions, {
  ...options,
  boneId: b,
  fallbackBoneId: a,
  targetWeight: 0,
});
assert.equal(weight(reduced.source, 0), 0.5);
assert.throws(() =>
  brushAnimationWeights(analytic, positions, { ...options, radius: 0 }),
);
assert.deepEqual(analytic.skins[0].vertices[0].influences, [
  { boneId: b, weight: 1 },
]);
const manifest = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
);
const asset = manifest.assets.find(
  (v: { id: string }) => v.id === skin.meshResourceId,
);
const mesh = linkAnimationMesh(source, skin.id, {
  id: skin.meshResourceId,
  source: readFileSync(join(root, asset.source.path), 'utf8'),
});
const paintBone = skin.bindings.find(
  (bone) => !skin.vertices[0].influences.some((i) => i.boneId === bone.boneId),
)!.boneId;
const args = {
  ...options,
  boneId: paintBone,
  fallbackBoneId: null,
  vertexIds: [ids[0]],
  centers: [mesh.get(ids[0])!],
  centerVertexIds: [[ids[0]]],
  path: base.sourcePath,
  expectedSourceHash: createHash('sha256').update(before).digest('hex'),
};
const preview = callImportMcp<{
  operations: unknown[];
  weightReports: unknown[];
}>(root, 'animation.weights.brush_preview', args);
assert.equal(preview.weightReports.length, 1);
assert.equal(readFileSync(join(root, base.sourcePath), 'utf8'), before);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  { summary: 'Paint selected vertex weights', operations: preview.operations },
);
callImportMcp(root, 'change.apply', proposal);
assert.deepEqual(
  JSON.parse(readFileSync(join(root, base.sourcePath), 'utf8')),
  brushAnimationWeights(source, mesh, args).source,
);
assert.throws(() =>
  callImportMcp(root, 'animation.weights.brush_preview', args),
);
const undo = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo weight stroke',
  },
);
callImportMcp(root, 'change.apply', undo);
assert.equal(readFileSync(join(root, base.sourcePath), 'utf8'), before);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      proposal,
      reports: first.reports,
      perDabMasks: true,
      exactRollback: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS brush falloff, ordered dabs, selection mask, fallback and MCP rollback: ' +
    evidence,
);
