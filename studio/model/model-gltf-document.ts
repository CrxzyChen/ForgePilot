import { readStaticGltfHierarchy } from './model-gltf-hierarchy.ts';
import { readStaticGltfPrimitive } from './model-gltf-primitive.ts';
import { inspectStaticGltfMaterial } from './model-gltf-material.ts';
import { readStaticGltfImages } from './model-gltf-image.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { prepareModelTangents } from './model-tangent-frame.ts';

/** Internal normalized adapter data, never an authoring protocol or persisted identity. */
export function readStaticGltfDocument(
  document: Record<string, unknown>,
  buffers: readonly Uint8Array[],
  dependencies: ReadonlyMap<string, Uint8Array>,
  inspectorExecutable: string,
  options: {
    selectedScene?: number;
    missingNormals: 'reject' | 'generate-flat';
    dropTangents?: boolean;
    preserveTangents?: boolean;
    normalMaps?: boolean;
    /** Persisted importer /1 and OBJ retain marker-gated material semantics. */
    standardPbr?: boolean;
    /** Internal host-verified image evidence; ordinary imports keep native inspection. */
    inspectImage?: Parameters<typeof readStaticGltfImages>[4];
  } = {
    missingNormals: 'reject',
  },
) {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('MODEL_GLTF_DOCUMENT_INVALID', path, message);
  };
  const object = (value: unknown, path: string): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail(path, 'Expected an object.');
    return value as Record<string, unknown>;
  };
  const asset = object(document.asset, '/asset');
  if (
    asset.version !== '2.0' ||
    (asset.minVersion !== undefined && asset.minVersion !== '2.0')
  )
    fail('/asset', 'Only glTF 2.0 is supported.');
  for (const key of [
    'animations',
    'skins',
    'extensionsRequired',
    'extensionsUsed',
  ]) {
    if (
      document[key] !== undefined &&
      (!Array.isArray(document[key]) || document[key].length !== 0)
    )
      fail(
        `/${key}`,
        'Animated or extended documents require a supported conversion.',
      );
  }
  if (document.extensions !== undefined)
    fail('/extensions', 'Document extensions require a supported conversion.');
  if (
    !Array.isArray(document.buffers) ||
    document.buffers.length !== buffers.length ||
    buffers.length > 256
  )
    fail('/buffers', 'Resolved buffers do not match the source table.');
  let bufferBytes = 0;
  (document.buffers as unknown[]).forEach((entry, index) => {
    const record = object(entry, `/buffers/${index}`);
    if (
      !Number.isSafeInteger(record.byteLength) ||
      (record.byteLength as number) <= 0 ||
      record.byteLength !== buffers[index].byteLength
    )
      fail(
        `/buffers/${index}`,
        'Resolved buffers must be sliced to their declared byte length.',
      );
    if (record.extensions !== undefined)
      fail(`/buffers/${index}/extensions`, 'Extended buffers are unsupported.');
    bufferBytes += buffers[index].byteLength;
  });
  if (bufferBytes > 128 * 1024 * 1024)
    fail('/buffers', 'Decoded buffer bytes exceed the model budget.');

  const hierarchy = readStaticGltfHierarchy(document, options.selectedScene);
  const meshes = document.meshes as Record<string, unknown>[];
  type Primitive = ReturnType<typeof readStaticGltfPrimitive>;
  type Material = ReturnType<typeof inspectStaticGltfMaterial>;
  const materialCache = new Map<number | undefined, Material>();
  const decoded = new Map<string, Primitive>();
  const parts: {
    adapterNodeIndex: number;
    adapterPrimitiveIndex: number;
    adapterMaterialIndex: number | null;
    geometry: Primitive;
  }[] = [];
  let triangleCount = 0;
  for (const node of hierarchy.nodes) {
    if (node.adapterMeshIndex === null) continue;
    const mesh = meshes[node.adapterMeshIndex];
    if (mesh.weights !== undefined || mesh.extensions !== undefined)
      fail('/meshes', 'Morph or extended meshes are unsupported.');
    if (
      !Array.isArray(mesh.primitives) ||
      !mesh.primitives.length ||
      mesh.primitives.length > 250
    )
      fail('/meshes', 'Expected a bounded, nonempty primitive table.');
    const primitives = mesh.primitives as unknown[];
    for (let index = 0; index < primitives.length; index++) {
      if (parts.length >= 250) fail('/meshes', 'Instanced parts exceed 250.');
      const primitive = object(primitives[index], '/meshes/primitives');
      const materialIndex = primitive.material as number | undefined;
      if (!materialCache.has(materialIndex)) {
        const material = inspectStaticGltfMaterial(
          document,
          primitive.material,
          options,
        );
        if (materialCache.size >= 16)
          fail('/materials', 'Used materials exceed 16.');
        materialCache.set(materialIndex, material);
      }
      const key = `${node.adapterMeshIndex}:${index}`;
      let geometry = decoded.get(key);
      if (!geometry) {
        geometry = readStaticGltfPrimitive(
          document,
          buffers,
          primitive,
          options,
        );
        if (
          materialCache.get(materialIndex)!.normalTexture &&
          !geometry.tangents
        ) {
          if (!geometry.normals || !geometry.uvs)
            fail(
              '/meshes/primitives',
              'Normal maps require normals and complete UV0.',
            );
          const frame = prepareModelTangents({
            ...geometry,
            normals: geometry.normals!,
            uvs: geometry.uvs!,
          });
          geometry = {
            ...geometry,
            positions: [...frame.positions],
            normals: [...frame.normals],
            uvs: [...frame.uvs],
            tangents: [...frame.tangents],
            indices: Array.from(
              { length: frame.positions.length / 3 },
              (_, i) => i,
            ),
            conversions: [
              ...geometry.conversions,
              'GENERATED_MIKKTSPACE_TANGENTS',
              ...(frame.recoveredCorners
                ? ['RECOVERED_ZERO_TANGENTS_FROM_UV_DERIVATIVES']
                : []),
            ],
          };
        }
        decoded.set(key, geometry);
      }
      triangleCount += geometry.triangleCount;
      if (
        materialCache.get(materialIndex)!.normalTexture &&
        (!geometry.tangents || !geometry.uvs)
      )
        fail(
          '/meshes/primitives',
          'Normal maps require prepared tangents and UV0.',
        );
      if (triangleCount > 100000)
        fail('/meshes', 'Instanced triangle count exceeds 100000.');
      if (
        (materialCache.get(materialIndex)!.baseColorTexture ||
          materialCache.get(materialIndex)!.emissiveTexture ||
          materialCache.get(materialIndex)!.metallicRoughnessTexture ||
          materialCache.get(materialIndex)!.occlusionTexture) &&
        !geometry.uvs
      )
        fail(
          '/meshes/primitives/attributes',
          'Textured primitives require UV0.',
        );
      parts.push({
        adapterNodeIndex: node.adapterNodeIndex,
        adapterPrimitiveIndex: index,
        adapterMaterialIndex: materialIndex ?? null,
        geometry,
      });
    }
  }
  if (!parts.length)
    fail('/scene', 'Selected scene has no static triangle geometry.');
  const images = readStaticGltfImages(
    document,
    buffers,
    dependencies,
    inspectorExecutable,
    options.inspectImage,
  );
  const materials = [...materialCache].map(([index, material]) => ({
    adapterMaterialIndex: index ?? null,
    ...material,
  }));
  const limitations = [
    ...new Set(materials.flatMap((material) => material.limitations)),
  ];
  const conversions = [
    ...new Set(parts.flatMap((part) => part.geometry.conversions)),
    ...(images.some((image) => image.alignmentPaddingBytes)
      ? ['NORMALIZED_EMBEDDED_PNG_ALIGNMENT_PADDING']
      : []),
  ];
  return {
    hierarchy,
    parts,
    materials,
    images,
    triangleCount,
    limitations,
    conversions,
    // Inspection is not permission to discard unsupported material properties.
    requiresConversion: limitations.length > 0 || conversions.length > 0,
  };
}
