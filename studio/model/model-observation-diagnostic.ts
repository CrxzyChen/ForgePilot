import { readGlbContainer } from './model-glb-container.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function modelObservationDiagnostic(
  value: unknown,
): 'uv-checker' | undefined {
  if (value === undefined || value === 'uv-checker') return value;
  throw new ModelDocumentError(
    'MODEL_OBSERVATION_DIAGNOSTIC',
    '/diagnostic',
    'Expected uv-checker or omitted diagnostic.',
  );
}

// Deterministic 16x16 RGBA checker, not an authored or generated game asset.
const checker = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAI0lEQVR4nGPQdQz9//Dhw//k0gyUaAbRDKMuGHXBqAsGiQsALSeyHywuOKEAAAAASUVORK5CYII=',
  'base64',
);

/** Replace materials only in the private derived GLB. Geometry/UV buffers stay exact. */
export function checkerObservationGlb(bytes: Buffer): Buffer {
  const { document, binary } = readGlbContainer(bytes);
  if (
    !binary ||
    !Array.isArray(document.meshes) ||
    !Array.isArray(document.bufferViews)
  )
    throw new ModelDocumentError(
      'MODEL_OBSERVATION_DIAGNOSTIC',
      '/model',
      'Checker requires a self-contained mesh with UV0.',
    );
  for (const mesh of document.meshes) {
    for (const primitive of mesh.primitives) {
      if (!Number.isInteger(primitive.attributes?.TEXCOORD_0))
        throw new ModelDocumentError(
          'MODEL_OBSERVATION_DIAGNOSTIC',
          '/uv',
          'A primitive has no UV0; checker observation cannot diagnose missing UVs.',
        );
      primitive.material = 0;
    }
  }
  const imageView = document.bufferViews.length;
  document.bufferViews.push({
    buffer: 0,
    byteOffset: binary.byteLength,
    byteLength: checker.length,
  });
  document.buffers = [{ byteLength: binary.byteLength + checker.length }];
  document.images = [{ bufferView: imageView, mimeType: 'image/png' }];
  document.samplers = [
    { magFilter: 9728, minFilter: 9728, wrapS: 10497, wrapT: 10497 },
  ];
  document.textures = [{ sampler: 0, source: 0 }];
  document.materials = [
    {
      name: 'Diagnostic UV0 checker (16 cells per UV unit)',
      pbrMetallicRoughness: {
        baseColorFactor: [0, 0, 0, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
      emissiveFactor: [1, 1, 1],
      emissiveTexture: { index: 0, texCoord: 0 },
      alphaMode: 'OPAQUE',
      doubleSided: true,
    },
  ];
  // No material extensions survive the override; this is diagnostic appearance.
  delete document.extensionsRequired;
  delete document.extensionsUsed;
  const json = Buffer.from(JSON.stringify(document));
  const jsonLength = (json.length + 3) & ~3;
  const binLength = (binary.byteLength + checker.length + 3) & ~3;
  const output = Buffer.alloc(28 + jsonLength + binLength);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(jsonLength, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  output.fill(0x20, 20, 20 + jsonLength);
  json.copy(output, 20);
  output.writeUInt32LE(binLength, 20 + jsonLength);
  output.writeUInt32LE(0x004e4942, 24 + jsonLength);
  Buffer.from(binary).copy(output, 28 + jsonLength);
  checker.copy(output, 28 + jsonLength + binary.byteLength);
  return output;
}
