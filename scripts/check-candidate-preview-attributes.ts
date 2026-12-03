import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { performance } from 'node:perf_hooks';
import { outlineVertices } from '../studio/model/outline-vertices.ts';
import { tangentBuffer } from '../studio/model/model-tangent-buffer.ts';
import { animationPreviewAttributes } from '../studio/electron/renderer/model-preview-attributes.ts';
import type { AssetCandidateModelPreview } from '../studio/contracts/asset-candidate-preview.ts';

const directory = process.argv[2];
assert(directory, 'Pass the isolated measured model fixture directory');
const model = deserialize(
  readFileSync(join(directory, 'model.bin')),
) as AssetCandidateModelPreview['model'];
assert(model.animation);
const cases: object[] = [];
for (const part of model.animation.parts) {
  const mesh = model.draw.geometry.meshes.find(
    (mesh) => mesh.partId === part.partId,
  )!;
  const material = model.draw.geometry.materials.find(
    (material) => material.id === mesh.materialId,
  )!;
  const started = performance.now();
  const previous = outlineVertices(mesh),
    previousTangents = material.normalTexture ? tangentBuffer(mesh) : null;
  const originalMs = performance.now() - started,
    nextStarted = performance.now();
  const next = animationPreviewAttributes(
    mesh,
    part,
    Boolean(material.normalTexture),
  );
  const preparedMs = performance.now() - nextStarted;
  assert.deepEqual(
    Buffer.from(next.vertices.buffer),
    Buffer.from(previous.buffer),
  );
  if (previousTangents)
    assert.deepEqual(
      Buffer.from(next.tangents!.buffer),
      Buffer.from(previousTangents.buffer),
    );
  assert.throws(
    () =>
      animationPreviewAttributes(mesh, { ...part, partId: 'part:wrong' }, true),
    /GEOMETRY_MISMATCH/,
  );
  assert.throws(
    () =>
      animationPreviewAttributes(
        mesh,
        { ...part, vertexCount: part.vertexCount - 1 },
        true,
      ),
    /GEOMETRY_MISMATCH/,
  );
  const invalid = part.vertexBytes.slice();
  new DataView(invalid.buffer).setFloat32(4, NaN, true);
  assert.throws(
    () =>
      animationPreviewAttributes(mesh, { ...part, vertexBytes: invalid }, true),
    /FRAME_INVALID/,
  );
  assert.throws(
    () => animationPreviewAttributes({ ...mesh, uvs: [] }, part, true),
    /UV_INVALID/,
  );
  cases.push({
    partId: part.partId,
    corners: part.vertexCount,
    byteIdentical: true,
    originalMs,
    preparedMs,
    negativeCases: 4,
  });
}
writeFileSync(
  join(directory, 'attribute-validation.json'),
  JSON.stringify({ status: 'PASS', cases }, null, 2),
);
console.log(JSON.stringify({ status: 'PASS', cases }));
