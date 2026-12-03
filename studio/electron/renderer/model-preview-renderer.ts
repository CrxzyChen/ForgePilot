import type {
  ModelGeometryResult,
  Vector3,
} from '../../contracts/model-geometry.ts';

import { outlineVertices } from '../../model/outline-vertices.ts';
import { createModelTexture } from './model-texture-upload.ts';
import { modelPreviewTextureBinding } from './model-preview-texture-binding.ts';
import type { ModelTextureReference } from '../../contracts/material-source.ts';

import { TOON_GLSL } from '../../model/material-toon.ts';
import { PBR_GLSL } from '../../model/material-pbr.ts';
import { SHADOW_GLSL } from '../../model/material-shadow.ts';
import { directionalShadowFrame } from '../../engine-math/model-shadow-frame.ts';
import { ModelShadowPass } from './model-shadow-pass.ts';
import {
  DEFAULT_MODEL_LIGHTING,
  MODEL_AMBIENT_INTENSITY,
  modelObservationLighting,
  type ModelObservationLighting,
} from '../../model/model-observation-lighting.ts';
import {
  modelCameraBasis,
  modelCameraDepthRange,
  MODEL_PROJECTION,
  type ModelCamera,
} from './model-picking.ts';
export {
  modelCameraBasis,
  panModelCamera,
  type ModelCamera,
} from './model-picking.ts';
import { tangentBuffer } from '../../model/model-tangent-buffer.ts';
import tokens from './studio-ui.tokens.json';
import { LinearCompositeTarget } from './linear-composite-target.ts';
import type { AssetCandidatePreviewAnimation } from '../../contracts/asset-candidate-preview.ts';
import { ModelPreviewAnimation } from './model-preview-animation.ts';
import { animationPreviewAttributes } from './model-preview-attributes.ts';

const selectionColor = [1, 3, 5].map(
  (offset) =>
    parseInt(tokens.colors['--accent'].slice(offset, offset + 2), 16) / 255,
);
type PreviewMesh = {
  alphaBlend: boolean;
  sortCenter: number[];
  buffer: WebGLBuffer;
  count: number;
  color: number[];
  sourcePartId: string;
  partId: string;
  texture: WebGLTexture;
  emissiveTexture: WebGLTexture;
  normalTexture: WebGLTexture;
  pbrTexture: WebGLTexture;
  occlusionTexture: WebGLTexture;
  occlusionStrength: number;
  normalBuffer: WebGLBuffer | null;
  normalScale: number;
  pbr: [number, number];
  doubleSided: boolean;
  alphaCutoff: number;
  toon: [number, number, number];
  toonShadow: [number, number, number];
  toonDirection: [number, number, number];
  emissive: [number, number, number];
  outline: [number, number, number, number];
};
export type ModelPreviewMaterialOptions = {
  /** Candidate review only: constant neutral radiance, not an HDR environment map. */
  neutralEnvironment?: boolean;
  /** Internal worker-admitted corner frames for a candidate's exact source version. */
  animationParts?: AssetCandidatePreviewAnimation['parts'];
  /** Private integration until all consumers and authoring contracts are ready. */
  blendMaterials?: ReadonlySet<string>;
  /** Internal until persisted configuration and native parity are implemented. Bias is world meters. */
  shadow?: {
    center: [number, number, number];
    radius: number;
    resolution: number;
    bias: number;
  };
  /** Experimental factor path; not yet a public authoring contract. */
  pbrFactors?: ReadonlyMap<string, { metallic: number; roughness: number }>;
  /** Internal integration path until public texture authoring is enabled. */
  pbrMaps?: ReadonlyMap<string, { resourceId: string }>;
  /** Internal integration path. Source/schema normal-map authoring is not enabled yet. */
  normalMaps?: ReadonlyMap<string, { resourceId: string; scale?: number }>;
  samplers?: ReadonlyMap<
    string,
    {
      wrapS: number;
      wrapT: number;
      minFilter: number | null;
      magFilter: number | null;
    }
  >;
  doubleSided?: ReadonlyMap<string, boolean>;
};

export function fitModelCamera(geometry: ModelGeometryResult): ModelCamera {
  const bounds = geometry.bounds;
  return {
    yaw: Math.PI / 4,
    pitch: Math.PI / 6,
    target: bounds
      ? (bounds.min.map((v, i) => (v + bounds.max[i]) / 2) as Vector3)
      : [0, 0, 0],
    distance: bounds
      ? Math.max(
          0.01,
          Math.hypot(...bounds.min.map((v, i) => bounds.max[i] - v)) * 1.8,
        )
      : 5,
  };
}

/** Disposable native WebGL adapter. No fallback mesh; only the supplied geometry. */
export class ModelPreviewRenderer {
  #gl: WebGL2RenderingContext;
  #program: WebGLProgram;
  #meshes: PreviewMesh[] = [];
  #textures: WebGLTexture[] = [];
  #uniforms = new Map<string, WebGLUniformLocation | null>();
  #weightBuffers = new Map<string, WebGLBuffer>();
  #animation: ModelPreviewAnimation | null = null;
  #neutralEnvironment = false;
  #disposed = false;
  #shadow: {
    pass: ModelShadowPass;
    settings: NonNullable<ModelPreviewMaterialOptions['shadow']>;
  } | null = null;
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) throw new Error('WebGL2 不可用；模型源仍可编辑。');
    this.#gl = gl;
    const program = gl.createProgram();
    if (!program) throw new Error('无法分配模型绘制程序。');
    this.#program = program;
    const shaders: WebGLShader[] = [];
    try {
      for (const [type, source] of [
        [
          gl.VERTEX_SHADER,
          `#version 300 es
          precision highp float;
          layout(location=0) in vec3 position;
          layout(location=1) in vec3 normal;
          layout(location=2) in vec2 uv0;
          layout(location=3) in vec3 outlineNormal;
          layout(location=4) in vec4 tangent;
          layout(location=5) in float vertexWeight;
          out float weightValue;
          uniform vec3 eye; uniform vec3 right; uniform vec3 up; uniform vec3 back;
          uniform vec4 projection;
          uniform mat4 modelDelta;
          uniform float outlineWidth;
          out vec3 n;
          out vec3 worldPosition;
          out vec4 t;
          out vec2 uv;
          void main() {
            vec3 p = (modelDelta * vec4(position + outlineNormal * outlineWidth, 1.0)).xyz - eye;
            worldPosition = p + eye;
            float z = dot(p, back);
            gl_Position = vec4(dot(p, right) * projection.x, dot(p, up) * projection.y,
              -projection.z * z - projection.w, -z);
            n = transpose(inverse(mat3(modelDelta))) * normal;
            t = vec4(mat3(modelDelta) * tangent.xyz, tangent.w * sign(determinant(mat3(modelDelta))));
            uv = uv0;
            weightValue = vertexWeight;
          }`,
        ],
        [
          gl.FRAGMENT_SHADER,
          `#version 300 es
          precision highp float;
          in vec3 n; in vec2 uv; uniform sampler2D baseTexture; uniform vec4 color; uniform float alphaCutoff; out vec4 outputColor;
          uniform vec3 toon; uniform vec3 toonShadow;
          uniform vec3 toonDirection;
          uniform vec3 emissive;
          uniform sampler2D emissiveTexture;
          in vec4 t; uniform sampler2D normalTexture; uniform float normalScale;
          ${TOON_GLSL}
          ${PBR_GLSL}
          ${SHADOW_GLSL}
          in vec3 worldPosition; uniform vec3 eye; uniform vec2 pbrFactors;
          uniform sampler2D pbrTexture;
          uniform sampler2D occlusionTexture; uniform float occlusionStrength;
          uniform vec3 lightDirection; uniform vec3 lightColor; uniform vec2 lightPower;
          uniform bool neutralEnvironment;
          uniform bool outlinePass; uniform vec3 outlineColor;
          uniform bool linearTarget; uniform bool alphaBlend;
          uniform bool weightView; in float weightValue;
          vec3 toSrgb(vec3 linear) {
            if(linearTarget)return linear;
            return mix(12.92 * linear, 1.055 * pow(max(linear, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), linear));
          }
          // Reuse native environment.wgsl's analytic DFG approximation. A constant
          // radiance field needs no cubemap, convolution, allocation or per-frame preparation.
          // This is a neutral review light, not reconstruction of the asset reference's studio.
          vec3 constantEnvironmentPbr(vec3 base, float metal, float rough, vec3 n, vec3 v) {
            float nv=clamp(dot(n,v),0.001,1.0);
            vec3 f0=mix(vec3(0.04),base,metal);
            vec4 r=rough*vec4(-1.0,-0.0275,-0.572,0.022)+vec4(1.0,0.0425,1.04,-0.04);
            float a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;
            // The fit can undershoot zero at its boundary; radiance stays nonnegative.
            vec2 dfg=max(vec2(-1.04,1.04)*a+r.zw,vec2(0.0));
            vec3 f=f0+(max(vec3(1.0-rough),f0)-f0)*pow(1.0-nv,5.0);
            return (vec3(1.0)-f)*(1.0-metal)*base+f0*dfg.x+vec3(dfg.y);
          }
          void main() {
            if (weightView) {
              float w=clamp(weightValue,0.0,1.0);
              vec3 heat=w<0.5?mix(vec3(0.0,0.0,1.0),vec3(0.0,1.0,0.0),w*2.0):mix(vec3(0.0,1.0,0.0),vec3(1.0,0.0,0.0),(w-0.5)*2.0);
              outputColor=vec4(toSrgb(heat),1.0); return;
            }
            vec3 normal = normalize(n);
            if (normalScale > 0.0) {
              vec3 tangent = normalize(t.xyz - normal * dot(normal,t.xyz));
              vec3 bitangent = cross(normal,tangent) * t.w;
              vec3 mapped = texture(normalTexture,uv).xyz * 2.0 - 1.0;
              mapped.xy *= normalScale;
              normal = normalize(mat3(tangent,bitangent,normal) * normalize(mapped));
            }
            normal = gl_FrontFacing ? normal : -normal;
            float diffuse = max(dot(normal, -normalize(lightDirection)), 0.0);
            float visibility=shadowVisibility(worldPosition);
            float ambient=lightPower.x*mix(1.0,texture(occlusionTexture,uv).r,occlusionStrength);
            vec3 illumination = lightColor * (ambient + lightPower.y * diffuse * visibility);
            if (toon.x >= 0.0) {
              float controlledDiffuse = length(toonDirection)>0.0 ? max(dot(normal,normalize(toonDirection)),0.0) : diffuse;
              float band = toonBandValue(controlledDiffuse,toon);
              illumination = mix(toonShadow, vec3(1.0), band) * lightColor * (ambient + lightPower.y * visibility);
            }
            vec4 sampled = texture(baseTexture, uv);
            if (alphaCutoff >= 0.0 && color.a * sampled.a < alphaCutoff) discard;
            if (outlinePass) { outputColor=vec4(toSrgb(outlineColor),1.0); return; }
            if (pbrFactors.x >= 0.0) {
              vec3 base=color.rgb*sampled.rgb;
              vec3 v=(eye-worldPosition)/max(length(eye-worldPosition),0.000001);
              vec4 data=texture(pbrTexture,uv);
              float metal=pbrFactors.x*data.b, rough=pbrFactors.y*data.g;
              vec3 direct=pbrDirect(base,metal,rough,normal,v,-normalize(lightDirection));
              vec3 lit=(base*(1.0-metal)*ambient+direct*lightPower.y*visibility)*lightColor;
              if(neutralEnvironment)
                lit=constantEnvironmentPbr(base,metal,rough,normal,v)*ambient+direct*lightPower.y*visibility*lightColor;
              outputColor=vec4(toSrgb(lit+emissive*texture(emissiveTexture,uv).rgb),alphaBlend?color.a*sampled.a:1.0);
              return;
            }
            outputColor = vec4(toSrgb(color.rgb * sampled.rgb * illumination + emissive * texture(emissiveTexture,uv).rgb), alphaBlend?color.a*sampled.a:1.0);
          }`,
        ],
      ] as const) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error('无法分配模型着色器。');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error(
            gl.getShaderInfoLog(shader) ?? '模型着色器编译失败。',
          );
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(
          gl.getProgramInfoLog(program) ?? '模型着色器链接失败。',
        );
    } catch (error) {
      gl.deleteProgram(program);
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
  }
  setGeometry(
    geometry: ModelGeometryResult,
    sources: ReadonlyMap<string, ImageBitmap | ImageData> = new Map(),
    options: ModelPreviewMaterialOptions = {},
  ) {
    if (this.#disposed) throw new Error('模型视口已释放。');
    this.#animation?.dispose();
    this.#animation = null;
    this.setVertexWeights(null);
    const gl = this.#gl;
    const next: PreviewMesh[] = [];
    const textures = new Map<string, WebGLTexture>();
    let textureBytes = 0;
    let nextShadow: ModelShadowPass | null = null;
    try {
      if (options.shadow) {
        directionalShadowFrame({
          ...options.shadow,
          direction: DEFAULT_MODEL_LIGHTING.direction,
        });
        if (
          !Number.isFinite(options.shadow.bias) ||
          options.shadow.bias < 0 ||
          options.shadow.bias > 0.05
        )
          throw new Error('Shadow bias must be 0–0.05 meters');
        nextShadow = new ModelShadowPass(gl, options.shadow.resolution);
      }
      const upload = (
        reference: ModelTextureReference,
        source: ImageBitmap | ImageData,
        data = false,
      ) => {
        const binding = modelPreviewTextureBinding(reference, options.samplers, data);
        if (
          source.width < 1 ||
          source.height < 1 ||
          source.width > 4096 ||
          source.height > 4096
        )
          throw new Error('贴图尺寸超出预算。');
        textureBytes += source.width * source.height * 4;
        if (textureBytes > 256 * 1024 * 1024)
          throw new Error('模型视口的基础层贴图分配超过 256 MiB。');
        const texture = createModelTexture(
          gl,
          source,
          binding.sampler,
          data ? 'linear' : 'srgb',
        );
        textures.set(binding.key, texture);
        return texture;
      };
      upload(
        { resourceId: '' },
        new ImageData(new Uint8ClampedArray([255, 255, 255, 255]), 1, 1),
      );
      for (const reference of geometry.materials.flatMap((material) =>
        [material.baseColorTexture, material.emissiveTexture, material.water?.skyTexture, material.graph?.layerTexture],
      )) {
        if (!reference || textures.has(modelPreviewTextureBinding(reference, options.samplers).key)) continue;
        const source = sources.get(reference.resourceId);
        if (!source) throw new Error(`模型贴图尚未载入：${reference.resourceId}`);
        upload(reference, source);
      }
      for (const mesh of geometry.meshes) {
        const buffer = gl.createBuffer();
        if (!buffer) throw new Error('无法分配模型网格。');
        const material = geometry.materials.find(
          (m) => m.id === mesh.materialId,
        );
        if (!material) {
          gl.deleteBuffer(buffer);
          throw new Error('模型材质缺失。');
        }
        if (
          (options.blendMaterials?.has(material.id) ??
            String(material.alphaMode) === 'BLEND') &&
          (material.outline?.width ?? 0) > 0
        ) {
          gl.deleteBuffer(buffer);
          throw Error('BLEND with outline is not supported.');
        }
        const normalMap =
          options.normalMaps?.get(material.id) ?? material.normalTexture;
        const animationPart = options.animationParts?.find(
          (part) => part.partId === mesh.partId,
        );
        if (options.animationParts && !animationPart) {
          gl.deleteBuffer(buffer);
          throw Error('ANIMATION_PREVIEW_GEOMETRY_MISMATCH');
        }
        let attributes:
          | ReturnType<typeof animationPreviewAttributes>
          | undefined;
        try {
          if (animationPart)
            attributes = animationPreviewAttributes(
              mesh,
              animationPart,
              Boolean(normalMap),
            );
        } catch (error) {
          gl.deleteBuffer(buffer);
          throw error;
        }
        const pbr = options.pbrFactors?.get(material.id) ?? material.pbr;
        if (
          pbr &&
          (material.toon ||
            ![pbr.metallic, pbr.roughness].every(
              (v) => Number.isFinite(v) && v >= 0 && v <= 1,
            ))
        ) {
          gl.deleteBuffer(buffer);
          throw new Error('PBR 参数必须在 0–1 范围内且不能与 Toon 同时启用。');
        }
        const scale = normalMap?.scale ?? 1;
        if (normalMap && (!Number.isFinite(scale) || scale < 0 || scale > 4)) {
          gl.deleteBuffer(buffer);
          throw new Error('法线强度必须在 0–4 范围内。');
        }
        next.push({
          alphaBlend:
            options.blendMaterials?.has(material.id) ??
            String(material.alphaMode) === 'BLEND',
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
          count: mesh.indices.length,
          color: material.baseColor,
          pbr: pbr ? [pbr.metallic, pbr.roughness] : [-1, 1],
          pbrTexture: textures.get('')!,
          occlusionTexture: textures.get('')!,
          occlusionStrength: 0,
          sourcePartId: mesh.sourcePartId,
          partId: mesh.partId,
          texture: textures.get(modelPreviewTextureBinding(material.baseColorTexture, options.samplers).key)!,
          emissiveTexture: textures.get(
            modelPreviewTextureBinding(material.emissiveTexture, options.samplers).key,
          )!,
          normalTexture: textures.get('')!,
          normalBuffer: null,
          normalScale: normalMap ? scale : 0,
          doubleSided:
            options.doubleSided?.get(material.id) ??
            material.doubleSided ??
            false,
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
          emissive: material.emissiveFactor ?? [0, 0, 0],
          outline: material.outline
            ? [material.outline.width, ...material.outline.color]
            : [0, 0, 0, 0],
        });
        const pbrMap =
          options.pbrMaps?.get(material.id) ??
          material.metallicRoughnessTexture;
        if (material.occlusionTexture) {
          const map = material.occlusionTexture,
            strength = map.strength ?? 1;
          if (!Number.isFinite(strength) || strength < 0 || strength > 1)
            throw Error('AO 强度必须在 0–1 范围内。');
          if (mesh.uvs.length !== (mesh.positions.length / 3) * 2)
            throw Error('AO 贴图需要有效 UV0。');
          const key = modelPreviewTextureBinding(map, options.samplers, true).key;
          if (!textures.has(key)) {
            const source = sources.get(map.resourceId);
            if (!source) throw Error('AO 贴图尚未载入。');
            upload(map, source, true);
          }
          next[next.length - 1].occlusionTexture = textures.get(key)!;
          next[next.length - 1].occlusionStrength = strength;
        }
        if (pbrMap) {
          if (!pbr) throw new Error('金属／粗糙度贴图需要 PBR 着色。');
          if (!mesh.uvs || mesh.uvs.length !== (mesh.positions.length / 3) * 2)
            throw new Error('金属／粗糙度贴图需要有效 UV0。');
          const key = modelPreviewTextureBinding(pbrMap, options.samplers, true).key;
          if (!textures.has(key)) {
            const source = sources.get(pbrMap.resourceId);
            if (!source) throw new Error('金属／粗糙度贴图尚未载入。');
            upload(pbrMap, source, true);
          }
          next[next.length - 1].pbrTexture = textures.get(key)!;
        }
        if (normalMap) {
          const key = modelPreviewTextureBinding(normalMap, options.samplers, true).key;
          if (!textures.has(key)) {
            const source = sources.get(normalMap.resourceId);
            if (!source) throw new Error('法线贴图尚未载入。');
            upload(normalMap, source, true);
          }
          const active = next[next.length - 1];
          active.normalTexture = textures.get(key)!;
          active.normalBuffer = gl.createBuffer();
          if (!active.normalBuffer) throw new Error('无法分配切线缓冲区。');
          gl.bindBuffer(gl.ARRAY_BUFFER, active.normalBuffer);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            attributes?.tangents ?? tangentBuffer(mesh),
            gl.STATIC_DRAW,
          );
        }
        const vertices = attributes?.vertices ?? outlineVertices(mesh);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        if (gl.getError() !== gl.NO_ERROR)
          throw new Error('模型网格上传失败。');
      }
    } catch (error) {
      next.forEach((mesh) => {
        gl.deleteBuffer(mesh.buffer);
        if (mesh.normalBuffer) gl.deleteBuffer(mesh.normalBuffer);
      });
      textures.forEach((texture) => gl.deleteTexture(texture));
      nextShadow?.dispose();
      throw error;
    }
    this.#meshes.forEach((mesh) => {
      gl.deleteBuffer(mesh.buffer);
      if (mesh.normalBuffer) gl.deleteBuffer(mesh.normalBuffer);
    });
    this.#textures.forEach((texture) => gl.deleteTexture(texture));
    this.#meshes = next;
    this.#neutralEnvironment = options.neutralEnvironment === true;
    this.#textures = [...textures.values()];
    this.#shadow?.pass.dispose();
    this.#shadow =
      nextShadow && options.shadow
        ? { pass: nextShadow, settings: structuredClone(options.shadow) }
        : null;
  }
  /** Static attributes and GPU skin inputs stay resident for the entire review. */
  setAnimation(animation: AssetCandidatePreviewAnimation) {
    if (this.#disposed || this.#shadow)
      throw Error('ANIMATION_PREVIEW_RENDERER_STATE');
    const next = new ModelPreviewAnimation(this.#gl, animation, this.#meshes);
    this.#animation?.dispose();
    this.#animation = next;
  }
  setAnimationTime(clipId: string | null, tick: number) {
    if (!this.#animation) throw Error('ANIMATION_PREVIEW_NOT_READY');
    this.#animation.seek(clipId, tick);
  }
  /** Geometry-only deformation: preserve loaded materials/textures atomically. */
  setDeformedGeometry(geometry: ModelGeometryResult) {
    if (this.#disposed) throw new Error('模型视口已释放。');
    const gl = this.#gl;
    if (geometry.meshes.length !== this.#meshes.length)
      throw new Error('预览不能更改部件结构。');
    const next: PreviewMesh[] = [];
    try {
      for (const mesh of geometry.meshes) {
        const previous = this.#meshes.find(
          (m) =>
            m.partId === mesh.partId && m.sourcePartId === mesh.sourcePartId,
        );
        if (!previous) throw new Error('预览部件身份不匹配。');
        const buffer = gl.createBuffer();
        if (!buffer) throw new Error('无法分配预览网格。');
        next.push({
          ...previous,
          buffer,
          normalBuffer: null,
          count: mesh.indices.length,
        });
        if (previous.normalBuffer) {
          const active = next[next.length - 1];
          active.normalBuffer = gl.createBuffer();
          if (!active.normalBuffer) throw new Error('无法分配切线预览。');
          gl.bindBuffer(gl.ARRAY_BUFFER, active.normalBuffer);
          gl.bufferData(gl.ARRAY_BUFFER, tangentBuffer(mesh), gl.DYNAMIC_DRAW);
        }
        const vertices = outlineVertices(mesh);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
        if (gl.getError() !== gl.NO_ERROR)
          throw new Error('预览网格上传失败。');
      }
    } catch (error) {
      next.forEach((mesh) => {
        gl.deleteBuffer(mesh.buffer);
        if (mesh.normalBuffer) gl.deleteBuffer(mesh.normalBuffer);
      });
      throw error;
    }
    this.#meshes.forEach((mesh) => {
      gl.deleteBuffer(mesh.buffer);
      if (mesh.normalBuffer) gl.deleteBuffer(mesh.normalBuffer);
    });
    this.#meshes = next;
  }
  /** Internal observation data in expanded draw-vertex order, never an authoring protocol. */
  setVertexWeights(weights: ReadonlyMap<string, readonly number[]> | null) {
    if (this.#disposed) throw new Error('模型视口已释放。');
    const gl = this.#gl;
    if (weights)
      for (const [id, values] of weights) {
        const mesh = this.#meshes.find((m) => m.partId === id);
        if (
          !mesh ||
          values.length !== mesh.count ||
          values.some((v) => !Number.isFinite(v) || v < 0 || v > 1)
        )
          throw Error('Invalid observation vertex weights');
      }
    for (const [id, buffer] of this.#weightBuffers)
      if (!weights?.has(id)) {
        gl.deleteBuffer(buffer);
        this.#weightBuffers.delete(id);
      }
    if (weights)
      for (const [id, values] of weights) {
        let buffer = this.#weightBuffers.get(id);
        if (!buffer) {
          buffer = gl.createBuffer() ?? undefined;
          if (!buffer) throw Error('Weight buffer allocation failed');
          this.#weightBuffers.set(id, buffer);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array(values),
          gl.DYNAMIC_DRAW,
        );
      }
  }
  draw(
    camera: ModelCamera,
    width: number,
    height: number,
    selectedPartId: string | readonly string[] | null = null,
    transforms: Record<string, number[]> | null = null,
    lighting?: ModelObservationLighting,
  ) {
    if (this.#disposed) return;
    if (this.#animation)
      transforms = { ...this.#animation.transforms, ...transforms };
    const light = modelObservationLighting(lighting) ?? DEFAULT_MODEL_LIGHTING;
    const gl = this.#gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const pixelWidth = Math.max(1, Math.round(width));
    const pixelHeight = Math.max(1, Math.round(height));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const uniform = (name: string) => {
      if (!this.#uniforms.has(name))
        this.#uniforms.set(name, gl.getUniformLocation(this.#program, name));
      return this.#uniforms.get(name)!;
    };
    const shadow = this.#shadow,
      shadowFrame = shadow
        ? directionalShadowFrame({
            ...shadow.settings,
            direction: light.direction,
          })
        : null;
    if (shadow && shadowFrame)
      shadow.pass.draw(
        shadowFrame.matrix,
        this.#meshes
          .filter((mesh) => !mesh.alphaBlend)
          .map((mesh) => ({
            buffer: mesh.buffer,
            count: mesh.count,
            texture: mesh.texture,
            alpha: mesh.color[3],
            cutoff: mesh.alphaCutoff,
            doubleSided: mesh.doubleSided,
            matrix: transforms?.[mesh.partId] ?? [
              1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
            ],
          })),
      );
    const compositing = this.#meshes.some((mesh) => mesh.alphaBlend);
    if (compositing) {
      this.#composite ??= new LinearCompositeTarget(gl);
      this.#composite.begin(canvas.width, canvas.height);
    }
    const selection = new Set(
      typeof selectedPartId === 'string'
        ? [selectedPartId]
        : (selectedPartId ?? []),
    );
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.frontFace(gl.CCW);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.#program);
    gl.uniform1i(uniform('linearTarget'), compositing ? 1 : 0);
    gl.uniform1i(uniform('shadowEnabled'), shadow ? 1 : 0);
    gl.uniform1i(uniform('shadowDepth'), 4);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, shadow?.pass.texture ?? this.#textures[0]);
    if (shadow && shadowFrame) {
      gl.uniformMatrix4fv(uniform('shadowMatrix'), false, shadowFrame.matrix);
      gl.uniform1f(
        uniform('shadowBias'),
        shadow.settings.bias / shadowFrame.depthSpan,
      );
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(uniform('baseTexture'), 0);
    gl.uniform3fv(uniform('lightDirection'), light.direction);
    gl.uniform3fv(uniform('lightColor'), light.color);
    gl.uniform1i(
      uniform('neutralEnvironment'),
      this.#neutralEnvironment ? 1 : 0,
    );
    gl.uniform2fv(uniform('lightPower'), [
      light.ambientIntensity ?? MODEL_AMBIENT_INTENSITY,
      light.intensity,
    ]);
    const basis = modelCameraBasis(camera);
    for (const name of ['eye', 'right', 'up', 'back'] as const)
      gl.uniform3fv(uniform(name), basis[name]);
    const clip = modelCameraDepthRange(camera);
    gl.uniform4f(
      uniform('projection'),
      (MODEL_PROJECTION * canvas.height) / canvas.width,
      MODEL_PROJECTION,
      clip.scale,
      clip.offset,
    );
    const depth = (mesh: PreviewMesh) => {
      const m = transforms?.[mesh.partId],
        p = mesh.sortCenter;
      const world = m
        ? [0, 1, 2].map(
            (i) => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12],
          )
        : p;
      return world.reduce(
        (sum, v, i) => sum + (v - basis.eye[i]) * basis.back[i],
        0,
      );
    };
    const meshes = compositing
      ? [...this.#meshes].sort(
          (a, b) =>
            Number(a.alphaBlend) - Number(b.alphaBlend) ||
            (a.alphaBlend ? depth(a) - depth(b) : 0),
        )
      : this.#meshes;
    for (const mesh of meshes) {
      const weights = this.#weightBuffers.get(mesh.partId);
      gl.uniform1i(uniform('weightView'), weights ? 1 : 0);
      if (weights) {
        gl.bindBuffer(gl.ARRAY_BUFFER, weights);
        gl.enableVertexAttribArray(5);
        gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 4, 0);
      } else {
        gl.disableVertexAttribArray(5);
        gl.vertexAttrib1f(5, 0);
      }
      if (mesh.alphaBlend) {
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFuncSeparate(
          gl.SRC_ALPHA,
          gl.ONE_MINUS_SRC_ALPHA,
          gl.ONE,
          gl.ONE_MINUS_SRC_ALPHA,
        );
        gl.depthMask(false);
      } else {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      }
      gl.uniform1i(uniform('alphaBlend'), mesh.alphaBlend ? 1 : 0);
      gl.cullFace(gl.BACK);
      gl.uniform1f(uniform('outlineWidth'), 0);
      gl.uniform1i(uniform('outlinePass'), 0);
      if (mesh.doubleSided) gl.disable(gl.CULL_FACE);
      else gl.enable(gl.CULL_FACE);
      const delta = transforms?.[mesh.partId] ?? [
        1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
      ];
      // Reflections reverse winding as well as the tangent-frame handedness.
      const determinant =
        delta[0] * (delta[5] * delta[10] - delta[9] * delta[6]) -
        delta[4] * (delta[1] * delta[10] - delta[9] * delta[2]) +
        delta[8] * (delta[1] * delta[6] - delta[5] * delta[2]);
      gl.frontFace(determinant < 0 ? gl.CW : gl.CCW);
      gl.uniformMatrix4fv(uniform('modelDelta'), false, delta);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 44, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 44, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 44, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 44, 32);
      const animated = this.#animation?.outputs.get(mesh.partId);
      if (animated) {
        // UV remains in the immutable 44-byte source stream. Skin position,
        // normal, tangent and outline are the existing kernel's 64-byte output.
        gl.bindBuffer(gl.ARRAY_BUFFER, animated);
        for (const [attribute, size, offset] of [
          [0, 3, 0],
          [1, 3, 16],
          [3, 3, 48],
          [4, 4, 32],
        ]) {
          gl.enableVertexAttribArray(attribute);
          gl.vertexAttribPointer(attribute, size, gl.FLOAT, false, 64, offset);
        }
      } else if (mesh.normalBuffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normalBuffer);
        gl.enableVertexAttribArray(4);
        gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, 0);
      } else {
        gl.disableVertexAttribArray(4);
        gl.vertexAttrib4f(4, 1, 0, 0, 1);
      }
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, mesh.normalTexture);
      gl.uniform1i(uniform('normalTexture'), 2);
      gl.uniform1f(uniform('normalScale'), mesh.normalScale);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, mesh.pbrTexture);
      gl.uniform1i(uniform('pbrTexture'), 3);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, mesh.occlusionTexture);
      gl.uniform1i(uniform('occlusionTexture'), 5);
      gl.uniform1f(uniform('occlusionStrength'), mesh.occlusionStrength);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, mesh.emissiveTexture);
      gl.uniform1i(uniform('emissiveTexture'), 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, mesh.texture);
      gl.uniform4fv(
        uniform('color'),
        selection.has(mesh.sourcePartId)
          ? mesh.color.map((value, index) =>
              index < 3 ? value * 0.8 + selectionColor[index] * 0.2 : value,
            )
          : mesh.color,
      );
      gl.uniform1f(uniform('alphaCutoff'), mesh.alphaCutoff);
      gl.uniform3fv(uniform('toon'), mesh.toon);
      gl.uniform3fv(uniform('toonShadow'), mesh.toonShadow);
      gl.uniform3fv(uniform('toonDirection'), mesh.toonDirection);
      gl.uniform3fv(uniform('emissive'), mesh.emissive);
      gl.uniform2fv(uniform('pbrFactors'), mesh.pbr);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      if (mesh.outline[0] > 0) {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.FRONT);
        gl.uniform1f(uniform('outlineWidth'), mesh.outline[0]);
        gl.uniform1i(uniform('outlinePass'), 1);
        gl.uniform3fv(uniform('outlineColor'), mesh.outline.slice(1));
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    if (compositing) this.#composite!.present();
  }
  #composite: LinearCompositeTarget | null = null;
  dispose() {
    if (this.#disposed) return;
    this.#animation?.dispose();
    this.#animation = null;
    this.setVertexWeights(null);
    this.#meshes.forEach((mesh) => {
      this.#gl.deleteBuffer(mesh.buffer);
      if (mesh.normalBuffer) this.#gl.deleteBuffer(mesh.normalBuffer);
    });
    this.#meshes = [];
    this.#textures.forEach((texture) => this.#gl.deleteTexture(texture));
    this.#textures = [];
    this.#gl.deleteProgram(this.#program);
    this.#composite?.dispose();
    this.#composite = null;
    this.#shadow?.pass.dispose();
    this.#shadow = null;
    this.#disposed = true;
  }
}
