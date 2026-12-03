import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeAnimationWeights, editAnimationWeights, type AnimationWeightEdit } from '../studio/animation/animation-weight-edit.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationMirrorPairs } from '../studio/animation/animation-mirror-pairs.ts';
import { autoAnimationWeights } from '../studio/animation/animation-auto-weights.ts';
import { animationIdentity } from '../studio/engine-math/animation-math.ts';
import type { AnimationVector3 } from '../studio/contracts/animation-bindings.ts';
const plane = {
  axis: 'x' as const,
  offset: 0,
  tolerance: 0.001,
  direction: 'positive-to-negative' as const,
};
const geometry = new Map<string, AnimationVector3>([
  ['left', [-1, 2, 0]],
  ['right', [1, 2, 0]],
  ['center', [0, 0, 0]],
]);
const paired = animationMirrorPairs(geometry, plane);
assert.equal(paired.complete, true);
assert.deepEqual(paired.vertexMap, [
  { fromVertexId: 'center', toVertexId: 'center' },
  { fromVertexId: 'right', toVertexId: 'left' },
]);
assert.deepEqual(
  animationMirrorPairs(new Map([...geometry].reverse()), plane),
  paired,
);
assert.deepEqual(
  animationMirrorPairs(geometry, {
    ...plane,
    direction: 'negative-to-positive',
  }).vertexMap.at(-1),
  { fromVertexId: 'left', toVertexId: 'right' },
);
const shifted = new Map(
  [...geometry].map(([id, p]) => [
    id,
    [p[0] + 4, p[1], p[2]] as AnimationVector3,
  ]),
);
assert.deepEqual(
  animationMirrorPairs(shifted, { ...plane, offset: 4 }),
  paired,
);
const seam = new Map(geometry);
seam.set('duplicate', [-1, 2, 0]);
assert.equal(animationMirrorPairs(seam, plane).complete, false);
assert.deepEqual(animationMirrorPairs(seam, plane).ambiguous[0].candidates, [
  'duplicate',
  'left',
]);
const collision = new Map(geometry);
collision.set('duplicate', [1, 2, 0]);
assert.equal(animationMirrorPairs(collision, plane).ambiguous.length, 2);
const missing = new Map(geometry);
missing.delete('left');
assert.deepEqual(animationMirrorPairs(missing, plane).unmatched, ['right']);
assert.throws(() => animationMirrorPairs(geometry, { ...plane, tolerance: 0 }));
const known = new Set(['bone:a', 'bone:b', 'bone:c']);
const raw = [
  { boneId: 'bone:c', weight: 0.2 },
  { boneId: 'bone:b', weight: 0.4 },
  { boneId: 'bone:a', weight: 0.4 },
];
const normalized = normalizeAnimationWeights(raw, 2, known);
assert.deepEqual(normalized.influences, [
  { boneId: 'bone:a', weight: 0.5 },
  { boneId: 'bone:b', weight: 0.5 },
]);
assert.deepEqual(normalized.removedBoneIds, ['bone:c']);
assert(Math.abs(normalized.removedWeightFraction - 0.2) < 1e-12);
assert.deepEqual(
  normalizeAnimationWeights([...raw].reverse(), 2, known),
  normalized,
);
for (const invalid of [
  [],
  [{ boneId: 'bone:a', weight: 0 }],
  [{ boneId: 'bone:missing', weight: 1 }],
  [{ boneId: 'bone:a', weight: -1 }],
  [{ boneId: 'bone:a', weight: NaN }],
  [raw[0], raw[0]],
])
  assert.throws(() => normalizeAnimationWeights(invalid, 2, known));
for (const limit of [0, 9, 1.5])
  assert.throws(() => normalizeAnimationWeights(raw, limit, known));
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-weight-edit-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const path = base.sourcePath;
const before = readFileSync(join(root, path), 'utf8');
const source = parseAnimationSource(before),
  skin = source.skins[0];
const mirrorSource = structuredClone(source);
const [left, right] = mirrorSource.skins[0].vertices;
const [boneA, boneB] = skin.bindings.map((b) => b.boneId);
const analyticSource = structuredClone(source);
analyticSource.skins[0].bindMatrix = animationIdentity();
for (const b of analyticSource.skeletons[0].bones) {
  b.parentId = null;
  b.pose = {
    translation: [b.id === boneA ? -1 : 1, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  };
}
const points = new Map<string, AnimationVector3>([
  [left.vertexId, [0, 0, 0]],
  [right.vertexId, [-1, 0, 0]],
]);
const autoOptions = {
  skinId: skin.id,
  vertexIds: [left.vertexId, right.vertexId],
  boneIds: [boneA, boneB],
  maxInfluences: 2,
  distanceFloor: 0.1,
};
const automatic = autoAnimationWeights(analyticSource, points, autoOptions);
assert.deepEqual(
  automatic.source.skins[0].vertices[0].influences.map((i) => i.weight),
  [0.5, 0.5],
);
assert(
  Math.abs(
    automatic.source.skins[0].vertices[1].influences.find(
      (i) => i.boneId === boneA,
    )!.weight -
      1 / 1.0025,
  ) < 1e-12,
);
assert.deepEqual(
  autoAnimationWeights(analyticSource, points, {
    ...autoOptions,
    boneIds: [...autoOptions.boneIds].reverse(),
  }).source,
  automatic.source,
);
const translated = structuredClone(analyticSource);
translated.skins[0].bindMatrix[12] = 5;
for (const b of translated.skeletons[0].bones) b.pose.translation[0] += 5;
assert.deepEqual(
  autoAnimationWeights(translated, points, autoOptions).source.skins[0]
    .vertices,
  automatic.source.skins[0].vertices,
);
assert.throws(() =>
  autoAnimationWeights(analyticSource, points, {
    ...autoOptions,
    distanceFloor: 0,
  }),
);
assert.throws(() =>
  autoAnimationWeights(analyticSource, points, {
    ...autoOptions,
    boneIds: ['bone:missing'],
  }),
);
left.influences = [
  { boneId: boneA, weight: 0.75 },
  { boneId: boneB, weight: 0.25 },
];
right.influences = [
  { boneId: boneA, weight: 0.125 },
  { boneId: boneB, weight: 0.875 },
];
const mirror: AnimationWeightEdit = {
  kind: 'weights.mirror',
  maxInfluences: 8,
  vertexMap: [
    { fromVertexId: left.vertexId, toVertexId: right.vertexId },
    { fromVertexId: right.vertexId, toVertexId: left.vertexId },
  ],
  boneMap: [
    { fromBoneId: boneA, toBoneId: boneB },
    { fromBoneId: boneB, toBoneId: boneA },
  ],
};
const mirrored = editAnimationWeights(mirrorSource, skin.id, [mirror]).source;
assert.deepEqual(mirrored.skins[0].vertices[0].influences, [
  { boneId: boneA, weight: 0.875 },
  { boneId: boneB, weight: 0.125 },
]);
assert.deepEqual(mirrored.skins[0].vertices[1].influences, [
  { boneId: boneB, weight: 0.75 },
  { boneId: boneA, weight: 0.25 },
]);
assert.deepEqual(
  editAnimationWeights(mirrorSource, skin.id, [
    { ...mirror, vertexMap: [...mirror.vertexMap].reverse() },
  ]).source,
  mirrored,
);
const twice = editAnimationWeights(mirrored, skin.id, [mirror]).source;
for (let i = 0; i < 2; i++)
  assert.deepEqual(
    Object.fromEntries(
      twice.skins[0].vertices[i].influences.map((v) => [v.boneId, v.weight]),
    ),
    Object.fromEntries(
      mirrorSource.skins[0].vertices[i].influences.map((v) => [
        v.boneId,
        v.weight,
      ]),
    ),
  );
for (const invalid of [
  { ...mirror, boneMap: mirror.boneMap.slice(0, 1) },
  { ...mirror, boneMap: [mirror.boneMap[0], mirror.boneMap[0]] },
  { ...mirror, vertexMap: [mirror.vertexMap[0], mirror.vertexMap[0]] },
  {
    ...mirror,
    vertexMap: [{ fromVertexId: 'vertex:missing', toVertexId: left.vertexId }],
  },
])
  assert.throws(() => editAnimationWeights(mirrorSource, skin.id, [invalid]));
const influences = skin.bindings
  .slice(0, 3)
  .map((b, i) => ({ boneId: b.boneId, weight: [0.2, 0.3, 0.5][i] }));
const edits: AnimationWeightEdit[] = [
  {
    kind: 'weights.set',
    vertexId: skin.vertices[0].vertexId,
    influences,
    maxInfluences: 3,
  },
  {
    kind: 'weights.normalize',
    vertexIds: [skin.vertices[0].vertexId],
    maxInfluences: 2,
  },
];
const result = editAnimationWeights(source, skin.id, edits);
assert.deepEqual(result.source.skeletons, source.skeletons);
assert.deepEqual(result.source.clips, source.clips);
assert.deepEqual(result.source.skins[0].bindings, skin.bindings);
assert.deepEqual(
  result.source.skins[0].vertices.slice(1),
  skin.vertices.slice(1),
);
assert.deepEqual(
  result.source.skins[0].vertices[0].influences.map((i) => i.weight),
  [0.625, 0.37499999999999994],
);
assert.equal(
  JSON.stringify(source),
  JSON.stringify(parseAnimationSource(before)),
);
assert.throws(() =>
  editAnimationWeights(source, skin.id, [
    ...edits,
    {
      kind: 'weights.normalize',
      vertexIds: ['vertex:missing'],
      maxInfluences: 2,
    },
  ]),
);
const args = {
  path,
  expectedSourceHash: createHash('sha256').update(before).digest('hex'),
  skinId: skin.id,
  edits,
};
const queryArgs = {
  path,
  expectedSourceHash: args.expectedSourceHash,
  skinId: skin.id,
  ...plane,
};
const meshPairs = callImportMcp<{
  vertexMap: { fromVertexId: string; toVertexId: string }[];
  dependencies: { guards: unknown[] };
}>(root, 'animation.weights.mirror_pairs', queryArgs);
assert.deepEqual(
  callImportMcp(root, 'animation.weights.mirror_pairs', queryArgs),
  meshPairs,
);
assert(meshPairs.dependencies.guards.length >= 2);
const vertexIds = new Set(skin.vertices.map((v) => v.vertexId));
assert(
  meshPairs.vertexMap.every(
    (p) => vertexIds.has(p.fromVertexId) && vertexIds.has(p.toVertexId),
  ),
);
assert.throws(() =>
  callImportMcp(root, 'animation.weights.mirror_pairs', {
    ...queryArgs,
    expectedSourceHash: '0'.repeat(64),
  }),
);
const preview = callImportMcp<{
  operations: unknown[];
  weightReports: unknown[];
}>(root, 'animation.weights.edit_preview', args);
assert.deepEqual(preview.weightReports, result.reports);
assert.equal(readFileSync(join(root, path), 'utf8'), before);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Edit vertex weights and influence limit',
    operations: preview.operations,
  },
);
callImportMcp(root, 'change.apply', proposal);
assert.deepEqual(
  JSON.parse(readFileSync(join(root, path), 'utf8')),
  result.source,
);
assert.throws(() =>
  callImportMcp(root, 'animation.weights.edit_preview', args),
);
const undo = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Restore vertex weights',
  },
);
callImportMcp(root, 'change.apply', undo);
assert.equal(readFileSync(join(root, path), 'utf8'), before);
const mirrorEdits: AnimationWeightEdit[] = [
  ...mirrorSource.skins[0].vertices.slice(0, 2).map((v) => ({
    kind: 'weights.set' as const,
    vertexId: v.vertexId,
    influences: v.influences,
    maxInfluences: 8,
  })),
  mirror,
];
const mirrorPreview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.weights.edit_preview',
  { ...args, edits: mirrorEdits },
);
assert.equal(readFileSync(join(root, path), 'utf8'), before);
const mirrorProposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Mirror selected vertex weights',
    operations: mirrorPreview.operations,
  },
);
callImportMcp(root, 'change.apply', mirrorProposal);
assert.deepEqual(JSON.parse(readFileSync(join(root, path), 'utf8')), mirrored);
const mirrorUndo = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: mirrorProposal.id,
    expectedProposalHash: mirrorProposal.proposalHash,
    summary: 'Undo weight mirror',
  },
);
callImportMcp(root, 'change.apply', mirrorUndo);
assert.equal(readFileSync(join(root, path), 'utf8'), before);
const autoPreview = callImportMcp<{
  operations: unknown[];
  weightReports: unknown[];
}>(root, 'animation.weights.auto_preview', {
  path,
  expectedSourceHash: args.expectedSourceHash,
  ...autoOptions,
});
assert.equal(autoPreview.weightReports.length, 2);
assert.equal(readFileSync(join(root, path), 'utf8'), before);
const autoProposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Initialize selected weights from bone segments',
    operations: autoPreview.operations,
  },
);
callImportMcp(root, 'change.apply', autoProposal);
const autoSaved = parseAnimationSource(readFileSync(join(root, path), 'utf8'));
assert.deepEqual(autoSaved.clips, source.clips);
assert.deepEqual(autoSaved.skins[0].vertices.slice(2), skin.vertices.slice(2));
for (const v of autoSaved.skins[0].vertices.slice(0, 2)) {
  assert(v.influences.length <= 2);
  assert(
    Math.abs(v.influences.reduce((sum, i) => sum + i.weight, 0) - 1) < 1e-12,
  );
}
const autoUndo = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: autoProposal.id,
    expectedProposalHash: autoProposal.proposalHash,
    summary: 'Undo automatic weights',
  },
);
callImportMcp(root, 'change.apply', autoUndo);
assert.equal(readFileSync(join(root, path), 'utf8'), before);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      proposal,
      mirrorProposal,
      autoProposal,
      simultaneousMirror: true,
      geometryPairs: meshPairs,
      reports: result.reports,
      deterministicReduction: true,
      exactRollback: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS stable weight edits, deterministic normalization, reduction reports and MCP rollback: ' +
    evidence,
);
