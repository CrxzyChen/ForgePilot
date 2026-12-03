import { createHash } from 'node:crypto';
import { readGlbContainer } from '../model/model-glb-container.ts';
import { readStaticGltfAccessor } from '../model/model-gltf-accessor.ts';
import { readStaticGltfPrimitive } from '../model/model-gltf-primitive.ts';
import { inspectStaticGltfMaterial } from '../model/model-gltf-material.ts';
import { readStaticGltfImages } from '../model/model-gltf-image.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { readAnimationGltfHierarchy } from './animation-gltf-hierarchy.ts';
import { readAnimationGltfClips } from './animation-gltf-clips.ts';
import { readAnimationGltfMorph } from './animation-gltf-morph.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
import { readAnimationGltfWeights } from './animation-gltf-weights.ts';
import { readAnimationGltfBindings } from './animation-gltf-bindings.ts';
import { animationIdentity } from '../engine-math/animation-math.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type {
  AnimationSkin,
  AnimationMeshBinding,
} from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

export type AnimationGlbPartMapping = {
  nodeIndex: number;
  primitiveIndex: number;
  meshResourceId: string;
  meshPartId: string;
  vertexIds: readonly string[];
  morphTargets?: readonly { id: string; name: string }[];
} & (
  | { skinId: string; meshBindingId?: never }
  | { meshBindingId: string; skinId?: never }
);
export const animationGlbBindingId = (part: AnimationGlbPartMapping) =>
  part.skinId ?? part.meshBindingId;

/** Internal import core, no writes. Source indices never enter the AnimationSource. */
export function importAnimationGlb(input: {
  bytes: Uint8Array;
  animationId: string;
  ticksPerSecond: number;
  nodeIds: ReadonlyMap<number, string>;
  skeletonIds: ReadonlyMap<number, string>;
  clipIds: ReadonlyMap<number, string>;
  parts: readonly AnimationGlbPartMapping[];
  missingNormals?: 'reject' | 'generate-flat';
  materialMode?: 'standard-pbr';
  imageDependencies?: ReadonlyMap<string, Uint8Array>;
  inspectorExecutable?: string;
  /** Private worker path over independently host-decoded image evidence. */
  inspectImage?: Parameters<typeof readStaticGltfImages>[4];
}) {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError('ANIMATION_GLB_IMPORT_INVALID', path, message);
  };
  const { document, binary, ignoredChunkTypes } = readGlbContainer(input.bytes);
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
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    if (
      document[key] !== undefined &&
      (!Array.isArray(document[key]) || document[key].length !== 0)
    )
      fail(`/${key}`, 'Extended documents require an explicit conversion.');
  }
  if (document.extensions !== undefined)
    fail('/extensions', 'Document extensions are unsupported.');
  if (
    !Array.isArray(document.buffers) ||
    document.buffers.length !== 1 ||
    !binary
  )
    return fail(
      '/buffers',
      'Animation GLB core requires a single embedded BIN buffer.',
    );
  const buffer = object(document.buffers[0], '/buffers/0');
  if (
    buffer.uri !== undefined ||
    buffer.extensions !== undefined ||
    typeof buffer.byteLength !== 'number' ||
    !Number.isSafeInteger(buffer.byteLength) ||
    buffer.byteLength <= 0 ||
    buffer.byteLength > binary.byteLength ||
    binary.byteLength - buffer.byteLength > 3
  )
    return fail(
      '/buffers/0',
      'Invalid embedded buffer length, URI or extension.',
    );
  const buffers = [binary.subarray(0, buffer.byteLength)];
  if (
    Array.isArray(document.images) &&
    document.images.length &&
    !input.inspectorExecutable && !input.inspectImage
  )
    return fail(
      '/images',
      'Image inspection requires the configured Studio image inspector.',
    );
  const imageDependencies =
    input.imageDependencies ?? new Map<string, Uint8Array>();
  const images = readStaticGltfImages(
    document,
    buffers,
    imageDependencies,
    input.inspectorExecutable ?? '',
    input.inspectImage,
  );
  const dependencySnapshot = [...imageDependencies]
    .map(([path, bytes]) => ({
      path,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.byteLength,
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hierarchy = readAnimationGltfHierarchy({
    document,
    nodeIds: input.nodeIds,
    skeletonIds: input.skeletonIds,
  });
  if (!Array.isArray(input.parts) || input.parts.length > 256)
    fail('/partMapping', 'Part mapping exceeds skin budget.');
  const mapping = new Map<string, AnimationGlbPartMapping>();
  for (const part of input.parts) {
    if (
      !Number.isSafeInteger(part.nodeIndex) ||
      part.nodeIndex < 0 ||
      !Number.isSafeInteger(part.primitiveIndex) ||
      part.primitiveIndex < 0
    )
      fail('/partMapping', 'Invalid source part reference.');
    const key = `${part.nodeIndex}/${part.primitiveIndex}`;
    if (mapping.has(key))
      fail('/partMapping', 'Duplicate source part mapping.');
    mapping.set(key, part);
  }
  const morphs = new Map<
    string,
    Pick<AnimationMorphSet, 'targets' | 'tracks'>
  >();
  const morphTracks = new Map<number, AnimationMorphSet['tracks']>();
  for (const part of input.parts) {
    if (!part.morphTargets) continue;
    const converted = readAnimationGltfMorph({
      document,
      buffers,
      nodeIndex: part.nodeIndex,
      primitiveIndex: part.primitiveIndex,
      vertexIds: part.vertexIds,
      targets: part.morphTargets,
      clipIds: input.clipIds,
      ticksPerSecond: input.ticksPerSecond,
    });
    if (morphs.has(animationGlbBindingId(part)))
      fail('/partMapping', 'Duplicate morph skin identity.');
    morphs.set(animationGlbBindingId(part), converted);
    morphTracks.set(part.nodeIndex, [
      ...(morphTracks.get(part.nodeIndex) ?? []),
      ...converted.tracks,
    ]);
  }
  const clips = readAnimationGltfClips({
    document,
    buffers,
    ticksPerSecond: input.ticksPerSecond,
    clipIds: input.clipIds,
    nodeTargets: hierarchy.nodeTargets,
    ...(morphs.size ? { morphTracks } : {}),
  });
  const skins: AnimationSkin[] = [];
  const meshes: AnimationMeshBinding[] = [];
  const positions = new Map<string, Map<string, AnimationVector3>>();
  const triangles = new Map<string, [string, string, string][]>();
  const renderMeshes = new Map<
    string,
    {
      geometry: ReturnType<typeof readStaticGltfPrimitive>;
      nodeId: string;
      name: string;
      sourceVertexIds: string[];
      material: ReturnType<typeof inspectStaticGltfMaterial>;
      unconvertedPbrTexture: boolean;
    }
  >();
  let triangleCount = 0;
  const conversions = [...hierarchy.conversions, ...clips.conversions];
  for (const image of images)
    if (image.alignmentPaddingBytes)
      conversions.push(
        `/images/${image.adapterImageIndex}:NORMALIZED_EMBEDDED_PNG_ALIGNMENT_PADDING`,
      );
  const bindingDiagnostics: {
    skinId: string;
    defaultPoseMismatchBoneIds: string[];
  }[] = [];
  const nodes = document.nodes as Record<string, unknown>[];
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex++) {
    const node = nodes[nodeIndex];
    if (node.skin === undefined && node.mesh === undefined) continue;
    if (
      node.skin !== undefined &&
      (typeof node.skin !== 'number' ||
        !Number.isSafeInteger(node.skin) ||
        !hierarchy.skeletons[node.skin])
    )
      fail(`/nodes/${nodeIndex}/skin`, 'Unknown skin.');
    if (
      !Array.isArray(document.meshes) ||
      typeof node.mesh !== 'number' ||
      !Number.isSafeInteger(node.mesh) ||
      node.mesh < 0 ||
      node.mesh >= document.meshes.length
    )
      fail(`/nodes/${nodeIndex}/mesh`, 'Skinned node requires a mesh.');
    const mesh = object(
      (document.meshes as unknown[])[node.mesh as number],
      '/meshes',
    );
    if (
      mesh.extensions !== undefined ||
      ((mesh.weights !== undefined || node.weights !== undefined) &&
        !input.parts.some((p) => p.nodeIndex === nodeIndex && p.morphTargets))
    )
      fail('/meshes', 'Morph/extended mesh requires a supported conversion.');
    if (
      !Array.isArray(mesh.primitives) ||
      !mesh.primitives.length ||
      mesh.primitives.length > 256
    )
      fail('/meshes/primitives', 'Missing or oversized primitives.');
    const skeleton =
      node.skin === undefined
        ? undefined
        : hierarchy.skeletons[node.skin as number];
    const jointIds =
      node.skin === undefined
        ? undefined
        : hierarchy.jointIds.get(node.skin as number)!;
    const binding =
      node.skin === undefined
        ? undefined
        : readAnimationGltfBindings({
            document,
            buffers,
            skinIndex: node.skin as number,
            jointIds: jointIds!,
            skeleton: skeleton!,
          });
    for (
      let primitiveIndex = 0;
      primitiveIndex < (mesh.primitives as unknown[]).length;
      primitiveIndex++
    ) {
      const key = `${nodeIndex}/${primitiveIndex}`;
      const part = mapping.get(key);
      if (!part)
        return fail(
          '/partMapping',
          'Every skinned primitive needs an explicit editable vertex mapping.',
        );
      mapping.delete(key);
      if ((node.skin === undefined) !== (part.meshBindingId !== undefined))
        fail(
          '/partMapping',
          'Node meshes and skins require distinct semantic binding identities.',
        );
      const primitive = object(
        (mesh.primitives as unknown[])[primitiveIndex],
        '/meshes/primitives',
      );
      if (
        (primitive.targets !== undefined &&
          !morphs.has(animationGlbBindingId(part))) ||
        primitive.extensions !== undefined ||
        (primitive.mode !== undefined && primitive.mode !== 4)
      )
        fail(
          '/meshes/primitives',
          'Only unextended triangle primitives with explicit morph conversion are supported.',
        );
      const attributes = object(
        primitive.attributes,
        '/meshes/primitives/attributes',
      );
      const geometryAttributes = Object.fromEntries(
        Object.entries(attributes).filter(
          ([name]) =>
            !['JOINTS_0', 'JOINTS_1', 'WEIGHTS_0', 'WEIGHTS_1'].includes(name),
        ),
      );
      const basePrimitive = { ...primitive };
      if (morphs.has(animationGlbBindingId(part))) delete basePrimitive.targets;
      const renderGeometry = readStaticGltfPrimitive(
        document,
        buffers,
        { ...basePrimitive, attributes: geometryAttributes },
        {
          missingNormals: input.missingNormals ?? 'reject',
          preserveTangents: true,
        },
      );
      const material = inspectStaticGltfMaterial(document, primitive.material, {
        normalMaps: true,
        // Existing snapshots retain legacy semantics; new imports opt into standard PBR.
        standardPbr: input.materialMode === 'standard-pbr',
      });
      if (
        (material.baseColorTexture ||
          material.normalTexture ||
          material.metallicRoughnessTexture ||
          material.occlusionTexture ||
          material.emissiveTexture) &&
        !renderGeometry.uvs
      )
        fail(
          '/meshes/primitives/attributes/TEXCOORD_0',
          'Textured material requires UV0.',
        );
      const geometry = readStaticGltfAccessor(
        document,
        buffers,
        attributes.POSITION,
        'position',
      );
      if (geometry.count !== part.vertexIds.length)
        fail(
          '/partMapping',
          'Source positions and vertex identities differ in count.',
        );
      const indices =
        primitive.indices === undefined
          ? Array.from({ length: geometry.count }, (_, index) => index)
          : readStaticGltfAccessor(
              document,
              buffers,
              primitive.indices,
              'indices',
            ).values;
      if (
        !indices.length ||
        indices.length % 3 ||
        indices.some((index) => index >= geometry.count)
      )
        fail(
          '/meshes/primitives/indices',
          'Triangle indices must be complete and address existing source vertices.',
        );
      triangleCount += indices.length / 3;
      if (triangleCount > 100000)
        fail(
          '/meshes/primitives',
          'Combined skinned triangle budget exceeded.',
        );
      const semanticTriangles: [string, string, string][] = [];
      for (let index = 0; index < indices.length; index += 3) {
        semanticTriangles.push([
          part.vertexIds[indices[index]],
          part.vertexIds[indices[index + 1]],
          part.vertexIds[indices[index + 2]],
        ]);
      }
      triangles.set(animationGlbBindingId(part), semanticTriangles);
      renderMeshes.set(animationGlbBindingId(part), {
        nodeId: input.nodeIds.get(nodeIndex)!,
        name: typeof node.name === 'string' ? node.name : input.nodeIds.get(nodeIndex)!,
        geometry: renderGeometry,
        sourceVertexIds:
          attributes.NORMAL === undefined
            ? indices.map((index) => part.vertexIds[index])
            : [...part.vertexIds],
        material,
        unconvertedPbrTexture:
          primitive.material !== undefined &&
          typeof (
            (document.materials as Record<string, unknown>[])[
              primitive.material as number
            ]?.pbrMetallicRoughness as Record<string, unknown> | undefined
          )?.metallicRoughnessTexture !== 'undefined' &&
          !material.metallicRoughnessTexture,
      });
      for (const conversion of renderGeometry.conversions)
        conversions.push(`${animationGlbBindingId(part)}:${conversion}`);
      if (node.skin === undefined) {
        if (
          Object.keys(attributes).some(
            (name) => name.startsWith('JOINTS_') || name.startsWith('WEIGHTS_'),
          )
        )
          fail(
            '/meshes/primitives/attributes',
            'Joint attributes require a skin.',
          );
        meshes.push({
          id: animationGlbBindingId(part),
          nodeId: input.nodeIds.get(nodeIndex)!,
          meshResourceId: part.meshResourceId,
          meshPartId: part.meshPartId,
          bindMatrix: animationIdentity(),
          vertexIds: [...part.vertexIds],
        });
        positions.set(
          animationGlbBindingId(part),
          new Map(
            part.vertexIds.map((id, i) => [
              id,
              geometry.values.slice(i * 3, i * 3 + 3) as AnimationVector3,
            ]),
          ),
        );
        continue;
      }
      const weights = readAnimationGltfWeights({
        document,
        buffers,
        attributes,
        jointIds: jointIds!,
        vertexIds: part.vertexIds,
      });
      skins.push({
        id: animationGlbBindingId(part),
        skeletonId: skeleton!.id,
        bindingMode: 'mesh-to-joint',
        meshResourceId: part.meshResourceId,
        meshPartId: part.meshPartId,
        bindMatrix: animationIdentity(),
        bindings: structuredClone(binding!.bindings),
        vertices: weights.vertices,
      });
      positions.set(
        animationGlbBindingId(part),
        new Map(
          part.vertexIds.map((id, i) => [
            id,
            geometry.values.slice(i * 3, i * 3 + 3) as AnimationVector3,
          ]),
        ),
      );
      bindingDiagnostics.push({
        skinId: animationGlbBindingId(part),
        defaultPoseMismatchBoneIds: binding!.defaultPoseMismatchBoneIds,
      });
      for (const id of weights.normalizedVertexIds)
        conversions.push(
          `${animationGlbBindingId(part)}/${id}:NORMALIZED_WEIGHTS`,
        );
      for (const id of weights.mergedVertexIds)
        conversions.push(`${animationGlbBindingId(part)}/${id}:MERGED_WEIGHTS`);
    }
  }
  if (mapping.size)
    fail(
      '/partMapping',
      'Mapping references a primitive that is not skinned or does not exist.',
    );
  const source = parseAnimationSource(
    JSON.stringify({
      schemaVersion: meshes.length ? '1.3.0' : morphs.size ? '1.2.0' : '1.1.0',
      animationId: input.animationId,
      ticksPerSecond: input.ticksPerSecond,
      nodes: hierarchy.nodes,
      skeletons: hierarchy.skeletons,
      skins,
      ...(meshes.length ? { meshes } : {}),
      clips: clips.clips,
    }),
  );
  const sourceHash = createHash('sha256').update(input.bytes).digest('hex');
  return {
    source,
    morphs,
    sourceHash,
    snapshotHash: createHash('sha256')
      .update(JSON.stringify({ sourceHash, dependencies: dependencySnapshot }))
      .digest('hex'),
    dependencySnapshot,
    images,
    positions,
    triangles,
    renderMeshes,
    conversions,
    bindingDiagnostics,
    ignoredChunkTypes,
  };
}
