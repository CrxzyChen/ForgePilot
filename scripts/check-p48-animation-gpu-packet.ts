import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { animationGpuPacket } from '../studio/animation/animation-gpu-packet.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';

const source = parseAnimationSource(
  readFileSync(
    'tests/fixtures/animation/deformation-strip.animation.json',
    'utf8',
  ),
);
const positions = linkAnimationMesh(source, source.skins[0].id, {
  id: 'model:analytic-strip',
  source: readFileSync(
    'tests/fixtures/animation/deformation-strip.model.json',
    'utf8',
  ),
});
const vertices = [...positions].flatMap(([vertexId, position]) =>
  [0, 1].map((seam) => ({
    vertexId,
    position,
    normal: [0, 0, 1],
    tangent: [1, 0, 0, 1],
    outlineNormal: [0, 0, 1],
    uv: [seam, 0.5],
  })),
);
const samples = [];
for (const tick of [0, 30, 60]) {
  const sample = sampleAnimationClip(source, source.clips[0].id, tick, 60);
  const poses = new Map(sample.poses.map((entry) => [entry.id, entry.pose]));
  const packet = animationGpuPacket(
    source,
    source.skins[0].id,
    vertices,
    poses,
  );
  const expected = skinAnimationPositions(
    source,
    source.skins[0].id,
    positions,
    poses,
  );
  const reordered = structuredClone(source);
  reordered.skins[0].bindings.reverse();
  reordered.skins[0].vertices.reverse();
  assert.deepEqual(
    animationGpuPacket(reordered, source.skins[0].id, vertices, poses),
    packet,
  );
  assert.throws(() =>
    animationGpuPacket(
      source,
      source.skins[0].id,
      [{ ...vertices[0], vertexId: 'vertex:absent' }],
      poses,
    ),
  );
  samples.push({
    tick,
    vertexBytes: [...packet.vertexBytes],
    nativeBytes: [...packet.nativeBytes],
    paletteBytes: [...packet.paletteBytes],
    expected: vertices.map((vertex) => expected.get(vertex.vertexId)),
  });
}
const directory = mkdtempSync(resolve('artifacts/p48-gpu-packet-'));
const path = resolve(directory, 'packet.json');
writeFileSync(path, JSON.stringify({ samples }));
console.log(
  `PASS semantic GPU packet: stable slots, repeated render vertices, source sampling, missing-ID rejection; native fixture: ${path}`,
);
