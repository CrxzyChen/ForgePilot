import { resolveObjSource } from './model-obj-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Private glTF-shaped interchange reuses validation/rendering; original OBJ snapshots remain authoritative. */
export function normalizeObjSource(
  sourcePath: string,
  files: ReadonlyMap<string, Uint8Array>,
  settings: {
    metersPerUnit: number;
    upAxis: 'Y' | 'Z';
    missingNormals: 'reject' | 'generate-flat';
  },
) {
  if (
    !Number.isFinite(settings.metersPerUnit) ||
    settings.metersPerUnit <= 0 ||
    settings.metersPerUnit > 1e6 ||
    !['Y', 'Z'].includes(settings.upAxis)
  )
    throw new ModelDocumentError(
      'MODEL_OBJ_SETTINGS_INVALID',
      '/settings',
      'Explicit positive bounded unit scale and Y/Z up axis required.',
    );
  const source = resolveObjSource(sourcePath, files, settings);
  const chunks: Uint8Array[] = [];
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  let byteLength = 0;
  const attribute = (
    values: number[],
    type: 'VEC3' | 'VEC2' | 'SCALAR',
    integer = false,
  ) => {
    const width = type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : 1;
    const min = Array<number>(width).fill(Infinity);
    const max = Array<number>(width).fill(-Infinity);
    const bytes = new Uint8Array(values.length * 4);
    const view = new DataView(bytes.buffer);
    values.forEach((value, index) => {
      const decoded = integer ? value : Math.fround(value);
      min[index % width] = Math.min(min[index % width], decoded);
      max[index % width] = Math.max(max[index % width], decoded);
      if (integer) view.setUint32(index * 4, value, true);
      else view.setFloat32(index * 4, value, true);
    });
    const bufferView = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: byteLength,
      byteLength: bytes.byteLength,
    });
    byteLength += bytes.byteLength;
    chunks.push(bytes);
    accessors.push({
      bufferView,
      componentType: integer ? 5125 : 5126,
      count: values.length / (type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : 1),
      type,
      min,
      max,
    });
    return accessors.length - 1;
  };
  const transform = (values: number[], scale: number) => {
    const result: number[] = [];
    for (let i = 0; i < values.length; i += 3) {
      const [x, y, z] = values.slice(i, i + 3);
      result.push(
        x * scale,
        (settings.upAxis === 'Z' ? z : y) * scale,
        (settings.upAxis === 'Z' ? -y : z) * scale,
      );
    }
    return result;
  };
  const imagePaths = [...source.images.keys()].sort();
  const materials = source.materials.map((material) => ({
    name: material.name,
    pbrMetallicRoughness: {
      baseColorFactor: [...(material.baseColor ?? [1, 1, 1]), 1],
      metallicFactor: 0,
      roughnessFactor: 1,
      ...(material.texturePath
        ? {
            baseColorTexture: {
              index: imagePaths.indexOf(material.texturePath),
            },
          }
        : {}),
    },
  }));
  const needsDefaultMaterial = source.geometry.parts.some(
    (part) => part.material === null,
  );
  const defaultMaterialIndex = materials.length;
  if (needsDefaultMaterial) {
    if (materials.length >= 16)
      throw new ModelDocumentError(
        'MODEL_OBJ_MATERIAL_INVALID',
        '/materials',
        'Default plus declared materials exceed budget.',
      );
    materials.push({
      name: 'Default (OBJ)',
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
    });
  }
  const meshes = source.geometry.parts.map((part) => {
    const attributes: Record<string, number> = {
      POSITION: attribute(
        transform(part.positions, settings.metersPerUnit),
        'VEC3',
      ),
      NORMAL: attribute(transform(part.normals, 1), 'VEC3'),
    };
    // OBJ texture origin is bottom-left; glTF image UV convention is top-left.
    if (part.uvs.length)
      attributes.TEXCOORD_0 = attribute(
        part.uvs.map((v, i) => (i % 2 ? 1 - v : v)),
        'VEC2',
      );
    return {
      primitives: [
        {
          attributes,
          indices: attribute(part.indices, 'SCALAR', true),
          mode: 4,
          ...(part.material === null
            ? { material: defaultMaterialIndex }
            : {
                material: source.materials.findIndex(
                  (material) => material.name === part.material,
                ),
              }),
        },
      ],
    };
  });
  const buffer = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const document: Record<string, unknown> = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: source.geometry.parts.map((_, index) => index) }],
    nodes: source.geometry.parts.map((part, mesh) => ({
      name: part.name,
      mesh,
    })),
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
    images: imagePaths.map((path) => ({
      uri: path.split('/').map(encodeURIComponent).join('/'),
    })),
    textures: imagePaths.map((_, index) => ({ source: index })),
  };
  return {
    ...source,
    document,
    buffers: [buffer],
    dependencies: source.images,
    conversions: [
      ...(needsDefaultMaterial ? ['OBJ_DEFAULT_WHITE_MATERIAL'] : []),
      ...(source.geometry.generatedNormals
        ? ['OBJ_GENERATED_FLAT_NORMALS']
        : []),
      ...(settings.metersPerUnit !== 1 ? ['OBJ_UNIT_SCALE'] : []),
      ...(settings.upAxis !== 'Y' ? ['OBJ_UP_AXIS'] : []),
      ...(source.geometry.parts.some((part) => part.uvs.length)
        ? ['OBJ_UV_ORIGIN']
        : []),
    ],
  };
}
