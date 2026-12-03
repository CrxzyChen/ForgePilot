import { animationPreviewGpu } from '../studio/animation/animation-preview-gpu.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { readAnimationVertexMapping } from '../studio/animation/animation-vertex-mapping.ts';
import { modelResourceUsage } from '../studio/electron/renderer/model-resource-loader.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
const root = mkdtempSync(resolve('artifacts/p48-preview-mapping-'));
mkdirSync(resolve(root, 'assets'));
const model = readFileSync(
  'tests/fixtures/animation/deformation-strip.model.json',
  'utf8',
);
function preview(bytes: Buffer) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(resolve(root, 'assets/model.glb'), bytes);
  writeFileSync(
    resolve(root, 'assets/asset-manifest.json'),
    JSON.stringify({
      assets: [
        {
          id: 'mesh:mapping',
          kind: 'mesh',
          status: 'ready',
          path: 'assets/model.glb',
          sha256,
        },
      ],
    }),
  );
  return buildModelResourcePreview({
    kind: 'resource-preview',
    projectRoot: root,
    resourceId: 'mesh:mapping',
    expectedArtifactHash: sha256,
    requestId: 'mapping_test',
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  });
}
type FixtureDocument = {
  nodes: { scale?: number[] }[];
  meshes: {
    primitives: {
      attributes: { NORMAL?: number };
      indices: number;
      extras: { forgepilotVertexMapping: { vertexIds: string[] } };
    }[];
  }[];
  accessors: {
    bufferView: number;
    componentType: number;
    byteOffset?: number;
  }[];
  bufferViews: { byteOffset?: number }[];
};
function modify(
  bytes: Buffer,
  edit: (document: FixtureDocument, binary: Buffer) => void,
) {
  const { document, binary } = readGlbContainer(bytes);
  const bin = Buffer.from(binary!);
  edit(document as FixtureDocument, bin);
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const out = Buffer.alloc(28 + padded.length + bin.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + padded.length);
  out.writeUInt32LE(0x004e4942, 24 + padded.length);
  bin.copy(out, 28 + padded.length);
  return out;
}
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const samples: unknown[] = [];
for (const mirrored of [false, true]) {
  const recipe = JSON.parse(model);
  const text = JSON.stringify(recipe);
  let bytes = exportModelGlb(text, undefined, undefined, {
    includeSourceVertexIds: true,
  }).bytes;
  const expected = buildModelGeometry(text, { includeSourceVertexIds: true })
    .meshes[0];
  if (mirrored) {
    bytes = modify(bytes, (d) => {
      d.nodes[0].scale = [-1, 1, 1];
    });
    expected.positions = expected.positions.map((v, i) =>
      i % 3 === 0 ? -v : v,
    );
    for (let i = 0; i < expected.indices.length; i += 3)
      [expected.indices[i + 1], expected.indices[i + 2]] = [
        expected.indices[i + 2],
        expected.indices[i + 1],
      ];
  }
  const result = preview(bytes),
    mesh = result.preview.draw.geometry.meshes[0];
  assert.equal(mesh.sourcePartId, expected.sourcePartId);
  assert.deepEqual(mesh.sourceVertexIds, expected.sourceVertexIds);
  assert(
    mesh.sourceVertexIds!.length > new Set(mesh.sourceVertexIds).size,
    'seams retain repeated IDs',
  );
  mesh.positions.forEach((v, i) =>
    assert(Math.abs(v - expected.positions[i]) < 1e-6),
  );
  assert.deepEqual(mesh.indices, expected.indices);
  for (const tick of [0, 30, 60]) {
    const poses = new Map(
      sampleAnimationClip(source, source.clips[0].id, tick, 60).poses.map(
        (p) => [p.id, p.pose],
      ),
    );
    const adapted = animationPreviewGpu(
      source,
      source.skins[0].id,
      source.skins[0].meshResourceId,
      mesh,
      poses,
    );
    const cpu = skinAnimationPositions(
      source,
      source.skins[0].id,
      new Map(
        adapted.renderVertexIds.map((id, i) => [
          id,
          adapted.positions[i] as [number, number, number],
        ]),
      ),
      poses,
    );
    if (!mirrored)
      samples.push({
        tick,
        vertexBytes: [...adapted.packet.vertexBytes],
        paletteBytes: [...adapted.packet.paletteBytes],
        expected: adapted.renderVertexIds.map((id) => cpu.get(id)),
      });
  }
  assert.throws(
    () => animationPreviewGpu(source, source.skins[0].id, 'mesh:wrong', mesh),
    /identity/,
  );
  assert.throws(
    () =>
      animationPreviewGpu(
        source,
        source.skins[0].id,
        source.skins[0].meshResourceId,
        { ...mesh, sourceVertexIds: undefined },
      ),
    /mapping/,
  );
  assert.throws(
    () =>
      animationPreviewGpu(
        source,
        source.skins[0].id,
        source.skins[0].meshResourceId,
        {
          ...mesh,
          sourceVertexIds: mesh.sourceVertexIds!.map(() => 'vertex:absent'),
        },
      ),
    /influences/,
  );
  const noIds = structuredClone(result);
  delete noIds.preview.draw.geometry.meshes[0].sourceVertexIds;
  assert.equal(
    modelResourceUsage(result).payload - modelResourceUsage(noIds).payload,
    mesh.sourceVertexIds!.reduce((sum, id) => sum + id.length * 2 + 32, 0),
  );
  const invalid = modify(bytes, (d) =>
    d.meshes[0].primitives[0].extras.forgepilotVertexMapping.vertexIds.pop(),
  );
  assert.throws(() => preview(invalid), /mapping/i);
  // Equal vertex count, reordered indices: generating flat normals must reorder IDs too.
  const originalIndices = buildModelGeometry(text, {
    includeSourceVertexIds: true,
  }).meshes[0].indices;
  const reordered = [
    ...originalIndices.slice(3),
    ...originalIndices.slice(0, 3),
  ];
  const flat = modify(bytes, (d, bin) => {
    const p = d.meshes[0].primitives[0];
    delete p.attributes.NORMAL;
    const a = d.accessors[p.indices],
      v = d.bufferViews[a.bufferView];
    assert.equal(a.componentType, 5125);
    reordered.forEach((index, i) =>
      bin.writeUInt32LE(
        index,
        (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * 4,
      ),
    );
  });
  const prepared = planGltfImport({
    importId: 'import:mapping',
    sourcePath: 'model.glb',
    files: new Map([['model.glb', flat]]),
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    includeSourceVertexIds: true,
    missingNormals: 'generate-flat',
  });
  assert(prepared.document);
  assert.deepEqual(
    prepared.vertexMappings![0].mapping!.vertexIds,
    reordered.map((i) => expected.sourceVertexIds![i]),
  );
}
const staticResult = preview(exportModelGlb(model).bytes);
assert.equal(
  staticResult.preview.draw.geometry.meshes[0].sourceVertexIds,
  undefined,
);
assert.equal(readAnimationVertexMapping(undefined, 3), null);
for (const value of [
  null,
  {},
  {
    version: 1,
    partId: 'part:a',
    sourcePartId: 'part:a',
    vertexIds: ['vertex:a'],
  },
])
  assert.throws(() => readAnimationVertexMapping(value, 3));
writeFileSync(
  resolve(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      cases: [
        'published mapped GLB',
        'repeated seam IDs',
        'mirrored indices',
        'flat normal expansion',
        'invalid mapping rejection',
        'static fallback',
        'payload budget',
      ],
    },
    null,
    2,
  ),
);
writeFileSync(resolve(root, 'packet.json'), JSON.stringify({ samples }));
console.log(`PASS Studio resource preview semantic vertex mapping: ${root}`);
