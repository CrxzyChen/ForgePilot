import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { readGlbContainer } from '../../studio/model/model-glb-container.ts';
import { readStaticGltfDocument } from '../../studio/model/model-gltf-document.ts';

/** Exercise GLB bytes -> preserved authored frame -> the production preview mesh. */
export function normalAuthoredGlb(source: ModelGeometryResult, rotate = false) {
  const geometry = structuredClone(source),
    mesh = geometry.meshes[0];
  if (rotate) {
    for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
      // Deliberately authored +Y tangent, different from the UV-derived horizontal frame.
      // A decoder that silently regenerates tangents must fail the visual comparison.
      mesh.tangents!.splice(vertex * 4, 3, 0, 1, 0);
    }
  }
  const arrays = [mesh.positions, mesh.normals, mesh.uvs, mesh.tangents!];
  const chunks = arrays.map((values) => {
    const bytes = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => bytes.writeFloatLE(v, i * 4));
    return bytes;
  });
  let offset = 0;
  const bufferViews = chunks.map((bytes) => {
    const entry = { buffer: 0, byteOffset: offset, byteLength: bytes.length };
    offset += bytes.length;
    return entry;
  });
  const primitive = {
    attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, TANGENT: 3 },
  };
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  mesh.positions.forEach((v, i) => {
    min[i % 3] = Math.min(min[i % 3], v);
    max[i % 3] = Math.max(max[i % 3], v);
  });
  const document = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: offset }],
    bufferViews,
    accessors: arrays.map((_, i) => ({
      bufferView: i,
      componentType: 5126,
      count: mesh.positions.length / 3,
      type: ['VEC3', 'VEC3', 'VEC2', 'VEC4'][i],
      ...(i === 0 ? { min, max } : {}),
    })),
    meshes: [{ primitives: [primitive] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const binary = Buffer.concat(chunks),
    bytes = Buffer.alloc(28 + padded.length + binary.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(bytes, 20);
  bytes.writeUInt32LE(binary.length, 20 + padded.length);
  bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(bytes, 28 + padded.length);
  const parsed = readGlbContainer(bytes);
  const model = readStaticGltfDocument(
    parsed.document,
    [parsed.binary!],
    new Map(),
    'unused-no-images',
    { missingNormals: 'reject', preserveTangents: true },
  );
  const decoded = model.parts[0].geometry;
  assert.deepEqual(decoded.tangents, mesh.tangents);
  assert.deepEqual(decoded.conversions, []);
  mesh.positions = decoded.positions;
  mesh.normals = decoded.normals;
  mesh.uvs = decoded.uvs!;
  mesh.indices = decoded.indices;
  mesh.tangents = decoded.tangents;
  return { geometry, bytes };
}
