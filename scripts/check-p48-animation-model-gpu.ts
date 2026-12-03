import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { animationModelGpu } from '../studio/animation/animation-model-gpu.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { spawnSync } from 'node:child_process';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { skinAnimationPositions, animationSkinPalette } from '../studio/animation/animation-skinning.ts';
import type { AnimationVector3 } from '../studio/contracts/animation-bindings.ts';
const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const model = JSON.parse(
  readFileSync('tests/fixtures/animation/deformation-strip.model.json', 'utf8'),
);
model.parts[0].geometry.mesh.vertices[0].position[0] = -0.45;
model.parts[0].transform.translation = [0.25, 0, 0];
const text = JSON.stringify(model);
const original = buildModelGeometry(text),
  mapped = buildModelGeometry(text, { includeSourceVertexIds: true });
assert(!original.meshes[0].sourceVertexIds);
const stripped = structuredClone(mapped);
for (const mesh of stripped.meshes) delete mesh.sourceVertexIds;
assert.deepEqual(stripped, original);
const samples = [];
const boundCases: Record<string, unknown>[] = [];
for (const tick of [0, 30, 60]) {
  const poses = new Map(
    sampleAnimationClip(source, source.clips[0].id, tick, 60).poses.map(
      (entry) => [entry.id, entry.pose],
    ),
  );
  const adapted = animationModelGpu(source, source.skins[0].id, text, poses);
  boundCases.push({
    tick,
    skinId: source.skins[0].id,
    meshId: source.skins[0].meshResourceId,
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:native-source',
      animationId: source.animationId,
      clipId: source.clips[0].id,
      simulationTicksPerSecond: 60,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: false,
    },
    partId: source.skins[0].meshPartId,
    weights: source.skins[0].vertices,
    palette: Object.fromEntries(
      animationSkinPalette(source, source.skins[0].id, poses),
    ),
    vertexBytes: [...adapted.packet.vertexBytes],
    paletteBytes: [...adapted.packet.paletteBytes],
  });
  const vertices = new Map(
    adapted.renderVertexIds.map((id, index) => [
      id,
      adapted.positions[index] as AnimationVector3,
    ]),
  );
  assert.equal(vertices.get('vertex:lower-left')![0], -0.2);
  const expected = skinAnimationPositions(
    source,
    source.skins[0].id,
    vertices,
    poses,
  );
  boundCases[boundCases.length - 1].expected = adapted.renderVertexIds.map(
    (id) => expected.get(id),
  );
  samples.push({
    tick,
    vertexBytes: [...adapted.packet.vertexBytes],
    nativeBytes: [...adapted.packet.nativeBytes],
    paletteBytes: [...adapted.packet.paletteBytes],
    expected: adapted.renderVertexIds.map((id) => expected.get(id)),
  });
}
const folder = mkdtempSync(resolve('artifacts/p48-edited-model-gpu-'));
mkdirSync(resolve(folder, 'animations'));
writeFileSync(
  resolve(folder, 'animations/source.animation.json'),
  JSON.stringify(source),
);
const published = exportModelGlb(text, undefined, undefined, {
  includeSourceVertexIds: true,
});
const glbPath = resolve(folder, 'mapped.glb');
writeFileSync(glbPath, published.bytes);
const expectedPath = resolve(folder, 'mapping.json');
writeFileSync(
  expectedPath,
  JSON.stringify(
    mapped.meshes.map((mesh) => ({
      partId: mesh.partId,
      sourcePartId: mesh.sourcePartId,
      vertexIds: mesh.indices.map((i) => mesh.sourceVertexIds![i]),
    })),
  ),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'static_glb::tests::reads_semantic_vertex_mapping',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: {
      ...process.env,
      AIGAME_MAPPED_GLB: glbPath,
      AIGAME_VERTEX_MAPPING: expectedPath,
    },
  },
);
assert.equal(native.status, 0, native.stdout + native.stderr);
const weightFixture = resolve(folder, 'weights.json');
boundCases.push(
  { ...boundCases[0], weights: [], reject: true },
  { ...boundCases[0], partId: 'part:wrong', reject: true },
  {
    ...boundCases[0],
    weights: source.skins[0].vertices.map((v) => ({
      ...v,
      influences: [{ boneId: 'bone:missing', weight: 1 }],
    })),
    reject: true,
  },
);
writeFileSync(weightFixture, JSON.stringify(boundCases));
const bound = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_mesh::tests::binds_current_model_weights',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: {
      ...process.env,
      AIGAME_MAPPED_GLB: glbPath,
      AIGAME_BOUND_MESH_FIXTURE: weightFixture,
      AIGAME_ANIMATION_ROOT: folder,
    },
  },
);
assert.equal(bound.status, 0, bound.stdout + bound.stderr);
writeFileSync(resolve(folder, 'packet.json'), JSON.stringify({ samples }));
console.log(
  `PASS current edited model GPU mapping and unchanged default geometry; ${folder}/packet.json`,
);
