import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { animationElbowGlb } from './fixtures/animation-elbow-glb.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-elbow-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const hash = (data: string | Uint8Array) =>
  createHash('sha256').update(data).digest('hex');
const bytes = animationElbowGlb();
assert.deepEqual(bytes, animationElbowGlb());
writeFileSync(join(root, 'elbow.glb'), bytes);
const apply = (operations: unknown[], summary: string) => {
  const proposal = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose',
    { summary, operations },
  );
  callImportMcp(root, 'change.apply', proposal);
  return proposal;
};
const inspection = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.import.inspect',
  {
    sourcePath: 'elbow.glb',
    expectedSourceHash: hash(bytes),
    importId: 'import:r8-elbow',
    animationId: 'animation:r8-elbow',
    modelId: 'model:r8-elbow',
    resourceId: 'mesh:r8-elbow',
    name: 'Continuous elbow sleeve',
    ticksPerSecond: 60,
    missingNormals: 'generate-flat',
  },
);
apply(
  inspection.operations,
  'Import original continuous elbow acceptance asset',
);
const sourcePath = readdirSync(join(root, 'animations'))
  .map((p) => 'animations/' + p)
  .find(
    (p) =>
      p.endsWith('.animation.json') &&
      JSON.parse(readFileSync(join(root, p), 'utf8')).animationId ===
        'animation:r8-elbow',
  )!;
assert(sourcePath);
const before = readFileSync(join(root, sourcePath), 'utf8'),
  source = parseAnimationSource(before),
  skin = source.skins[0];
const asset = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets.find((a: { id: string }) => a.id === skin.meshResourceId);
const vertices = linkAnimationMesh(source, skin.id, {
  id: asset.id,
  source: readFileSync(join(root, asset.source.path), 'utf8'),
});
assert.equal(vertices.size, 17 * 12);
const forearm = source.clips[0].tracks.find(
  (track) => track.target.kind === 'bone',
)!.target.id;
const deform = (s: typeof source, tick: number) =>
  skinAnimationPositions(
    s,
    skin.id,
    vertices,
    new Map(
      sampleAnimationSourceTick(s, s.clips[0].id, tick, false).poses.map(
        (p) => [p.id, p.pose],
      ),
    ),
  );
const straight = deform(source, 0),
  bent = deform(source, 30);
let maxError = 0;
for (const vertex of skin.vertices) {
  const p = vertices.get(vertex.vertexId)!,
    actual = bent.get(vertex.vertexId)!;
  const w = vertex.influences.find((i) => i.boneId === forearm)?.weight ?? 0;
  const expected = [
    (1 - w) * p[0] - w * (p[1] - 1),
    (1 - w) * p[1] + w * (1 + p[0]),
    p[2],
  ];
  for (let axis = 0; axis < 3; axis++) {
    assert(Math.abs(straight.get(vertex.vertexId)![axis] - p[axis]) < 1e-6);
    maxError = Math.max(maxError, Math.abs(expected[axis] - actual[axis]));
  }
}
assert(maxError < 1e-6);
const elbowIds = [...vertices]
  .filter(([, p]) => Math.abs(p[1] - 1) < 1e-6)
  .map(([id]) => id);
assert.equal(elbowIds.length, 12);
const preview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.weights.edit_preview',
  {
    path: sourcePath,
    expectedSourceHash: hash(before),
    skinId: skin.id,
    edits: elbowIds.map((vertexId) => ({
      kind: 'weights.set',
      vertexId,
      influences: [{ boneId: forearm, weight: 1 }],
      maxInfluences: 2,
    })),
  },
);
assert.equal(readFileSync(join(root, sourcePath), 'utf8'), before);
const proposal = apply(
  preview.operations,
  'Edit continuous elbow ring weights',
);
const edited = parseAnimationSource(
  readFileSync(join(root, sourcePath), 'utf8'),
);
const editedBent = deform(edited, 30);
assert.deepEqual(edited.clips, source.clips);
assert(
  elbowIds.some(
    (id) =>
      Math.hypot(...editedBent.get(id)!.map((v, i) => v - bent.get(id)![i])) >
      0.1,
  ),
);
for (const [id, p] of bent)
  if (!elbowIds.includes(id)) assert.deepEqual(editedBent.get(id), p);
writeFileSync(
  join(output, 'edited.animation.json'),
  JSON.stringify(edited, null, 2),
);
const rollback = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Restore continuous elbow weights',
  },
);
callImportMcp(root, 'change.apply', rollback);
assert.equal(readFileSync(join(root, sourcePath), 'utf8'), before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      sourcePath,
      asset,
      skinId: skin.id,
      forearm,
      proposal,
      rollback,
      maxError,
      vertexCount: vertices.size,
      origin: 'scripts/fixtures/animation-elbow-glb.ts',
      bent: Object.fromEntries(bent),
      editedBent: Object.fromEntries(editedBent),
    },
    null,
    2,
  ),
);
console.log(
  'PASS continuous elbow import, analytic deformation, MCP weight edit and exact rollback: ' +
    output,
);
