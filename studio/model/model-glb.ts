import { createHash } from 'node:crypto';
import {
  buildModelArtifact,
  MODEL_ADAPTER_TUPLE,
  modelSourceHash,
  type ModelBuildArtifact,
} from './model-build.ts';
import { parseModelRecipe } from './model-recipe.ts';
import { resolveMaterialSources } from './material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { inspectModelImage } from './model-image-inspection.ts';
import { buildImportedGeometry } from './model-import-geometry.ts';
import type { ImportedDocument } from './model-import-overrides.ts';
import { modelExportCompatibility } from './model-export-compatibility.ts';
import { indexModelGlbMesh } from './model-glb-indexing.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS } from './material-textures.ts';
import { DEFAULT_RECIPE_SAMPLER, gltfMaterialSampler } from './material-sampler.ts';
import type { ModelTextureReference } from '../contracts/material-source.ts';

type TextureInputs = {
  images: ReadonlyMap<
    string,
    { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }
  >;
  inspectorExecutable: string;
};

export const MODEL_GLB_EXPORTER = 'forgepilot-glb/5';

/** Derived self-contained geometry. Texture decoding is device-free; run in the model worker. */
export function exportModelGlb(
  source: string,
  textureInputs?: {
    images: ReadonlyMap<
      string,
      { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }
    >;
    inspectorExecutable: string;
  },
  materialSources?: ReadonlyMap<string, string>,
  options: { includeSourceVertexIds?: boolean } = {},
) {
  const recipe = resolveMaterialSources(
    parseModelRecipe(source),
    materialSources,
  );
  const artifact = buildModelArtifact(source, { materialSources, ...options });
  return encodeModelGlb(recipe, artifact, textureInputs);
}

/** Export verified imported data without fabricating a parametric recipe. No writes. */
export function exportImportedModelGlb(input: {
  modelId: string;
  name: string;
  sourceHash: string;
  document: ImportedDocument;
  images: ReadonlyMap<
    string,
    { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }
  >;
  inspectorExecutable: string;
}) {
  if (!/^[a-f0-9]{64}$/.test(input.sourceHash))
    throw new ModelDocumentError(
      'MODEL_EXPORT_SOURCE_HASH',
      '/sourceHash',
      'Expected verified descriptor hash.',
    );
  const draw = buildImportedGeometry(input.modelId, input.document);
  const artifact: ModelBuildArtifact = {
    schemaVersion: '1.0.0',
    modelId: input.modelId,
    sourceHash: input.sourceHash,
    artifactHash: modelSourceHash(
      JSON.stringify({ adapterTuple: MODEL_ADAPTER_TUPLE, draw }),
    ),
    adapterTuple: MODEL_ADAPTER_TUPLE,
    geometry: draw.geometry,
    partCount: draw.geometry.meshes.length,
    triangleCount: draw.geometry.triangleCount,
    materialCount: draw.geometry.materials.length,
  };
  const images = new Map<
    string,
    { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }
  >();
  const samplers = new Map<string, Record<string, number>>();
  for (const texture of draw.textures) {
    const image = input.images.get(texture.imageHash);
    if (!image || modelSourceHashBytes(image.bytes) !== texture.imageHash)
      throw new ModelDocumentError(
        'MODEL_EXPORT_TEXTURE_INTEGRITY',
        '/images',
        'Missing or changed imported texture.',
      );
    images.set(texture.resourceId, image);
    samplers.set(texture.resourceId, {
      wrapS: texture.sampler.wrapS,
      wrapT: texture.sampler.wrapT,
      ...(texture.sampler.minFilter === null
        ? {}
        : { minFilter: texture.sampler.minFilter }),
      ...(texture.sampler.magFilter === null
        ? {}
        : { magFilter: texture.sampler.magFilter }),
    });
  }
  return encodeModelGlb(
    {
      modelId: input.modelId,
      name: input.name,
      materials: draw.geometry.materials,
      parts: input.document.nodes,
    },
    artifact,
    { images, inspectorExecutable: input.inspectorExecutable },
    {
      samplers,
      doubleSided: new Map(
        draw.materialSettings.map((row) => [row.id, row.doubleSided]),
      ),
    },
  );
}
function modelSourceHashBytes(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}
import { materialTextureIds } from './material-textures.ts';
function encodeModelGlb(
  recipe: {
    modelId: string;
    name: string;
    materials: ModelBuildArtifact['geometry']['materials'];
    parts: { id: string; name: string }[];
  },
  artifact: ModelBuildArtifact,
  textureInputs?: TextureInputs,
  imported?: {
    samplers: ReadonlyMap<string, Record<string, number>>;
    doubleSided: ReadonlyMap<string, boolean>;
  },
) {
  if (!artifact.geometry.meshes.length)
    throw new ModelDocumentError(
      'MODEL_EXPORT_EMPTY',
      '/parts',
      'An empty model cannot be published.',
    );
  for (const material of recipe.materials)
    if (
      material.baseColor[3] !== 1 &&
      material.alphaMode !== 'MASK' &&
      material.alphaMode !== 'BLEND'
    )
      throw new ModelDocumentError(
        'MODEL_EXPORT_ALPHA_UNSUPPORTED',
        `/materials/${material.id}/baseColor`,
        'Non-unit alpha requires explicit MASK or BLEND mode.',
      );

  const chunks: Buffer[] = [];
  const bufferViews: {
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target?: number;
  }[] = [];
  const imageInputs: {
    resourceId: string;
    bytes: Buffer;
    mimeType: 'image/png' | 'image/jpeg';
    sha256: string;
  }[] = [];
  const imageIndices = new Map<string, number>();
  let decodedTextureBytes = 0,
    encodedTextureBytes = 0;
  for (const id of recipe.materials.flatMap(materialTextureIds)) {
    if (!id || imageIndices.has(id)) continue;
    const input = textureInputs?.images.get(id);
    if (!input || !textureInputs)
      throw new ModelDocumentError(
        'MODEL_EXPORT_TEXTURE_MISSING',
        '/materials/textures',
        `Missing resolved texture resource: ${id}`,
      );
    encodedTextureBytes += input.bytes.length;
    if (encodedTextureBytes > 128 * 1024 * 1024)
      throw new ModelDocumentError(
        'MODEL_EXPORT_TEXTURE_BUDGET',
        '/materials',
        'Encoded texture budget exceeded.',
      );
    const media = inspectModelImage(
      input.bytes,
      input.mimeType,
      textureInputs.inspectorExecutable,
    );
    decodedTextureBytes += media.decodedBytes;
    if (decodedTextureBytes > 256 * 1024 * 1024)
      throw new ModelDocumentError(
        'MODEL_EXPORT_TEXTURE_BUDGET',
        '/materials',
        'Decoded texture budget exceeded.',
      );
    imageIndices.set(id, imageInputs.length);
    imageInputs.push({ resourceId: id, ...input, sha256: media.sha256 });
  }
  // Images and texture bindings have different identities: one image may be
  // sampled differently by two channels/materials. Never key this table by image alone.
  const samplerValues: Record<string, number>[] = [];
  const samplerIndices = new Map<string, number>();
  const textureValues: { source: number; sampler: number }[] = [];
  const textureIndices = new Map<string, number>();
  const textureIndex = (reference: ModelTextureReference) => {
    const sampler = imported?.samplers.get(reference.resourceId) ?? gltfMaterialSampler(reference.sampler ?? DEFAULT_RECIPE_SAMPLER);
    const samplerKey = JSON.stringify(sampler);
    let samplerIndex = samplerIndices.get(samplerKey);
    if (samplerIndex === undefined) {
      samplerIndex = samplerValues.length;
      samplerIndices.set(samplerKey, samplerIndex);
      samplerValues.push(sampler);
    }
    const source = imageIndices.get(reference.resourceId)!;
    const textureKey = `${source}/${samplerIndex}`;
    let index = textureIndices.get(textureKey);
    if (index === undefined) {
      index = textureValues.length;
      textureIndices.set(textureKey, index);
      textureValues.push({ source, sampler: samplerIndex });
    }
    return index;
  };
  for (const material of recipe.materials) {
    for (const channel of ALL_MATERIAL_TEXTURE_CHANNELS) if (material[channel]) textureIndex(material[channel]!);
    if (material.water) textureIndex(material.water.skyTexture);
    if (material.graph?.layerTexture) textureIndex(material.graph.layerTexture);
  }
  const accessors: {
    bufferView: number;
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
  }[] = [];
  let byteLength = 0;
  const accessor = (
    values: number[],
    width: number,
    indices = false,
    bounds = false,
  ) => {
    const bytes = Buffer.alloc(values.length * 4);
    const min = Array(width).fill(Infinity) as number[];
    const max = Array(width).fill(-Infinity) as number[];
    for (let i = 0; i < values.length; i++) {
      const value = indices ? values[i] : Math.fround(values[i]);
      if (!Number.isFinite(value))
        throw new ModelDocumentError(
          'MODEL_EXPORT_FLOAT_RANGE',
          '/geometry',
          'Geometry cannot be represented as finite float32.',
        );
      if (indices) bytes.writeUInt32LE(value, i * 4);
      else bytes.writeFloatLE(value, i * 4);
      min[i % width] = Math.min(min[i % width], value);
      max[i % width] = Math.max(max[i % width], value);
    }
    const view = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: byteLength,
      byteLength: bytes.length,
      target: indices ? 34963 : 34962,
    });
    chunks.push(bytes);
    byteLength += bytes.length;
    const id = accessors.length;
    accessors.push({
      bufferView: view,
      componentType: indices ? 5125 : 5126,
      count: values.length / width,
      type: width === 1 ? 'SCALAR' : `VEC${width}`,
      ...(bounds ? { min, max } : {}),
    });
    return id;
  };
  const parts = new Map(recipe.parts.map((part) => [part.id, part]));
  const materials = recipe.materials.map((material) => ({
    name: material.name,
    ...(material.emissiveFactor
      ? { emissiveFactor: material.emissiveFactor }
      : {}),
    ...(material.emissiveTexture
      ? {
          emissiveTexture: {
            index: textureIndex(material.emissiveTexture),
            texCoord: 0,
          },
        }
      : {}),
    ...(material.normalTexture
      ? {
          normalTexture: {
            index: textureIndex(material.normalTexture),
            texCoord: 0,
            scale: material.normalTexture.scale ?? 1,
          },
        }
      : {}),
    extras: {
      materialId: material.id,
      ...(material.graph ? { forgepilotMaterialGraph: { ...material.graph,
        ...(material.graph.layerTexture ? { layerTexture: { index: textureIndex(material.graph.layerTexture) } } : {}),
      } } : {}),
      ...(material.pbr ? { forgepilotPbr: { version: 1 } } : {}),
      ...(material.water
        ? {
            forgepilotWater: {
              ...material.water,
              skyTexture: {
                index: textureIndex(material.water.skyTexture),
              },
            },
          }
        : {}),
      ...(material.toon
        ? { forgepilotToon: { version: 1, ...material.toon } }
        : {}),
      ...(material.outline
        ? { forgepilotOutline: { version: 1, ...material.outline } }
        : {}),
    },
    pbrMetallicRoughness: {
      baseColorFactor: material.baseColor,
      metallicFactor: material.pbr?.metallic ?? 0,
      roughnessFactor: material.pbr?.roughness ?? 1,
      ...(material.metallicRoughnessTexture
        ? {
            metallicRoughnessTexture: {
              index: textureIndex(material.metallicRoughnessTexture),
              texCoord: 0,
            },
          }
        : {}),
      ...(material.baseColorTexture
        ? {
            baseColorTexture: {
              index: textureIndex(material.baseColorTexture),
              texCoord: 0,
            },
          }
        : {}),
    },
    alphaMode: material.alphaMode ?? 'OPAQUE',
    ...(material.occlusionTexture
      ? {
          occlusionTexture: {
            index: textureIndex(material.occlusionTexture),
            texCoord: 0,
            strength: material.occlusionTexture.strength ?? 1,
          },
        }
      : {}),
    ...(material.alphaMode === 'MASK'
      ? { alphaCutoff: material.alphaCutoff ?? 0.5 }
      : {}),
    ...(imported
      ? { doubleSided: imported.doubleSided.get(material.id) ?? false }
      : material.doubleSided !== undefined
        ? { doubleSided: material.doubleSided }
        : {}),
  }));
  const materialIndices = new Map(
    recipe.materials.map((material, index) => [material.id, index]),
  );
  const meshes = artifact.geometry.meshes.map(indexModelGlbMesh).map((mesh) => ({
    name: parts.get(mesh.sourcePartId)!.name,
    extras: { partId: mesh.partId, sourcePartId: mesh.sourcePartId },
    primitives: [
      {
        attributes: {
          POSITION: accessor(mesh.positions, 3, false, true),
          NORMAL: accessor(mesh.normals, 3),
          TEXCOORD_0: accessor(mesh.uvs, 2),
          ...(mesh.tangents ? { TANGENT: accessor(mesh.tangents, 4) } : {}),
        },
        indices: accessor(mesh.indices, 1, true),
        material: materialIndices.get(mesh.materialId)!,
        mode: 4,
        ...(mesh.sourceVertexIds
          ? {
              extras: {
                forgepilotVertexMapping: {
                  version: 1,
                  partId: mesh.partId,
                  sourcePartId: mesh.sourcePartId,
                  vertexIds: mesh.sourceVertexIds,
                },
              },
            }
          : {}),
      },
    ],
  }));
  // Geometry is already world-transformed by the deterministic builder. Flat nodes
  // deliberately avoid applying authoring transforms a second time; recipe is authority.
  const nodes = meshes.map((mesh, index) => ({
    name: mesh.name,
    mesh: index,
    extras: mesh.extras,
  }));
  const images = imageInputs.map((image) => {
    const bufferView = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: byteLength,
      byteLength: image.bytes.length,
    });
    const padded = Buffer.alloc(Math.ceil(image.bytes.length / 4) * 4);
    image.bytes.copy(padded);
    chunks.push(padded);
    byteLength += padded.length;
    return {
      bufferView,
      mimeType: image.mimeType,
      extras: { resourceId: image.resourceId, sha256: image.sha256 },
    };
  });
  const document = {
    asset: { version: '2.0', generator: MODEL_GLB_EXPORTER },
    ...(recipe.materials.some(material => material.graph) ? {
      extensionsUsed: ['FORGEPILOT_material_graph'],
      extensionsRequired: ['FORGEPILOT_material_graph'],
      extensions: { FORGEPILOT_material_graph: { version: 1 } },
    } : {}),
    scene: 0,
    scenes: [{ name: recipe.name, nodes: nodes.map((_, index) => index) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
    ...(images.length
      ? {
          images,
          textures: textureValues,
          samplers: samplerValues,
        }
      : {}),
    extras: {
      modelId: recipe.modelId,
      sourceHash: artifact.sourceHash,
      geometryHash: artifact.artifactHash,
      transformsBaked: true,
    },
  };
  const json = Buffer.from(JSON.stringify(document), 'utf8');
  const jsonPadded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(jsonPadded);
  if (28 + jsonPadded.length + byteLength > 128 * 1024 * 1024)
    throw new ModelDocumentError(
      'MODEL_EXPORT_SIZE_BUDGET',
      '/materials',
      'Complete GLB exceeds the 128 MiB import/export budget.',
    );
  const binary = Buffer.concat(chunks, byteLength);
  const bytes = Buffer.alloc(12 + 8 + jsonPadded.length + 8 + binary.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(jsonPadded.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  jsonPadded.copy(bytes, 20);
  const binaryHeader = 20 + jsonPadded.length;
  bytes.writeUInt32LE(binary.length, binaryHeader);
  bytes.writeUInt32LE(0x004e4942, binaryHeader + 4);
  binary.copy(bytes, binaryHeader + 8);
  return {
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    sourceHash: artifact.sourceHash,
    geometryHash: artifact.artifactHash,
    exporterVersion: MODEL_GLB_EXPORTER,
    adapterTuple: artifact.adapterTuple,
    modelId: artifact.modelId,
    partCount: artifact.partCount,
    triangleCount: artifact.triangleCount,
    exportCompatibility: modelExportCompatibility(recipe.materials),
  };
}
