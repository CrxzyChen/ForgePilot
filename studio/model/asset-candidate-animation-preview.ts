import { createHash } from 'node:crypto';
import type { AssetCandidatePreviewAnimation } from '../contracts/asset-candidate-preview.ts';
import { ProjectError } from '../contracts/project.ts';
import { planAnimationGlb } from '../animation/animation-glb-plan.ts';
import { animationNodePreviewGpu, animationPreviewGpu } from '../animation/animation-preview-gpu.ts';
import { skinAnimationPositions } from '../animation/animation-skinning.ts';
import { prepareAnimationPlaybackSource } from '../animation/animation-playback-source.ts';
import { animationNodeMeshPoseTransform } from '../animation/animation-node-mesh-sampling.ts';
import { transformAnimationPoint } from '../engine-math/animation-math.ts';
import { buildImportedGeometry } from './model-import-geometry.ts';
import type { ImportedDocument } from './model-import-overrides.ts';
import { prepareModelTangents } from './model-tangent-frame.ts';
import { inspectModelSurface } from './model-surface-inspection.ts';

const meshResourceId = 'model:asset-candidate-preview';
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function fail(message: string): never {
  throw new ProjectError('ASSET_CANDIDATE_MODEL_UNSUPPORTED', message);
}

/** Worker-only adapter over the engine's validated GLB import, materials and skin packets.
 * No authoring recipe is persisted: original mip samplers and semantic vertex mappings survive.
 */
export function prepareAssetCandidateAnimation(input: {
  bytes: Uint8Array;
  document: Record<string, unknown>;
  inspectorExecutable: string;
  inspectImage?: Parameters<typeof planAnimationGlb>[0]['inspectImage'];
}) {
  const planned = planAnimationGlb({
    bytes: input.bytes,
    importId: 'import:asset-candidate-preview',
    animationId: 'animation:asset-candidate-preview',
    meshResourceId,
    ticksPerSecond: 60,
    missingNormals: 'reject',
    materialMode: 'standard-pbr',
    inspectorExecutable: input.inspectorExecutable,
    inspectImage: input.inspectImage,
  });
  const imported = planned.result;
  if (!imported) return fail('候选的动画身份不能唯一确定。');
  if (imported.morphs.size)
    return fail('此候选包含形态变形；当前候选视口尚不能验证形态轨道，原始模型未修改。');
  const bindings = [
    ...imported.source.skins.map(binding => ({ kind: 'skin' as const, binding })),
    ...(imported.source.meshes ?? []).map(binding => ({ kind: 'node' as const, binding })),
  ];
  const document: ImportedDocument = { nodes: [], meshes: [], materials: [] };
  const vertices = new Map<string, string[]>();
  for (const { binding } of bindings) {
    const rendered = imported.renderMeshes.get(binding.id);
    if (!rendered) return fail('候选缺少已验证的动画网格。');
    const material = rendered.material;
    if (material.limitations.length)
      return fail(`候选含有不能保持的原始材质特征：${material.limitations.join('、')}。`);
    const materialId = `material:${createHash('sha256').update(binding.meshPartId).digest('hex')}`;
    const texture = (value: NonNullable<typeof material.baseColorTexture>) => {
      const image = imported.images.find(image => image.adapterImageIndex === value.adapterImageIndex);
      if (!image) return fail('候选缺少已核验的内嵌贴图。');
      return { imageHash: image.sha256, texCoord: value.texCoord, sampler: value.sampler };
    };
    document.materials.push({
      id: materialId, name: material.name, baseColor: material.baseColor,
      doubleSided: material.doubleSided, alphaMode: material.alphaMode,
      ...(material.alphaMode === 'MASK' ? { alphaCutoff: material.alphaCutoff } : {}),
      ...(material.toon ? { toon: material.toon } : {}),
      ...(material.pbr ? { pbr: material.pbr } : {}),
      ...(material.outline ? { outline: material.outline } : {}),
      ...(material.emissiveFactor ? { emissiveFactor: material.emissiveFactor } : {}),
      metallicFactor: material.metallicFactor, roughnessFactor: material.roughnessFactor,
      baseColorTexture: material.baseColorTexture ? texture(material.baseColorTexture) : null,
      ...(material.emissiveTexture ? { emissiveTexture: texture(material.emissiveTexture) } : {}),
      ...(material.normalTexture ? { normalTexture: { ...texture(material.normalTexture), scale: material.normalTexture.scale } } : {}),
      ...(material.metallicRoughnessTexture ? { metallicRoughnessTexture: texture(material.metallicRoughnessTexture) } : {}),
      ...(material.occlusionTexture ? { occlusionTexture: { ...texture(material.occlusionTexture), strength: material.occlusionTexture.strength } } : {}),
    });
    let geometry = rendered.geometry;
    let sourceVertexIds = rendered.sourceVertexIds;
    if (material.normalTexture && !geometry.tangents) {
      // Existing tangent preparation expands corners; keep their original semantic vertices.
      const tangents = prepareModelTangents({ ...geometry, normals: geometry.normals!, uvs: geometry.uvs! });
      const expand = (values: number[], width: number) => geometry.indices.flatMap(index => values.slice(index * width, (index + 1) * width));
      sourceVertexIds = geometry.indices.map(index => sourceVertexIds[index]);
      geometry = { ...geometry, positions: expand(geometry.positions, 3), normals: expand(geometry.normals!, 3),
        uvs: expand(geometry.uvs!, 2), tangents: Array.from(tangents.tangents), indices: geometry.indices.map((_, index) => index) };
    }
    vertices.set(binding.meshPartId, sourceVertexIds);
    // Positions remain in mesh space. The shared animation sampler owns the skin/node transform.
    document.nodes.push({ id: binding.meshPartId, name: binding.meshPartId, parentId: null, localMatrix: [...identity], worldMatrix: [...identity] });
    document.meshes.push({ partId: binding.meshPartId, parentId: null, nodeId: binding.meshPartId, materialId, geometry });
  }
  const draw = buildImportedGeometry(meshResourceId, document);
  const bounds: AssetCandidatePreviewAnimation['bounds'] = {
    min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
  };
  const include = (point: readonly number[]) => {
    for (let axis = 0; axis < 3; axis++) {
      if (!Number.isFinite(point[axis]) || Math.abs(point[axis]) > 1_000_000)
        return fail('候选的绑定姿态超出模型空间预算。');
      bounds.min[axis] = Math.min(bounds.min[axis], point[axis]);
      bounds.max[axis] = Math.max(bounds.max[axis], point[axis]);
    }
  };
  let gpuBytes = 0;
  const parts: AssetCandidatePreviewAnimation['parts'] = draw.geometry.meshes.map(mesh => {
    const entry = bindings.find(({ binding }) => binding.meshPartId === mesh.sourcePartId);
    if (!entry) return fail('候选网格缺少对应的动画绑定。');
    mesh.sourceVertexIds = vertices.get(mesh.sourcePartId);
    // Bind-pose framing is derived once. Playback still deforms on the GPU, and
    // mesh-local source geometry remains unchanged for skin/node transforms.
    if (entry.kind === 'skin') {
      for (const point of skinAnimationPositions(imported.source, entry.binding.id, imported.positions.get(entry.binding.id)!).values()) include(point);
    } else {
      const transform = animationNodeMeshPoseTransform(imported.source, entry.binding.id, meshResourceId, mesh.sourcePartId, []);
      for (let index = 0; index < mesh.positions.length; index += 3)
        include(transformAnimationPoint(transform, mesh.positions.slice(index, index + 3) as [number, number, number]));
    }
    const { packet } = entry.kind === 'skin'
      ? animationPreviewGpu(imported.source, entry.binding.id, meshResourceId, mesh)
      : animationNodePreviewGpu(imported.source, entry.binding.id, meshResourceId, mesh);
    gpuBytes += packet.vertexBytes.byteLength + mesh.indices.length * 64;
    if (gpuBytes > 128 * 1024 * 1024)
      throw new ProjectError('ASSET_CANDIDATE_MODEL_SIZE_INVALID', '候选动画准备超出已有 128 MiB GPU 预算。');
    // Semantic correspondence has been validated and compiled into this packet.
    // Preview rendering consumes draw UVs and resident packets, not authoring vertex IDs.
    delete mesh.sourceVertexIds;
    return { partId: mesh.partId, sourcePartId: mesh.sourcePartId, kind: entry.kind,
      bindingId: entry.binding.id, boneIds: packet.boneIds,
      vertexBytes: new Uint8Array(packet.vertexBytes), vertexCount: mesh.indices.length };
  });
  if (!parts.length || bounds.min.some(value => !Number.isFinite(value))) return fail('候选没有可观察的动画网格。');
  const rawClips = (input.document.animations ?? []) as { name?: unknown }[];
  const animation: AssetCandidatePreviewAnimation = {
    source: prepareAnimationPlaybackSource(imported.source, imported.sourceHash), meshResourceId, bounds,
    clips: imported.source.clips.map((clip, index) => ({ id: clip.id,
      name: typeof rawClips[index]?.name === 'string' && rawClips[index].name.trim()
        ? rawClips[index].name.slice(0, 256) : `动作 ${index + 1}` })),
    parts,
  };
  return { draw, animation, imageSources: imported.images, surface: inspectModelSurface(imported.renderMeshes.values()) };
}
