import type { ResourceLoadState } from './model-resource-loader.ts';
import { createModelTexture } from './model-texture-upload.ts';
import { modelTextureResidency } from './model-texture-residency.ts';
import { outlineVertices } from '../../model/outline-vertices.ts';
import { tangentBuffer } from '../../model/model-tangent-buffer.ts';
import {
  vertexBounds,
  type RenderBounds,
} from '../../engine-math/conservative-frustum.ts';

type Part = {
  bounds: RenderBounds;
  partId: string;
  deformedBuffer?: WebGLBuffer;
  deformedByteOffset?: number;
  influenceBuffer?: WebGLBuffer;
  influenceBoneIds?: readonly string[];
  alphaBlend: boolean;
  sortCenter: number[];
  buffer: WebGLBuffer;
  count: number;
  color: number[];
  texture?: WebGLTexture;
  emissiveTexture?: WebGLTexture;
  normalTexture?: WebGLTexture;
  normalBuffer?: WebGLBuffer;
  normalScale: number;
  pbr: [number, number];
  pbrTexture?: WebGLTexture;
  occlusionTexture?: WebGLTexture;
  occlusionStrength?: number;
  doubleSided: boolean;
  alphaCutoff: number;
  toon: [number, number, number];
  toonShadow: [number, number, number];
  toonDirection: [number, number, number];
  emissive: [number, number, number];
  outline: [number, number, number, number];
};
type Binding = { parts: Part[]; textures: WebGLTexture[]; source?: ResourceLoadState['data']; decoded?: ResourceLoadState['textures'] };
const caches = new WeakMap<WebGL2RenderingContext, Map<string, Binding>>();
function release(gl: WebGL2RenderingContext, binding: Binding) {
  for (const part of binding.parts) {
    gl.deleteBuffer(part.buffer);
    if (part.normalBuffer) gl.deleteBuffer(part.normalBuffer);
  }
  for (const texture of binding.textures) gl.deleteTexture(texture);
}
export function retainWebGlModelResources(
  gl: WebGL2RenderingContext,
  keys: ReadonlySet<string>,
) {
  const cache = caches.get(gl);
  if (cache)
    for (const [key, binding] of cache)
      if (!keys.has(key)) {
        release(gl, binding);
        cache.delete(key);
      }
}
export function webGlModelResource(
  gl: WebGL2RenderingContext,
  state: ResourceLoadState,
): Binding {
  const cache = caches.get(gl) ?? new Map<string, Binding>();
  caches.set(gl, cache);
  const previous = cache.get(state.key);
  if (previous && previous.source === state.data && previous.decoded === state.textures) return previous;
  if (previous) {
    release(gl, previous);
    cache.delete(state.key);
  }
  if (state.status !== 'ready' || !state.data || !state.textures)
    throw new Error('模型资源尚未准备完成。');
  const binding: Binding = { parts: [], textures: [], source: state.data, decoded: state.textures };
  try {
    const draw = state.data.preview.draw;
    const textures = new Map<string, WebGLTexture>();
    let textureBytes = 0;
    for (const item of modelTextureResidency(draw)) {
      const image = state.textures.bindings.get(item.resourceId);
      if (!image) throw new Error('模型资源缺少已解码贴图。');
      textureBytes += image.width * image.height * 8;
      if (
        textureBytes > 384 * 1024 * 1024 ||
        Math.max(image.width, image.height) >
          gl.getParameter(gl.MAX_TEXTURE_SIZE)
      )
        throw new Error('模型GPU贴图超过设备或内存预算。');
      const texture = createModelTexture(
        gl,
        image,
        {
          ...item.sampler,
          minFilter: item.sampler.minFilter ?? gl.LINEAR_MIPMAP_LINEAR,
        },
        item.colorSpace,
      );
      binding.textures.push(texture);
      textures.set(item.key, texture);
    }
    for (const mesh of draw.geometry.meshes) {
      const material = draw.geometry.materials.find(
        (material) => material.id === mesh.materialId,
      );
      if (!material) throw new Error('模型部件缺少材质。');
      const alphaBlend = String(material.alphaMode) === 'BLEND';
      if (alphaBlend && (material.outline?.width ?? 0) > 0)
        throw Error('BLEND with outline is not supported.');
      const vertices = outlineVertices(mesh);
      const buffer = gl.createBuffer();
      if (!buffer) throw new Error('模型GPU网格分配失败。');
      binding.parts.push({
        bounds: vertexBounds(mesh.positions),
        partId: mesh.partId,
        alphaBlend,
        sortCenter: [0, 1, 2].map((axis) => {
          let min = Infinity,
            max = -Infinity;
          for (let i = axis; i < mesh.positions.length; i += 3) {
            min = Math.min(min, mesh.positions[i]);
            max = Math.max(max, mesh.positions[i]);
          }
          return (min + max) / 2;
        }),
        buffer,
        normalScale: 0,
        pbr: material.pbr
          ? [material.pbr.metallic, material.pbr.roughness]
          : [-1, 1],
        count: mesh.indices.length,
        color: material.baseColor,
        alphaCutoff:
          material.alphaMode === 'MASK' ? (material.alphaCutoff ?? 0.5) : -1,
        toon: material.toon
          ? [
              material.toon.threshold,
              material.toon.softness,
              material.toon.bands ?? 2,
            ]
          : [-1, 0, 2],
        toonShadow: material.toon?.shadowColor ?? [1, 1, 1],
        toonDirection: material.toon?.lightDirection ?? [0, 0, 0],
        outline: material.outline
          ? [material.outline.width, ...material.outline.color]
          : [0, 0, 0, 0],
        emissive: material.emissiveFactor ?? [0, 0, 0],
        emissiveTexture: material.emissiveTexture
          ? textures.get(material.emissiveTexture.resourceId)
          : undefined,
        texture: material.baseColorTexture
          ? textures.get(material.baseColorTexture.resourceId)
          : undefined,
        doubleSided:
          draw.materialSettings.find((item) => item.id === mesh.materialId)
            ?.doubleSided ?? false,
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      if (material.metallicRoughnessTexture) {
        const map = material.metallicRoughnessTexture,
          key = JSON.stringify(['linear', map.resourceId]);
        if (!material.pbr || !mesh.uvs)
          throw new Error('金属／粗糙度贴图需要 PBR 和 UV0。');
        binding.parts[binding.parts.length - 1].pbrTexture = textures.get(key);
      }
      if (material.occlusionTexture) {
        const map = material.occlusionTexture,
          strength = map.strength ?? 1,
          key = JSON.stringify(['linear', map.resourceId]);
        if (
          !Number.isFinite(strength) ||
          strength < 0 ||
          strength > 1 ||
          mesh.uvs.length !== (mesh.positions.length / 3) * 2
        )
          throw Error('AO 需要有效 UV0 与 0–1 强度。');
        const part = binding.parts[binding.parts.length - 1];
        part.occlusionTexture = textures.get(key);
        part.occlusionStrength = strength;
      }
      if (material.normalTexture) {
        const normal = material.normalTexture,
          scale = normal.scale ?? 1;
        if (!Number.isFinite(scale) || scale < 0 || scale > 4)
          throw new Error('法线强度必须在 0–4 范围内。');
        const key = JSON.stringify(['linear', normal.resourceId]);
        const part = binding.parts[binding.parts.length - 1];
        part.normalTexture = textures.get(key);
        part.normalScale = scale;
        const normalBuffer = gl.createBuffer();
        if (!normalBuffer) throw new Error('模型切线分配失败。');
        part.normalBuffer = normalBuffer;
        gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, tangentBuffer(mesh), gl.STATIC_DRAW);
      }
      if (gl.getError() !== gl.NO_ERROR) throw new Error('模型GPU上传失败。');
    }
    cache.set(state.key, binding);
    return binding;
  } catch (error) {
    release(gl, binding);
    throw error;
  }
}
