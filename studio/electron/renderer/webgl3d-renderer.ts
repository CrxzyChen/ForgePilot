import { viewportCamera, multiply, drawableModelMatrix } from './viewport-camera.ts';
export { drawableModelMatrix } from './viewport-camera.ts';
import {materialImageComplete,materialImageWidth,materialImageHeight,materialImageSource,materialImagePixels,type WebGlSurface,type WebGlMaterialImage} from './webgl-surface.ts';
import { rememberWebGlContext } from './webgl-context-lifecycle.ts';
import {viewportWorkerMetric} from './viewport-worker-observation.ts';
import { ControllerGpuCandidate } from './controller-gpu-candidate.ts';
import { StudioMainDrawState } from './studio-main-draw-state.ts';
import { StudioAnimationControlCache } from './studio-animation-control-cache.ts';
import { WebGlCpuPhaseObserver } from './webgl-cpu-phase-observer.ts';
import {ControllerFrameBoundsCache} from './controller-frame-bounds-cache.ts';
import { WebGlGpuPassObserver } from './webgl-gpu-pass-observer.ts';
import { SelectedFramePaletteCache } from './selected-frame-palette-cache.ts';
import { StudioFrameMatrixCache } from './studio-frame-matrix-cache.ts';
import { shadowCasterMatrix } from './shadow-caster-matrix.ts';
import {StudioPresentationScopeCache,studioPresentationScopeValues} from './studio-presentation-scope-cache.ts';
import {presentationPrimitiveGroupSerialization as primitiveGroupSerialization} from './presentation-primitive-group.ts';
import {StudioPresentationMatrixCache,StudioPresentationFrustumCache} from './studio-presentation-numeric-cache.ts';
import { StudioBoundsProjectionCache } from './studio-bounds-projection-cache.ts';
import { StudioPrimitiveInstancePool } from './studio-primitive-instance-pool.ts';
import { parseObj } from './obj-geometry.ts';
import { retainedObjResources, retainedTextureResources, retainedAnimationInstances } from './studio-resource-retention.ts';
import {
  conservativeFrustumVisible,
  vertexBounds,
  type RenderBounds,
} from '../../engine-math/conservative-frustum.ts';
import { AnimationFrameCache } from '../../animation/animation-frame-cache.ts';
import { SelectedAnimationCadence, type SelectedActorDecision } from '../../engine-math/selected-animation-cadence.ts';
import {controllerModelsTransaction,prepareWebGlControllerDemand,clearWebGlControllerModels,type ControllerDemand} from './webgl-controller-model-resource.ts';
import {
  projectClippedBounds,
  projectClippedBoxEdges,
} from './project-clipped-bounds.ts';
import {
  webGlAnimatedModelResource,
  prepareWebGlSelectedModels,
  type SelectedAnimatedModelRequest,
  retainWebGlAnimations,
  webGlAnimationWork,
} from './webgl-animated-model-resource.ts';
import {
  animationResourceKey,
  type AnimationResourceState,
} from './animation-resource-loader.ts';
import type {
  RuntimeDrawableProjection,
  RuntimeRenderSnapshot,
} from '../../contracts/runtime-session-protocol.ts';
import {
  resourcePreviewKey,
  type ResourceLoadState,
} from './model-resource-loader.ts';
import {
  retainWebGlModelResources,
  webGlModelResource,
} from './webgl-model-resource.ts';
import {
  assertViewportResourceBudget,
  materialTextureResidencyKey as materialTextureKey,
} from './viewport-resource-budget.ts';
import { TOON_GLSL } from '../../model/material-toon.ts';
import { PBR_GLSL } from '../../model/material-pbr.ts';
import { SHADOW_GLSL } from '../../model/material-shadow.ts';
import { directionalShadowFrame } from '../../engine-math/model-shadow-frame.ts';
import { directionalShadowSettings } from '../../resource-validation/model-shadow-settings.ts';
import { ModelShadowPass, type ShadowCaster } from './model-shadow-pass.ts';
import { LinearCompositeTarget } from './linear-composite-target.ts';
import { parseNativePointProjectionCatalog } from '../../resource-validation/native-render-policy.ts';
import { validatePresentationNativeMaterial } from './studio-material-admission.ts';

export type WebGlHitRegion = {
  boundsEdges?: number[][][];
  objectId: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type Mat4 = Float32Array;
const primitiveInstances = new WeakMap<WebGL2RenderingContext, StudioPrimitiveInstancePool>();
export function webGlPrimitiveInstanceWork(canvas: WebGlSurface) {
  const gl=ownedContexts.get(canvas);return gl ? {...primitiveInstances.get(gl)?.report(),shadow:shadows.get(gl)?.instanceReport()} : undefined;
}

type RendererState = {
  instanced: WebGLUniformLocation;
  instanceModel: number;
  instanceColor: number;
  visibilityLast?: RendererState['visibility'];
  visibility: {
    mainCandidates: number;
    mainCulled: number;
    mainSubmissions: number;
    shadowCandidates: number;
    shadowCulled: number;
    shadowSubmissions: number;
  };
  program: WebGLProgram;
  vertexBuffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  position: number;
  weightJoints: number[];
  weightValues: number[];
  weightView: WebGLUniformLocation;
  weightBone: WebGLUniformLocation;
  normal: number;
  outlineNormal: number;
  tangent: number;
  normalTexture: WebGLUniformLocation;
  normalScale: WebGLUniformLocation;
  pbrFactors: WebGLUniformLocation;
  pbrTexture: WebGLUniformLocation;
  occlusionTexture: WebGLUniformLocation;
  occlusionStrength: WebGLUniformLocation;
  eye: WebGLUniformLocation;
  uv: number;
  useUv: WebGLUniformLocation;
  linearMaterial: WebGLUniformLocation;
  viewProjection: WebGLUniformLocation;
  model: WebGLUniformLocation;
  color: WebGLUniformLocation;
  lightDirection: WebGLUniformLocation;
  lightColor: WebGLUniformLocation;
  lightIntensity: WebGLUniformLocation;
  ambientIntensity: WebGLUniformLocation;
  pointPositionRadius: WebGLUniformLocation;
  pointColorIntensity: WebGLUniformLocation;
  pointValues: Float32Array;
  alphaCutoff: WebGLUniformLocation;
  alphaBlend: WebGLUniformLocation | null;
  toon: WebGLUniformLocation;
  toonShadow: WebGLUniformLocation;
  toonDirection: WebGLUniformLocation;
  emissive: WebGLUniformLocation;
  outlineWidth: WebGLUniformLocation;
  outlinePass: WebGLUniformLocation;
  outlineColor: WebGLUniformLocation;
  meshes: Map<
    string,
    { source: string; buffer: WebGLBuffer; count: number; bounds: RenderBounds }
  >;
  materialTexture: WebGLUniformLocation;
  emissiveTexture: WebGLUniformLocation;
  whiteTexture: WebGLTexture;
  textures: Map<string, { source: string; texture: WebGLTexture }>;
};

const states = new WeakMap<WebGL2RenderingContext, RendererState>();
const ownedContexts = new WeakMap<WebGlSurface, WebGL2RenderingContext>();
const preservedContexts=new WeakMap<WebGL2RenderingContext,boolean>();
const retainedDefaultColours=new WeakMap<WebGL2RenderingContext,number>();
const shadows = new WeakMap<WebGL2RenderingContext, ModelShadowPass>();
const composites = new WeakMap<WebGL2RenderingContext, LinearCompositeTarget>();
const selectedPresenters = new WeakMap<WebGL2RenderingContext, { generation:string; frame:number; cadence:SelectedAnimationCadence;controls:StudioAnimationControlCache;cull?:ControllerDemand['work']&{frames:number;forcedFullReference:boolean} }>();
const numericOwners=new WeakMap<WebGL2RenderingContext,{generation:string;matrices:StudioPresentationMatrixCache<RuntimeDrawableProjection>;frusta:StudioPresentationFrustumCache;controllerBounds:ControllerFrameBoundsCache}>();
const controllerDemandReferences=new WeakMap<WebGL2RenderingContext,{remaining:number;maxTick:number}>();
/** Private bounded diagnostic; ordinary Studio and SDK never enable this. */
export function observeWebGlControllerDemandReference(canvas:WebGlSurface,frames:number,maxTick:number){
 if(!Number.isInteger(frames)||frames<1||frames>600||!Number.isInteger(maxTick)||maxTick<0||maxTick>600)throw Error('NATIVE_CONTROLLER_VIEWPORT_REFERENCE_BOUNDS_REQUIRED');
 const gl=ownedContexts.get(canvas);if(!gl||gl.isContextLost())throw Error('NATIVE_CONTROLLER_VIEWPORT_REFERENCE_CONTEXT_REQUIRED');
 controllerDemandReferences.set(gl,{remaining:frames,maxTick});
}
const boundsProjectionCaches = new WeakMap<WebGL2RenderingContext, { generation: string; cache: StudioBoundsProjectionCache }>();
function localWebGlSelectedAnimationWork(canvas: WebGlSurface) {
  const gl = ownedContexts.get(canvas), presenter = gl && selectedPresenters.get(gl);
  const numeric=gl&&numericOwners.get(gl);
  return gl && presenter ? {cadence:presenter.cadence.report(),actors:presenter.cadence.observations(),gpu:webGlAnimationWork(gl),controllerCull:presenter.cull,numeric:numeric?{matrices:numeric.matrices.report(),frusta:numeric.frusta.report(),controllerBounds:numeric.controllerBounds.report()}:undefined,context:{preserveDrawingBuffer:preservedContexts.get(gl)??false,retainedDefaultColourBytesEstimate:retainedDefaultColours.get(gl)??0}} : undefined;
}
export function webGlSelectedAnimationWork(canvas:WebGlSurface){
  return localWebGlSelectedAnimationWork(canvas)??viewportWorkerMetric<ReturnType<typeof localWebGlSelectedAnimationWork>>(canvas,'work');
}
const cpuPhaseObservers = new WeakMap<WebGL2RenderingContext, WebGlCpuPhaseObserver>();
const gpuPassObservers = new WeakMap<WebGL2RenderingContext, WebGlGpuPassObserver>();
export function observeWebGlGpuPass(canvas: WebGlSurface, enabled = true) {
  const gl = ownedContexts.get(canvas);
  if (!gl) throw Error('STUDIO_GPU_TIMER_CONTEXT_UNAVAILABLE');
  if (!enabled) { gpuPassObservers.get(gl)?.dispose(); gpuPassObservers.delete(gl); return; }
  if (!gpuPassObservers.has(gl)) gpuPassObservers.set(gl, new WebGlGpuPassObserver(gl));
}
export function webGlGpuPassTimes(canvas: WebGlSurface) {
  const gl = ownedContexts.get(canvas); return gl ? gpuPassObservers.get(gl)?.report() : undefined;
}
export function observeWebGlCpuPhases(canvas: WebGlSurface) {
  const gl = ownedContexts.get(canvas);
  if (!gl) return false;
  if (!cpuPhaseObservers.has(gl)) cpuPhaseObservers.set(gl,new WebGlCpuPhaseObserver());
  return true;
}
export function webGlCpuPhases(canvas: WebGlSurface) {
  const gl = ownedContexts.get(canvas);
  return gl ? cpuPhaseObservers.get(gl)?.report() : undefined;
}
export function webGlNeedsAnimationPresentation(canvas: WebGlSurface): boolean {
  const gl=ownedContexts.get(canvas);
  return pendingPresentations.has(canvas)||nextPresentations.has(canvas)||(gl ? selectedPresenters.get(gl)?.cadence.report().pendingActors ?? 0 : 0)>0;
}

export function webGlVisibilityWork(canvas: WebGlSurface) {
  const gl = ownedContexts.get(canvas),
    state = gl && states.get(gl);
  return state ? { ...state.visibility } : undefined;
}
function localWebGlVisibilityLastFrameWork(canvas: WebGlSurface) {
  const gl = ownedContexts.get(canvas),
    state = gl && states.get(gl);
  return state?.visibilityLast ? { ...state.visibilityLast } : undefined;
}
export function webGlVisibilityLastFrameWork(canvas:WebGlSurface){
  return localWebGlVisibilityLastFrameWork(canvas)??viewportWorkerMetric<ReturnType<typeof localWebGlVisibilityLastFrameWork>>(canvas,'visibility');
}

export function disposeWebGl3D(canvas: WebGlSurface) {
  cancelWebGlPresentation(canvas);
  const gl = ownedContexts.get(canvas);
  if (!gl) return;
  // Unbind before deletion so later state guards cannot restore a retired program.
  gl.useProgram(null);
  ownedContexts.delete(canvas);
  preservedContexts.delete(gl);retainedDefaultColours.delete(gl);
  if ('dataset' in canvas) delete canvas.dataset.renderPending;
  gpuPassObservers.get(gl)?.dispose();gpuPassObservers.delete(gl);
  primitiveInstances.get(gl)?.dispose();primitiveInstances.delete(gl);
  shadows.get(gl)?.dispose();
  shadows.delete(gl);
  composites.get(gl)?.dispose();
  composites.delete(gl);
  selectedPresenters.get(gl)?.cadence.clear();
  selectedPresenters.get(gl)?.controls.clear();
  selectedPresenters.delete(gl);
  numericOwners.get(gl)?.matrices.clear();numericOwners.get(gl)?.frusta.clear();numericOwners.get(gl)?.controllerBounds.clear();numericOwners.delete(gl);
  controllerDemandReferences.delete(gl);
  clearWebGlControllerModels(gl);
  boundsProjectionCaches.get(gl)?.cache.clear();boundsProjectionCaches.delete(gl);
  retainWebGlAnimations(gl, new Set());
  retainWebGlModelResources(gl, new Set());
  const state = states.get(gl);
  if (!state) return;
  for (const mesh of state.meshes.values()) gl.deleteBuffer(mesh.buffer);
  for (const texture of state.textures.values())
    gl.deleteTexture(texture.texture);
  gl.deleteBuffer(state.vertexBuffer);
  gl.deleteVertexArray(state.vao);
  gl.deleteTexture(state.whiteTexture);
  gl.deleteProgram(state.program);
  states.delete(gl);
}

const cube = new Float32Array([
  // position              normal
  -0.5, -0.5, 0.5, 0, 0, 1, 0.5, -0.5, 0.5, 0, 0, 1, 0.5, 0.5, 0.5, 0, 0, 1,
  -0.5, -0.5, 0.5, 0, 0, 1, 0.5, 0.5, 0.5, 0, 0, 1, -0.5, 0.5, 0.5, 0, 0, 1,
  0.5, -0.5, -0.5, 0, 0, -1, -0.5, -0.5, -0.5, 0, 0, -1, -0.5, 0.5, -0.5, 0, 0,
  -1, 0.5, -0.5, -0.5, 0, 0, -1, -0.5, 0.5, -0.5, 0, 0, -1, 0.5, 0.5, -0.5, 0,
  0, -1, -0.5, 0.5, 0.5, 0, 1, 0, 0.5, 0.5, 0.5, 0, 1, 0, 0.5, 0.5, -0.5, 0, 1,
  0, -0.5, 0.5, 0.5, 0, 1, 0, 0.5, 0.5, -0.5, 0, 1, 0, -0.5, 0.5, -0.5, 0, 1, 0,
  -0.5, -0.5, -0.5, 0, -1, 0, 0.5, -0.5, -0.5, 0, -1, 0, 0.5, -0.5, 0.5, 0, -1,
  0, -0.5, -0.5, -0.5, 0, -1, 0, 0.5, -0.5, 0.5, 0, -1, 0, -0.5, -0.5, 0.5, 0,
  -1, 0, 0.5, -0.5, 0.5, 1, 0, 0, 0.5, -0.5, -0.5, 1, 0, 0, 0.5, 0.5, -0.5, 1,
  0, 0, 0.5, -0.5, 0.5, 1, 0, 0, 0.5, 0.5, -0.5, 1, 0, 0, 0.5, 0.5, 0.5, 1, 0,
  0, -0.5, -0.5, -0.5, -1, 0, 0, -0.5, -0.5, 0.5, -1, 0, 0, -0.5, 0.5, 0.5, -1,
  0, 0, -0.5, -0.5, -0.5, -1, 0, 0, -0.5, 0.5, 0.5, -1, 0, 0, -0.5, 0.5, -0.5,
  -1, 0, 0,
]);

const vertexSource = `#version 300 es
precision highp float;
in vec3 aPosition;
in uvec4 aWeightJoints0;
in uvec4 aWeightJoints1;
in vec4 aWeightValues0;
in vec4 aWeightValues1;
uniform int uWeightBone;
out float vWeight;
in vec3 aNormal;
in vec3 aOutlineNormal;
in vec4 aTangent;
out vec4 vTangent;
in vec2 aUv;
uniform bool uUseUv;
uniform mat4 uViewProjection;
uniform mat4 uModel;
uniform bool uInstanced;
uniform vec4 uColor;
in mat4 aInstanceModel;
in vec4 aInstanceColor;
out vec4 vColor;
uniform vec3 uToonDirection;
out vec3 vToonDirection;
uniform float uOutlineWidth;
out vec3 vNormal;
out vec3 vWorldPosition;
out vec2 vUv;
void main() {
  mat4 model = uInstanced ? aInstanceModel : uModel;
  vColor = uInstanced ? aInstanceColor : uColor;
  vWeight=0.0;
  for(int i=0;i<4;i++) {
    if(int(aWeightJoints0[i])==uWeightBone) vWeight+=aWeightValues0[i];
    if(int(aWeightJoints1[i])==uWeightBone) vWeight+=aWeightValues1[i];
  }
  gl_Position = uViewProjection * model * vec4(aPosition + aOutlineNormal * uOutlineWidth, 1.0);
  vWorldPosition=(model*vec4(aPosition,1.0)).xyz;
  vToonDirection=mat3(model)*uToonDirection;
  vNormal = normalize(transpose(inverse(mat3(model))) * aNormal);
  vTangent=vec4(mat3(model)*aTangent.xyz,aTangent.w*sign(determinant(mat3(model))));
  vUv = uUseUv ? aUv : aPosition.xz + vec2(0.5);
}`;

const fragmentSource = `#version 300 es
precision highp float;
in float vWeight;
uniform bool uWeightView;
in vec3 vNormal;
in vec4 vTangent;
uniform sampler2D uNormalTexture;
uniform float uNormalScale;
in vec2 vUv;
in vec4 vColor;
uniform vec3 uLightDirection;
uniform vec3 uLightColor;
uniform float uLightIntensity;
uniform float uAmbientIntensity;
uniform vec4 uPointPositionRadius[4];
uniform vec4 uPointColorIntensity[4];
uniform sampler2D uMaterialTexture;
uniform bool uLinearMaterial;
uniform bool uLinearTarget;
uniform bool uAlphaBlend;
uniform float uAlphaCutoff;
uniform vec3 uToon;
uniform vec3 uToonShadow;
in vec3 vToonDirection;
uniform vec3 uEmissive;
uniform sampler2D uEmissiveTexture;
uniform bool uOutlinePass;
uniform vec3 uOutlineColor;
${TOON_GLSL}
${PBR_GLSL}
${SHADOW_GLSL}
in vec3 vWorldPosition;
uniform vec3 uEye;
uniform vec2 uPbrFactors;
uniform sampler2D uPbrTexture;
uniform sampler2D uOcclusionTexture;
uniform float uOcclusionStrength;
out vec4 outputColor;
vec3 pointResponse(vec3 n,vec3 base,vec3 v,float metal,float rough){
  vec3 sum=vec3(0.0);
  for(int i=0;i<4;i++){
    float radius=uPointPositionRadius[i].w;
    if(radius<=0.0 || uPointColorIntensity[i].w<=0.0)continue;
    vec3 delta=uPointPositionRadius[i].xyz-vWorldPosition;
    float distance=length(delta);
    if(distance>=radius)continue;
    vec3 l=distance>0.000001?delta/max(distance,0.000001):n;
    float relative=distance/radius;
    float window=1.0-relative*relative*relative*relative;
    float attenuation=window*window/max(distance*distance,1.0);
    vec3 response=base*max(dot(n,l),0.0);
    if(uPbrFactors.x>=0.0) response=pbrDirect(base,metal,rough,n,v,l);
    else if(uToon.x>=0.0) response=base*mix(uToonShadow,vec3(1.0),toonBandValue(max(dot(n,l),0.0),uToon));
    sum+=response*uPointColorIntensity[i].rgb*(uPointColorIntensity[i].w*attenuation);
  }
  return sum;
}
void main() {
  if(uWeightView) {
    float w=clamp(vWeight,0.0,1.0);
    vec3 c=w<0.5?mix(vec3(0.05,0.15,0.95),vec3(0.1,0.95,0.2),w*2.0):mix(vec3(0.1,0.95,0.2),vec3(0.95,0.1,0.05),(w-0.5)*2.0);
    if(uLinearTarget) c=pow(c,vec3(2.2));
    outputColor=vec4(c,1.0);return;
  }
  vec3 normal = normalize(vNormal);
  if(uNormalScale>0.0){
    vec3 tangent=normalize(vTangent.xyz-normal*dot(normal,vTangent.xyz));
    vec3 bitangent=cross(normal,tangent)*vTangent.w;
    vec3 mapped=texture(uNormalTexture,vUv).xyz*2.0-1.0;mapped.xy*=uNormalScale;
    normal=normalize(mat3(tangent,bitangent,normal)*normalize(mapped));
  }
  normal=gl_FrontFacing?normal:-normal;
  float diffuse = max(dot(normalize(normal), -normalize(uLightDirection)), 0.0);
  float visibility=shadowVisibility(vWorldPosition);
  float ambient=uAmbientIntensity*mix(1.0,texture(uOcclusionTexture,vUv).r,uOcclusionStrength);
  vec3 lighting = uLinearMaterial ? uLightColor * (ambient + diffuse * uLightIntensity * visibility) : vec3(ambient) + uLightColor * diffuse * uLightIntensity * visibility;
  vec4 sampled = texture(uMaterialTexture, vUv);
  if (uAlphaCutoff >= 0.0 && vColor.a * sampled.a < uAlphaCutoff) discard;
  if (uToon.x >= 0.0) {
    float controlledDiffuse = length(vToonDirection)>0.0 ? max(dot(normal,normalize(vToonDirection)),0.0) : diffuse;
    float band = toonBandValue(controlledDiffuse,uToon);
    lighting = mix(uToonShadow,vec3(1.0),band) * uLightColor * (ambient+uLightIntensity*visibility);
  }
  vec3 result = max(vColor.rgb * sampled.rgb * lighting + uEmissive * texture(uEmissiveTexture,vUv).rgb, vec3(0.0));
  if(uPbrFactors.x>=0.0){
    vec3 base=vColor.rgb*sampled.rgb;
    vec3 v=(uEye-vWorldPosition)/max(length(uEye-vWorldPosition),0.000001);
    vec4 data=texture(uPbrTexture,vUv);
    float metal=uPbrFactors.x*data.b,rough=uPbrFactors.y*data.g;
    result=(base*(1.0-metal)*ambient+pbrDirect(base,metal,rough,normal,v,-normalize(uLightDirection))*uLightIntensity*visibility)*uLightColor+uEmissive*texture(uEmissiveTexture,vUv).rgb;
  }
  vec3 pointBase=vColor.rgb*sampled.rgb;
  vec3 pointView=(uEye-vWorldPosition)/max(length(uEye-vWorldPosition),0.000001);
  vec4 pointData=texture(uPbrTexture,vUv);
  result+=pointResponse(normal,pointBase,pointView,uPbrFactors.x*pointData.b,uPbrFactors.y*pointData.g);
  if (uOutlinePass) result=uOutlineColor;
  if (uLinearMaterial && !uLinearTarget) result = mix(1.055 * pow(result, vec3(1.0/2.4)) - 0.055, 12.92 * result, lessThanEqual(result,vec3(0.0031308)));
  if (!uLinearMaterial && uLinearTarget) result = mix(pow((result+0.055)/1.055,vec3(2.4)),result/12.92,lessThanEqual(result,vec3(0.04045)));
  outputColor = vec4(result, uAlphaBlend ? vColor.a * sampled.a : uLinearMaterial ? 1.0 : vColor.a * sampled.a);
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 shader allocation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message =
      gl.getShaderInfoLog(shader) ?? 'WebGL2 shader compilation failed';
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

function requiredUniform(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string,
) {
  const location = gl.getUniformLocation(program, name);
  if (!location) throw new Error(`WebGL2 uniform ${name} is missing`);
  return location;
}

function createState(gl: WebGL2RenderingContext): RendererState {
  const program = gl.createProgram();
  if (!program) throw new Error('WebGL2 program allocation failed');
  const shaders: WebGLShader[] = [];
  try {
    shaders.push(compile(gl, gl.VERTEX_SHADER, vertexSource));
    shaders.push(compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(
        gl.getProgramInfoLog(program) ?? 'WebGL2 program link failed',
      );
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    shaders.forEach((shader) => gl.deleteShader(shader));
  }
  const vertexBuffer = gl.createBuffer();
  if (!vertexBuffer) throw new Error('WebGL2 vertex buffer allocation failed');
  const vao = gl.createVertexArray();
  if (!vao) {
    gl.deleteBuffer(vertexBuffer);
    throw Error('WebGL2 vertex array allocation failed');
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, cube, gl.STATIC_DRAW);
  const whiteTexture = gl.createTexture();
  if (!whiteTexture)
    throw new Error('WebGL2 material texture allocation failed');
  gl.bindTexture(gl.TEXTURE_2D, whiteTexture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([255, 255, 255, 255]),
  );
  const state = {
    instanced: requiredUniform(gl,program,'uInstanced'),
    instanceModel: gl.getAttribLocation(program,'aInstanceModel'),
    instanceColor: gl.getAttribLocation(program,'aInstanceColor'),
    program,
    vertexBuffer,
    vao,
    position: gl.getAttribLocation(program, 'aPosition'),
    weightJoints: [0, 1].map((i) =>
      gl.getAttribLocation(program, 'aWeightJoints' + i),
    ),
    weightValues: [0, 1].map((i) =>
      gl.getAttribLocation(program, 'aWeightValues' + i),
    ),
    weightView: requiredUniform(gl, program, 'uWeightView'),
    weightBone: requiredUniform(gl, program, 'uWeightBone'),
    normal: gl.getAttribLocation(program, 'aNormal'),
    outlineNormal: gl.getAttribLocation(program, 'aOutlineNormal'),
    tangent: gl.getAttribLocation(program, 'aTangent'),
    normalTexture: requiredUniform(gl, program, 'uNormalTexture'),
    normalScale: requiredUniform(gl, program, 'uNormalScale'),
    pbrFactors: requiredUniform(gl, program, 'uPbrFactors'),
    pbrTexture: requiredUniform(gl, program, 'uPbrTexture'),
    occlusionTexture: requiredUniform(gl, program, 'uOcclusionTexture'),
    occlusionStrength: requiredUniform(gl, program, 'uOcclusionStrength'),
    eye: requiredUniform(gl, program, 'uEye'),
    uv: gl.getAttribLocation(program, 'aUv'),
    useUv: requiredUniform(gl, program, 'uUseUv'),
    linearMaterial: requiredUniform(gl, program, 'uLinearMaterial'),
    viewProjection: requiredUniform(gl, program, 'uViewProjection'),
    model: requiredUniform(gl, program, 'uModel'),
    color: requiredUniform(gl, program, 'uColor'),
    lightDirection: requiredUniform(gl, program, 'uLightDirection'),
    lightColor: requiredUniform(gl, program, 'uLightColor'),
    lightIntensity: requiredUniform(gl, program, 'uLightIntensity'),
    ambientIntensity: requiredUniform(gl, program, 'uAmbientIntensity'),
    pointPositionRadius: requiredUniform(
      gl,
      program,
      'uPointPositionRadius[0]',
    ),
    pointColorIntensity: requiredUniform(
      gl,
      program,
      'uPointColorIntensity[0]',
    ),
    pointValues: new Float32Array(32),
    alphaCutoff: requiredUniform(gl, program, 'uAlphaCutoff'),
    alphaBlend: gl.getUniformLocation(program, 'uAlphaBlend'),
    toon: requiredUniform(gl, program, 'uToon'),
    toonShadow: requiredUniform(gl, program, 'uToonShadow'),
    toonDirection: requiredUniform(gl, program, 'uToonDirection'),
    emissive: requiredUniform(gl, program, 'uEmissive'),
    outlineWidth: requiredUniform(gl, program, 'uOutlineWidth'),
    outlinePass: requiredUniform(gl, program, 'uOutlinePass'),
    outlineColor: requiredUniform(gl, program, 'uOutlineColor'),
    visibility: {
      mainCandidates: 0,
      mainCulled: 0,
      mainSubmissions: 0,
      shadowCandidates: 0,
      shadowCulled: 0,
      shadowSubmissions: 0,
    },
    meshes: new Map(),
    materialTexture: requiredUniform(gl, program, 'uMaterialTexture'),
    emissiveTexture: requiredUniform(gl, program, 'uEmissiveTexture'),
    whiteTexture,
    textures: new Map(),
  };
  states.set(gl, state);
  return state;
}

function imageTexture(
  gl: WebGL2RenderingContext,
  state: RendererState,
  path: string,
  source: string,
  image: WebGlMaterialImage,
  gltfUv = false,
  linearData = false,
  onBindingChange?:()=>void,
) {
  const key = materialTextureKey(path, gltfUv, source, linearData);
  const existing = state.textures.get(key);
  if (existing?.source === source) return existing.texture;
  onBindingChange?.();
  if (existing) gl.deleteTexture(existing.texture);
  const texture = gl.createTexture();
  if (!texture)
    throw new Error(`WebGL2 could not allocate material texture ${path}`);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !gltfUv);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    linearData ? gl.RGBA8 : gl.SRGB8_ALPHA8,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    materialImagePixels(image,!gltfUv),
  );
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gltfUv ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_WRAP_S,
    gltfUv ? gl.CLAMP_TO_EDGE : gl.REPEAT,
  );
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_WRAP_T,
    gltfUv ? gl.CLAMP_TO_EDGE : gl.REPEAT,
  );
  if (!gltfUv) gl.generateMipmap(gl.TEXTURE_2D);
  state.textures.set(key, { source, texture });
  return texture;
}

function decodeDataUrl(source: string): string {
  const comma = source.indexOf(',');
  if (comma < 0) return '';
  const header = source.slice(0, comma);
  const payload = source.slice(comma + 1);
  return header.includes(';base64')
    ? atob(payload)
    : decodeURIComponent(payload);
}

function meshBuffer(
  gl: WebGL2RenderingContext,
  state: RendererState,
  path: string,
  source: string,
  availableBytes: number,
) {
  const existing = state.meshes.get(path);
  if (existing?.source === source) return existing;
  const vertices = parseObj(decodeDataUrl(source));
  const retained =
    [...state.meshes.values()].reduce((n, mesh) => n + mesh.count * 24, 0) -
    (existing?.count ?? 0) * 24;
  if (retained + vertices.byteLength > availableBytes)
    throw Error('VIEWPORT_RESOURCE_BUDGET_EXCEEDED: OBJ geometry');
  const buffer = gl.createBuffer();
  if (!buffer)
    throw new Error(`WebGL2 could not allocate imported mesh ${path}`);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  const mesh = {
    source,
    buffer,
    count: vertices.length / 6,
    bounds: vertexBounds(vertices, 6),
  };
  if (existing) gl.deleteBuffer(existing.buffer);
  state.meshes.set(path, mesh);
  return mesh;
}

export function projectBounds(
  drawable: RuntimeDrawableProjection,
  viewProjection: Mat4,
  width: number,
  height: number,
  bounds?: { min: readonly number[]; max: readonly number[] } | null,
  includeEdges = false,
  matrixFor: (drawable: RuntimeDrawableProjection) => Mat4 = drawableModelMatrix,
): WebGlHitRegion | null {
  if (!drawable.transform3d) return null;
  const matrix = multiply(viewProjection, matrixFor(drawable));
  const corners: number[][] = [];
  for (const x of [bounds?.min[0] ?? -0.5, bounds?.max[0] ?? 0.5])
    for (const y of [bounds?.min[1] ?? -0.5, bounds?.max[1] ?? 0.5])
      for (const z of [bounds?.min[2] ?? -0.5, bounds?.max[2] ?? 0.5])
        corners.push(
          [0, 1, 2, 3].map(
            (axis) =>
              matrix[axis] * x +
              matrix[4 + axis] * y +
              matrix[8 + axis] * z +
              matrix[12 + axis],
          ),
        );
  const region = projectClippedBounds(corners, width, height);
  return region
    ? {
        objectId: drawable.objectId,
        ...region,
        ...(includeEdges
          ? { boundsEdges: projectClippedBoxEdges(corners, width, height) }
          : {}),
      }
    : null;
}

export type WebGl3DInput = {
  canvas: WebGlSurface;
  snapshot: RuntimeRenderSnapshot;
  width: number;
  height: number;
  pixelRatio: number;
  /** Ordinary viewport-owned effect epoch, replaced on every draw invalidation. */
  presentationEpoch?: object;
  /** Mounted viewport identity; contains no content or callback references. */
  presentationOwner?: object;
  /** Internal committed-input audit revision. */
  inputPresentationRevision?: string;
  showBounds?: boolean;
  /** Internal demand: Game uses 2D/UI action regions, Scene owns 3D picking. */
  collectHitRegions?: boolean;
  weightBoneId?: string;
  assetSources?: Readonly<Record<string, string>>;
  modelResources?: readonly ResourceLoadState[];
  animationResources?: readonly AnimationResourceState[];
  /** Internal verification/diagnostics; cache lifetime remains one draw call. */
  animationBatch?: {
    enabled?: boolean;
    onStats?: (stats: { sampled: number; reused: number }) => void;
  };
  /** Internal static-GLB integration; no persisted/public shadow switch yet. */
  shadow?: {
    center: [number, number, number];
    radius: number;
    resolution: number;
    bias: number;
  };
  images?: ReadonlyMap<string, WebGlMaterialImage>;
  /** Private selected 2D pass into this renderer's already bound linear frame. */
  drawSelected2dOverlay?: () => void;
  editorNavigation?: Readonly<{
    yaw: number;
    pitch: number;
    distance: number;
    panX: number;
    panY: number;
  }>;
};
type PresentationYield='gpu-pending'|'draw-ready';
type PendingPresentation={inputReplacement?:boolean;input:WebGl3DInput;scope:string;stage:PresentationYield;task:Generator<PresentationYield,WebGlHitRegion[],void>};
const pendingPresentations=new WeakMap<WebGlSurface,PendingPresentation>();
const completedPictures=new WeakMap<WebGlSurface,{
  input:WebGl3DInput;scope:string;regions:WebGlHitRegion[];
}>();
const presentationScopes=new WeakMap<WebGlSurface,StudioPresentationScopeCache>();
const nextPresentations=new WeakSet<WebGlSurface>();
const drawCompletions=new WeakMap<WebGlSurface,{input:WebGl3DInput;scope:string;fence:ControllerGpuCandidate<void>}>();
/** Bound queued main-frame work without blocking the renderer or changing Tick. */
function completePreviousDraw(input:WebGl3DInput,scope:string):boolean{
  const previous=drawCompletions.get(input.canvas);
  if(!previous)return true;
  try{
    if(previous.scope!==scope||previous.input.presentationOwner!==input.presentationOwner||
        !samePresentationSources(previous.input,input)){
      drawCompletions.delete(input.canvas);previous.fence.cancel();return true;
    }
    if(previous.fence.poll(previous.fence.identity).status==='pending')return false;
    drawCompletions.delete(input.canvas);return true;
  }catch(error){drawCompletions.delete(input.canvas);previous.fence.cancel();throw error;}
}
const presentationObjects=new WeakMap<object,number>();let nextPresentationObject=0;
function presentationObject(value:object|undefined){if(!value)return 0;let id=presentationObjects.get(value);if(id===undefined){id=++nextPresentationObject;presentationObjects.set(value,id);}return id;}
function presentationScope(input:WebGl3DInput){
  const s=input.snapshot,c=s.payload.controller?.catalog;
  let cache=presentationScopes.get(input.canvas);if(!cache){cache=new StudioPresentationScopeCache();presentationScopes.set(input.canvas,cache);}
  return cache.get(studioPresentationScopeValues(input,presentationObject),()=>JSON.stringify([s.sessionId,s.generation,s.payload.activeSceneId,c?.controllerHash,c?.poseSourceHash,c?.constraintHash,c?.morphHash,c?.baseHash,
    input.width,input.height,input.pixelRatio,input.editorNavigation,input.showBounds,input.weightBoneId,
    (input.modelResources??[]).map(r=>[r.key,r.status,presentationObject(r.data)]),(input.animationResources??[]).map(r=>[r.key,r.status,presentationObject(r.data)])]));
}
function samePresentationSources(a:WebGl3DInput,b:WebGl3DInput){
  if((a.collectHitRegions!==false)!==(b.collectHitRegions!==false))return false;
  const left=a.assetSources??{},right=b.assetSources??{},keys=Object.keys(left);
  return keys.length===Object.keys(right).length&&keys.every(key=>left[key]===right[key]);
}
function cancelWebGlPresentation(canvas:WebGlSurface){
  const completion=drawCompletions.get(canvas);drawCompletions.delete(canvas);completion?.fence.cancel();
  completedPictures.delete(canvas);
  presentationScopes.get(canvas)?.clear();presentationScopes.delete(canvas);
  nextPresentations.delete(canvas);
  const pending=pendingPresentations.get(canvas);if(!pending)return;
  pendingPresentations.delete(canvas);pending.task.return([]);
}
function* observedPresentation<T>(task:Generator<void,T,void>,observer?:WebGlCpuPhaseObserver):Generator<PresentationYield,T,void>{
  let complete=false;
  try{while(true){const step=task.next();if(step.done){complete=true;return step.value;}
    observer?.pause();yield 'gpu-pending';observer?.resume();}}
  finally{if(!complete)task.return(undefined as T);}
}
/** Existing synchronous diagnostic callers retain exactly one complete transaction. */
export function drawWebGl3D(input:WebGl3DInput):WebGlHitRegion[]{
  cancelWebGlPresentation(input.canvas);
  const task=drawWebGl3DTransaction(input),step=task.next();
  if(!step.done){task.return([]);throw Error('NATIVE_RENDER_SYNC_TRANSACTION_INCOMPLETE');}return step.value;
}
/** Ordinary Studio admission retains the whole detached snapshot until publication. */
export function drawWebGl3DPresentation(input:WebGl3DInput):
  |{status:'pending'}|{status:'ready';snapshot:RuntimeRenderSnapshot;regions:WebGlHitRegion[];reusedPixels?:boolean;presentationEpoch?:object}{
  if(!input.snapshot.payload.controller){cancelWebGlPresentation(input.canvas);return{status:'ready',snapshot:input.snapshot,presentationEpoch:input.presentationEpoch,regions:drawWebGl3D(input)};}
  nextPresentations.delete(input.canvas);
  const scope=presentationScope(input);let pending=pendingPresentations.get(input.canvas);
  if(pending&&(pending.scope!==scope||!samePresentationSources(pending.input,input))){cancelWebGlPresentation(input.canvas);pending=undefined;}
  pending=replacePendingInputPresentation(input,scope)??pending;
  const previous=completedPictures.get(input.canvas),gl=ownedContexts.get(input.canvas);
  if(!pending&&!completePreviousDraw(input,scope)&&previous){
    nextPresentations.add(input.canvas);
    return{status:'pending'};
  }
  const presenter=gl&&selectedPresenters.get(gl);
  if(!pending&&input.presentationEpoch&&previous&&presenter&&gl&&
      previous.input.presentationEpoch===input.presentationEpoch&&previous.scope===scope&&
      previous.input.snapshot.payload===input.snapshot.payload&&previous.input.snapshot.tick===input.snapshot.tick&&
      samePresentationSources(previous.input,input)&&preservedContexts.get(gl)&&!gl.isContextLost()&&
      input.canvas.width===Math.max(1,Math.round(input.width*input.pixelRatio))&&
      input.canvas.height===Math.max(1,Math.round(input.height*input.pixelRatio))&&
      !controllerDemandReferences.has(gl)&&presenter.cadence.canHold(presenter.frame)){
    const cpu=cpuPhaseObservers.get(gl),gpu=gpuPassObservers.get(gl);
    try{
      const regions=structuredClone(previous.regions);
      cpu?.begin(input.snapshot.tick);gpu?.begin(input.snapshot.tick);gpu?.end();
      if(gpu)gpu.present(0,()=>presenter.cadence.hold(presenter.frame));
      else presenter.cadence.hold(presenter.frame);
      presenter.frame++;
      const state=states.get(gl)!;
      state.visibilityLast={mainCandidates:0,mainCulled:0,mainSubmissions:0,
        shadowCandidates:0,shadowCulled:0,shadowSubmissions:0};
      cpu?.count('retained_picture',1);cpu?.mark('retained_picture');cpu?.finish();
      return{status:'ready',snapshot:input.snapshot,presentationEpoch:input.presentationEpoch,regions,reusedPixels:true};
    }catch(error){presenter.cadence.abort();gpu?.abort();cpu?.abort();cancelWebGlPresentation(input.canvas);throw error;}
  }
  if(!pending){completedPictures.delete(input.canvas);pending={input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)};pendingPresentations.set(input.canvas,pending);}
  try{
    let step=pending.task.next();
    if(!step.done&&step.value==='draw-ready'){
      pending.stage='draw-ready';
      const replacement=replacePendingInputPresentation(input,scope);
      if(replacement){pending=replacement;step=pending.task.next();}
      if(!step.done&&step.value==='draw-ready')step=pending.task.next();
    }
    if(!step.done){
      pending.stage=step.value;
      // WebGL's non-preserved default framebuffer may be discarded when GPU
      // commands dirty the canvas. Re-present the owned, validated linear frame;
      // merely avoiding clear() does not preserve the browser-composed image.
      const gl=ownedContexts.get(input.canvas);if(gl&&!preservedContexts.get(gl))composites.get(gl)?.present(true);
      return{status:'pending'};
    }
    pendingPresentations.delete(input.canvas);
    const drawnGl=ownedContexts.get(input.canvas);
    if(pending.input.presentationOwner&&drawnGl&&preservedContexts.get(drawnGl)){
      const identity=pending.scope+'/'+pending.input.snapshot.sequence+'/'+pending.input.snapshot.tick+'/draw';
      drawCompletions.set(input.canvas,{input:pending.input,scope:pending.scope,
        fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')});
    }
    if(pending.input.presentationEpoch)completedPictures.set(input.canvas,{
      input:pending.input,scope:pending.scope,regions:structuredClone(step.value),
    });
    if(pending.input.snapshot.sequence!==input.snapshot.sequence||pending.input.snapshot.tick!==input.snapshot.tick)nextPresentations.add(input.canvas);
    return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};
  }catch(error){cancelWebGlPresentation(input.canvas);throw error;}
}
/** One newer committed-input cutover per unpublished candidate chain. */
export function webGlNeedsInputPresentation(canvas:WebGlSurface,revision:string|undefined):boolean{
  const pending=pendingPresentations.get(canvas);
  return Boolean(revision!==undefined&&pending!==undefined&&!pending.inputReplacement&&
    pending.input.inputPresentationRevision!==revision);
}
function replacePendingInputPresentation(input:WebGl3DInput,scope:string):PendingPresentation|undefined{
  const pending=pendingPresentations.get(input.canvas);
  if(!webGlNeedsInputPresentation(input.canvas,input.inputPresentationRevision)||!pending||
      !input.presentationOwner||pending.input.presentationOwner!==input.presentationOwner||
      input.snapshot.tick<=pending.input.snapshot.tick||input.snapshot.sequence<=pending.input.snapshot.sequence||
      pending.scope!==scope||!samePresentationSources(pending.input,input))return undefined;
  try{
    pendingPresentations.delete(input.canvas);
    pending.task.return([]);
    const replacement:PendingPresentation={input,scope,stage:'gpu-pending',inputReplacement:true,
      task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)};
    pendingPresentations.set(input.canvas,replacement);
    return replacement;
  }catch(error){cancelWebGlPresentation(input.canvas);throw error;}
}
/** Continue only an existing candidate. The draw-ready barrier cannot be crossed
 * by a preparation task, even when the GPU was already ready on its first poll. */
export function preparePendingWebGl3DPresentation(canvas:WebGlSurface,owner:object):'pending'|'ready'|'idle'{
  const pending=pendingPresentations.get(canvas);
  if(!pending)return'idle';
  // The candidate owns its original detached snapshot and resource closure.
  // Content may advance while it waits; only its mounted viewport can resume it.
  // The next RAF still checks scope/resources before any visible publication.
  if(pending.input.presentationOwner!==owner)return'idle';
  if(pending.stage==='draw-ready')return'ready';
  try{
    const step=pending.task.next();
    if(step.done)throw Error('NATIVE_RENDER_PREPARATION_PUBLISHED_EARLY');
    pending.stage=step.value;
    return step.value==='draw-ready'?'ready':'pending';
  }catch(error){cancelWebGlPresentation(canvas);throw error;}
}
/** Start a warm candidate before RAF without changing the visible picture.
 * Cold, resized, replaced-resource and lost-device paths still start in RAF. */
export function prepareWebGl3DPresentation(input:WebGl3DInput):'pending'|'ready'|'idle'{
  const owner=input.presentationOwner;
  if(!owner||!input.snapshot.payload.controller)return'idle';
  if(pendingPresentations.has(input.canvas)){
    replacePendingInputPresentation(input,presentationScope(input));
    return preparePendingWebGl3DPresentation(input.canvas,owner);
  }
  const previous=completedPictures.get(input.canvas),gl=ownedContexts.get(input.canvas);
  if(!previous||previous.input.presentationOwner!==owner||!gl||gl.isContextLost()||
      input.canvas.width!==Math.max(1,Math.round(input.width*input.pixelRatio))||
      input.canvas.height!==Math.max(1,Math.round(input.height*input.pixelRatio)))return'idle';
  if(previous.input.presentationEpoch===input.presentationEpoch&&
      previous.input.snapshot.payload===input.snapshot.payload&&previous.input.snapshot.tick===input.snapshot.tick)return'idle';
  const scope=presentationScope(input);
  if(previous.scope!==scope||!samePresentationSources(previous.input,input))return'idle';
  if(!completePreviousDraw(input,scope)){nextPresentations.add(input.canvas);return'pending';}
  completedPictures.delete(input.canvas);
  pendingPresentations.set(input.canvas,{input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)});
  try{
    const result=preparePendingWebGl3DPresentation(input.canvas,owner);
    // Submitting transform-feedback work can dirty a nonpreserved canvas.
    // Restore only the previously validated owned linear frame, never the candidate.
    if(!preservedContexts.get(gl))composites.get(gl)?.present(true);
    return result;
  }catch(error){cancelWebGlPresentation(input.canvas);throw error;}
}
function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{
  const {
    canvas,
    snapshot,
    width,
    height,
    pixelRatio,
    assetSources = {},
    modelResources = [],
    images,
    editorNavigation,
  } = input;
  if (snapshot.payload.controller && input.animationBatch?.enabled===false)
    throw Error('NATIVE_CONTROLLER_VIEWPORT_BATCH_REQUIRED');
  for (const drawable of snapshot.payload.drawables) {
    if (drawable.materialBinding) {
      validatePresentationNativeMaterial(drawable.materialBinding);
      if (
        (drawable.materialBinding.alpha === 'mask' ||
          drawable.materialBinding.normalTexture ||
          drawable.materialBinding.metallicRoughnessTexture) &&
        !drawable.asset?.projectPath.toLowerCase().endsWith('.glb')
      )
        throw Error('NATIVE_RENDER_MATERIAL_MASK_UNAVAILABLE');
    }
  }
  const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
  const pixelHeight = Math.max(1, Math.round(height * pixelRatio));
  if(asyncIdentity&&(!Number.isSafeInteger(pixelWidth*pixelHeight*4)||pixelWidth*pixelHeight*4>256*1024*1024))throw Error('NATIVE_RENDER_RETAINED_COLOUR_BUDGET_EXCEEDED');
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  // Keep the viewport in the same compositing path as the Studio shell.
  // Direct/desynchronized presentation is not qualified for this layered UI.
  const contextOptions:WebGLContextAttributes={antialias:true,alpha:false,...(asyncIdentity?{preserveDrawingBuffer:true,desynchronized:false}:{})};
  const gl = canvas.getContext('webgl2',contextOptions) as WebGL2RenderingContext | null;
  if (gl) { ownedContexts.set(canvas, gl); rememberWebGlContext(canvas, gl); }
  if (!gl) throw new Error('Studio requires WebGL2 for 3D scenes');
  if(!preservedContexts.has(gl))preservedContexts.set(gl,gl.getContextAttributes()?.preserveDrawingBuffer===true);
  const retainedColourBytes=preservedContexts.get(gl)?pixelWidth*pixelHeight*4:0;retainedDefaultColours.set(gl,retainedColourBytes);
  if (gl.isContextLost())
    throw new Error('图形上下文已丢失，等待 GPU 恢复；项目数据未改变。');
  const cpuPhases = cpuPhaseObservers.get(gl);
  const gpuPass = gpuPassObservers.get(gl);
  let completed=false,failed=false;
  try {
  cpuPhases?.begin(snapshot.tick);
  const matrixFrame = new StudioFrameMatrixCache(drawableModelMatrix, input.animationBatch?.enabled ?? true);
  // All consumers finish reading synchronously or copy before retaining.
  const matrixOutput = input.animationBatch?.enabled !== false &&
    snapshot.payload.drawables.some(d => d.animation?.schemaVersion === '1.9.0')
    ? new Float32Array(16) : undefined;
  const numericGeneration=JSON.stringify([snapshot.sessionId,snapshot.generation,snapshot.payload.activeSceneId]);
  let numericOwner=matrixOutput?numericOwners.get(gl):undefined;
  if(matrixOutput&&numericOwner?.generation!==numericGeneration){
    numericOwners.get(gl)?.matrices.clear();numericOwners.get(gl)?.frusta.clear();numericOwners.get(gl)?.controllerBounds.clear();
    numericOwner={generation:numericGeneration,matrices:new StudioPresentationMatrixCache(drawableModelMatrix),frusta:new StudioPresentationFrustumCache(multiply),controllerBounds:new ControllerFrameBoundsCache()};numericOwners.set(gl,numericOwner);
  }else if(!matrixOutput){numericOwners.get(gl)?.matrices.clear();numericOwners.get(gl)?.frusta.clear();numericOwners.get(gl)?.controllerBounds.clear();numericOwners.delete(gl);}
  numericOwner?.matrices.begin();numericOwner?.frusta.begin();
  const resolveMatrix = (drawable: RuntimeDrawableProjection): Mat4 => {
    const world = drawable.worldMatrix;
    const matrix = world !== undefined
      ? !Array.isArray(world) || world.length !== 16
        ? drawableModelMatrix(drawable)
        : matrixOutput ? numericOwner!.matrices.borrowPrivate(drawable.id,drawable,'world',world,matrixOutput)
          : matrixFrame.get(drawable, 'world', world)
      : matrixOutput ? numericOwner!.matrices.borrowPrivate(drawable.id,drawable,'trs', [...drawable.transform3d!.position,
          ...drawable.transform3d!.rotation, ...drawable.transform3d!.scale], matrixOutput)
        : matrixFrame.get(drawable, 'trs', [...drawable.transform3d!.position,
          ...drawable.transform3d!.rotation, ...drawable.transform3d!.scale]);
    return matrix;
  };
  const matrixFor = (drawable: RuntimeDrawableProjection): Mat4 => {
    const started = cpuPhases ? performance.now() : 0;
    const matrix = matrixOutput ? matrixFrame.borrowPrivate(drawable, resolveMatrix) : resolveMatrix(drawable);
    cpuPhases?.cost('model_matrix',performance.now()-started);
    return matrix;
  };
  const state = states.get(gl) ?? createState(gl);
  gl.bindVertexArray(state.vao);
  const visibilityBefore = { ...state.visibility };
  const retainedObj = retainedObjResources(snapshot.payload.drawables);
  for (const [key, mesh] of state.meshes)
    if (!retainedObj.has(key)) {
      gl.deleteBuffer(mesh.buffer);
      state.meshes.delete(key);
    }
  const activeTextures = retainedTextureResources(snapshot.payload.drawables, assetSources);
  for (const [key, binding] of state.textures)
    if (!activeTextures.has(key)) {
      gl.deleteTexture(binding.texture);
      state.textures.delete(key);
    }
  const resources = new Map(
    modelResources
      .filter((item) => item.status === 'ready')
      .map((item) => [item.key, item]),
  );
  retainWebGlModelResources(gl, new Set(resources.keys()));
  const animated = new Map(
    (input.animationResources ?? []).map((item) => [item.key, item]),
  );
  retainWebGlAnimations(gl, retainedAnimationInstances(snapshot.payload.drawables));
  const animationFrame = new AnimationFrameCache(
    input.animationBatch?.enabled ?? true,
  );
  const selectedPaletteFrame = new SelectedFramePaletteCache(input.animationBatch?.enabled ?? true);
  let selectedDecisions: ReadonlyMap<string, SelectedActorDecision> = new Map();
  const preparedBindings = new Map<
    string,
    ReturnType<typeof webGlModelResource> & {
      bounds?: { min: [number, number, number]; max: [number, number, number] };
    }
  >();
  const bindingFor = (
    drawable: RuntimeDrawableProjection,
    resource: ResourceLoadState,
  ) => {
    const previous = preparedBindings.get(drawable.id);
    if (previous) return previous;
    const bindingStarted = cpuPhases ? performance.now() : 0;
    let value: ReturnType<typeof webGlModelResource> & {
      bounds?: { min: [number, number, number]; max: [number, number, number] };
    };
    if (drawable.animation) {
      const animation = animated.get(
        animationResourceKey({
          controller: snapshot.payload.controller?.catalog,
          resourceId: resource.resourceId,
          expectedArtifactHash: resource.expectedArtifactHash,
          binding: drawable.animation,
          constraints: drawable.constraints,
          morph: drawable.morph,
          animationLod: drawable.animationLod,
          boneLod: drawable.boneLod,
        }),
      );
      if (!animation) throw Error('动画资源正在加载。');
      if(snapshot.payload.controller)throw Error('NATIVE_CONTROLLER_VIEWPORT_BATCH_MISSING');
      value = webGlAnimatedModelResource(
        gl,
        resource,
        animation,
        drawable.id,
        drawable.animation,
        snapshot.tick,
        drawable.rootMotion,
        drawable.constraints,
        animationFrame,
        Math.hypot(
          ...cameraTransform.position.map(
            (v, i) =>
              v -
              (drawable.worldMatrix
                ? drawable.worldMatrix[12 + i]
                : (drawable.transform3d?.position[i] ?? 0)),
          ),
        ),
        drawable.animation.schemaVersion === '1.9.0'
          ? selectedDecisions.get(drawable.animation.state.instanceId)
          : undefined,
        selectedPaletteFrame,
        cpuPhases,
      );
    } else value = webGlModelResource(gl, resource);
    cpuPhases?.cost(drawable.animation ? 'animation_binding' : 'model_binding', performance.now() - bindingStarted);
    preparedBindings.set(drawable.id, value);
    return value;
  };
  const { camera, affineCamera, cameraTransform, view, viewProjection } = viewportCamera(snapshot, width, height, editorNavigation);
  const selectedGeneration = numericGeneration;
  let selectedPresenter = selectedPresenters.get(gl);
  if (selectedPresenter?.generation !== selectedGeneration) {
    primitiveInstances.get(gl)?.clear();
    shadows.get(gl)?.clearInstances();
    if (selectedPresenter) retainWebGlAnimations(gl,new Set());
    selectedPresenter?.controls.clear();
    selectedPresenter = {generation:selectedGeneration,frame:0,cadence:new SelectedAnimationCadence(),controls:new StudioAnimationControlCache()};
    selectedPresenters.set(gl,selectedPresenter);
  }
  let actorInputs=selectedPresenter.controls.actors(snapshot.payload.drawables,cameraTransform.position,snapshot.tick,selectedGeneration);
  // Controller deformation/action state may change while the basic clock is paused.
  if(snapshot.payload.controller)for(const actor of actorInputs){actor.playing=true;actor.revision+=snapshot.payload.controller.catalog.controllerHash;}
  const selectedActive=actorInputs.length>0;
  let instancePool=primitiveInstances.get(gl);
  if(selectedActive && input.animationBatch?.enabled!==false){
    if(!instancePool){instancePool=new StudioPrimitiveInstancePool(gl);primitiveInstances.set(gl,instancePool);}
    instancePool.begin();
  }else {instancePool?.clear();instancePool=undefined;}
  const clear = camera?.clearColor ?? [0.03, 0.05, 0.075, 1];
  let boundsCache: StudioBoundsProjectionCache | undefined;
  if (input.collectHitRegions !== false && selectedActive && input.animationBatch?.enabled !== false) {
    let owner = boundsProjectionCaches.get(gl);
    if (owner?.generation !== selectedGeneration) {
      owner?.cache.clear();
      owner = { generation: selectedGeneration, cache: new StudioBoundsProjectionCache() };
      boundsProjectionCaches.set(gl, owner);
    }
    boundsCache = owner.cache; boundsCache.begin();
  } else { boundsProjectionCaches.get(gl)?.cache.clear();boundsProjectionCaches.delete(gl); }
  // Fixed scratch capacity; every slot is assigned before the cache reads it.
  // eslint-disable-next-line unicorn/no-new-array
  const boundsProjectionValues: unknown[] = new Array(42);
  // Versioned keys retain only the remaining scalar inputs.
  // eslint-disable-next-line unicorn/no-new-array
  const boundsProjectionScalars: unknown[] = new Array(10);
  const projectedBoundsFor = (drawable: RuntimeDrawableProjection,
    bounds?: { min: readonly number[]; max: readonly number[] } | null, includeEdges = false) => {
    if (input.collectHitRegions === false) return null;
    if (!boundsCache) return projectBounds(drawable, viewProjection, width, height, bounds, includeEdges, matrixFor);
    // Current original model validation precedes every hit, including f64 changes.
    const model = matrixFor(drawable);
    const modelVersion = numericOwner?.matrices.version(drawable.id);
    if (mainProjectionVersion && modelVersion) {
      boundsProjectionScalars[0] = drawable.objectId;
      boundsProjectionScalars[1] = width; boundsProjectionScalars[2] = height; boundsProjectionScalars[3] = includeEdges;
      for (let i = 0; i < 3; i++) {
        boundsProjectionScalars[4 + i] = bounds?.min[i] ?? -0.5;
        boundsProjectionScalars[7 + i] = bounds?.max[i] ?? 0.5;
      }
      return boundsCache.getProjected(drawable.id, boundsProjectionScalars, mainProjectionVersion, modelVersion,
        () => projectBounds(drawable, viewProjection, width, height, bounds, includeEdges, () => model));
    }
    boundsProjectionValues[0] = drawable.objectId;
    for (let i = 0; i < 16; i++) {
      boundsProjectionValues[1 + i] = viewProjection[i];
      boundsProjectionValues[17 + i] = model[i];
    }
    boundsProjectionValues[33] = width; boundsProjectionValues[34] = height; boundsProjectionValues[35] = includeEdges;
    for (let i = 0; i < 3; i++) {
      boundsProjectionValues[36 + i] = bounds?.min[i] ?? -0.5;
      boundsProjectionValues[39 + i] = bounds?.max[i] ?? 0.5;
    }
    return boundsCache.get(drawable.id, boundsProjectionValues,
      () => projectBounds(drawable, viewProjection, width, height, bounds, includeEdges, () => model));
  };
  const clearSurface=()=>{
    gl.viewport(0,0,pixelWidth,pixelHeight);gl.clearColor(clear[0],clear[1],clear[2],clear[3]);gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  };
  if(!asyncIdentity)clearSurface();
  // Check the combined resource set before any per-object upload or drawing.
  // The cleared surface prevents a rejected revision looking like a valid old frame.
  const otherResourceBytes = assertViewportResourceBudget(
    modelResources,
    snapshot.payload.drawables,
    images ?? new Map(),
    assetSources,
  ) + retainedColourBytes;
  if (
    [...state.meshes.values()].reduce(
      (n, mesh) => n + mesh.count * 24,
      otherResourceBytes,
    ) >
    384 * 1024 * 1024
  )
    throw Error(
      'VIEWPORT_RESOURCE_BUDGET_EXCEEDED: resident OBJ and other resources',
    );
  const directionalLights = snapshot.payload.lights.filter(light=>light.kind==='directional');
  if(directionalLights.length>1||snapshot.payload.lights.some(light=>light.kind!=='directional'&&light.shadow!==undefined))
    throw Error('Only one directional light may cast shadows.');
  const shadowSettings=directionalShadowSettings(directionalLights[0]?.shadow)??input.shadow;
  const shadowFrame=shadowSettings?directionalShadowFrame({...shadowSettings,direction:directionalLights[0]?.direction??[0.35,-1,0.25]}):undefined;
  const shadowProjection=shadowFrame?new Float32Array(shadowFrame.matrix):undefined;
  const mainProjectionVersion=numericOwner?.frusta.projectionVersion('main',viewProjection);
  const shadowProjectionVersion=shadowProjection?numericOwner?.frusta.projectionVersion('shadow',shadowProjection):undefined;
  const visibleFor=(id:string,consumer:'main'|'shadow'|'demand-main'|'demand-shadow',bounds:RenderBounds,projection:Mat4,model:Mat4,outline=0)=>{
    const version=numericOwner?.matrices.version(id),projected=consumer==='shadow'||consumer==='demand-shadow'?shadowProjectionVersion:mainProjectionVersion;
    const key=JSON.stringify([id,consumer]);
    if(numericOwner&&version&&projected)return numericOwner.frusta.visibleProjected(key,bounds,projected,version,'minus-one-to-one',outline);
    const matrix=multiply(projection,model);
    return numericOwner?numericOwner.frusta.visible(key,bounds,matrix,'minus-one-to-one',outline):conservativeFrustumVisible(bounds,matrix,'minus-one-to-one',outline);
  };
  const requests:SelectedAnimatedModelRequest[]=[];
  const controllerDrawables=new Map<string,RuntimeDrawableProjection>();
  if(selectedActive&&input.animationBatch?.enabled!==false)for(const drawable of snapshot.payload.drawables){
    if(!drawable.visible||drawable.space!=='3d'||!drawable.transform3d||drawable.animation?.schemaVersion!=='1.9.0'
      ||!drawable.asset?.projectPath.toLowerCase().endsWith('.glb'))continue;
    const resource=resources.get(resourcePreviewKey({resourceId:drawable.asset.id,expectedArtifactHash:drawable.asset.derivedHash??drawable.asset.sourceHash}));
    if(!resource)throw Error('动画绘制资源尚未准备完成。');
    const animation=animated.get(animationResourceKey({resourceId:resource.resourceId,controller:snapshot.payload.controller?.catalog,
      expectedArtifactHash:resource.expectedArtifactHash,binding:drawable.animation,constraints:drawable.constraints,
      morph:drawable.morph,animationLod:drawable.animationLod,boneLod:drawable.boneLod}));
    if(!animation)throw Error('动画资源正在加载。');
    requests.push({resource,animation,drawableId:drawable.id,binding:drawable.animation,tick:snapshot.tick,rootMotion:drawable.rootMotion,constraints:drawable.constraints,decision:undefined});
    if(snapshot.payload.controller)controllerDrawables.set(drawable.id,drawable);
  }
  const reference=controllerDemandReferences.get(gl),forceFull=Boolean(reference&&snapshot.payload.controller);
  if(forceFull){if(reference!.remaining<=0||snapshot.tick>reference!.maxTick)throw Error('NATIVE_CONTROLLER_VIEWPORT_REFERENCE_BOUNDS_EXCEEDED');reference!.remaining--;}
  const demand=snapshot.payload.controller?prepareWebGlControllerDemand(requests,snapshot.payload.controller,snapshot.sessionId,snapshot.tick,(request,bounds)=>{
    const drawable=controllerDrawables.get(request.drawableId)!;
    const outline=Math.max(...webGlModelResource(gl,request.resource).parts.map(part=>Math.abs(part.outline[0])));
    const main=visibleFor(drawable.id,'demand-main',bounds,viewProjection,matrixFor(drawable),outline);
    const shadow=shadowProjection?visibleFor(drawable.id,'demand-shadow',bounds,shadowProjection,matrixFor(drawable)):false;
    return (Number(main)+2*Number(shadow)) as 0|1|2|3;
  },forceFull,numericOwner?.controllerBounds):undefined;
  if(demand){
    actorInputs=actorInputs.filter(actor=>demand.needed.has(actor.actor));
    const total={...demand.work,frames:(selectedPresenter.cull?.frames??0)+1,forcedFullReference:forceFull};
    for(const[name,value]of Object.entries(demand.work)){const key=name as keyof ControllerDemand['work'];total[key]+=selectedPresenter.cull?.[key]??0;cpuPhases?.count('controller_cull_'+name,value);}selectedPresenter.cull=total;
  }
  selectedDecisions=selectedPresenter.cadence.begin(selectedPresenter.frame,actorInputs);
  for(const request of requests)request.decision=selectedDecisions.get(request.binding.state.instanceId);
  const animationBytes = (selectedActive && input.animationBatch?.enabled!==false ? 16*1024*1024 : 0) + snapshot.payload.drawables
    .filter((d) => d.visible && d.animation && d.asset)
    .reduce((total, d) => {
      const item = animated.get(
        animationResourceKey({
          controller: snapshot.payload.controller?.catalog,
          resourceId: d.asset!.id,
          expectedArtifactHash: d.asset!.derivedHash ?? d.asset!.sourceHash,
          binding: d.animation!,
          constraints: d.constraints,
          morph: d.morph,
          animationLod: d.animationLod,
          boneLod: d.boneLod,
        }),
      );
      return (
        total +
        (item?.data?.parts.reduce(
          (n, p) => n + p.vertexCount * 192 + p.boneIds.length * 64,
          0,
        ) ?? 0)
      );
    }, 0);
  if (
    !Number.isSafeInteger(animationBytes) ||
    animationBytes > 384 * 1024 * 1024
  )
    throw Error('动画实例超过 384 MiB GPU 缓冲预算。');
  if (selectedActive && otherResourceBytes + animationBytes
    + (instancePool?.report().residentGpuBytes??0)
    + (shadows.get(gl)?.instanceReport().residentGpuBytes??0)
    + [...state.meshes.values()].reduce((sum,mesh)=>sum+mesh.count*24,0) > 256*1024*1024)
    throw Error('NATIVE_RENDER_COMBINED_GPU_PAYLOAD_BUDGET_EXCEEDED');
  if(selectedActive && input.animationBatch?.enabled!==false){
    const allowance=256*1024*1024-otherResourceBytes-(instancePool?.report().residentGpuBytes??0)
      -(shadows.get(gl)?.instanceReport().residentGpuBytes??0)
      -[...state.meshes.values()].reduce((sum,mesh)=>sum+mesh.count*24,0);
    const started=cpuPhases?.activeNow()??0;
    const prepared=snapshot.payload.controller
      ?yield* observedPresentation(controllerModelsTransaction(gl,requests,snapshot.payload.controller,selectedGeneration,snapshot.sessionId,snapshot.tick,allowance,cpuPhases,demand,asyncIdentity),cpuPhases)
      :prepareWebGlSelectedModels(gl,requests,animationFrame,selectedPaletteFrame,allowance,cpuPhases);
    for(const[id,binding]of prepared)
      preparedBindings.set(id,binding);
    cpuPhases?.cost('animation_binding',cpuPhases.activeNow()-started);
  }
  // The detached transaction owns this list across the draw-ready barrier.
  // Resource uploads may occur here; visible writes and shadow submission stay below.
  const prepareShadowCasters = (): ShadowCaster[] => {
    if (!shadowSettings || !shadowFrame || !shadowProjection) return [];
    if (
      !Number.isFinite(shadowSettings.bias) ||
      shadowSettings.bias < 0 ||
      shadowSettings.bias > 0.05
    )
      throw new Error('Shadow bias must be 0–0.05 meters');
    const casters: ShadowCaster[] = [];
    for (const drawable of snapshot.payload.drawables) {
      if (!drawable.visible || drawable.space !== '3d' || !drawable.transform3d)
        continue;
      if (!drawable.asset?.projectPath.toLowerCase().endsWith('.glb')) {
        if (
          drawable.primitive !== 'mesh3d' ||
          (drawable.asset &&
            !drawable.asset.projectPath.toLowerCase().endsWith('.obj'))
        )
          throw Error('Unsupported native shadow caster resource');
        const key = drawable.asset
          ? `${drawable.asset.projectPath}@${drawable.asset.derivedHash ?? drawable.asset.sourceHash}`
          : undefined;
        const source = key ? assetSources[key] : undefined;
        if (drawable.asset && !source)
          throw Error('Shadow OBJ source is not ready or failed validation');
        const geometry = source
          ? meshBuffer(
              gl,
              state,
              key!,
              source,
              (selectedActive ? 256 : 384) * 1024 * 1024 - otherResourceBytes - (selectedActive ? animationBytes : 0) - (instancePool?.report().residentGpuBytes??0) - (shadows.get(gl)?.instanceReport().residentGpuBytes??0),
            )
          : { buffer: state.vertexBuffer, count: 36 };
        state.visibility.shadowCandidates++;
        if (
          !visibleFor(drawable.id,'shadow',
            'bounds' in geometry
              ? geometry.bounds
              : { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
            shadowProjection, matrixFor(drawable),
          )
        ) {
          state.visibility.shadowCulled++;
          continue;
        }
        casters.push({
          objectId: drawable.objectId,
          buffer: geometry.buffer,
          count: geometry.count,
          vertexStride: 24,
          texture: state.whiteTexture,
          alpha: drawable.tint?.[3] ?? 1,
          cutoff: -1,
          doubleSided: drawable.materialBinding?.doubleSided ?? false,
          matrix: shadowCasterMatrix(matrixFor(drawable)),
        });
        continue;
      }
      const resource = resources.get(
        resourcePreviewKey({
          resourceId: drawable.asset.id,
          expectedArtifactHash:
            drawable.asset.derivedHash ?? drawable.asset.sourceHash,
        }),
      );
      if (!resource) throw new Error('Shadow resource is not ready');
      const binding = bindingFor(drawable, resource);
      let override: WebGLTexture | undefined;
      if (drawable.texture) {
        const path = drawable.texture.projectPath,
          image = images?.get(path);
        if (
          (!image || !materialImageComplete(image)) ||
          materialImageWidth(image) <= 0 ||
          materialImageHeight(image) <= 0
        )
          throw new Error('Shadow override texture is not ready');
        override = imageTexture(
          gl,
          state,
          path,
          assetSources[path] ?? materialImageSource(image),
          image,
          true,
        );
      }
      for (const part of binding.parts)
        if (drawable.materialBinding || !part.alphaBlend) {
          state.visibility.shadowCandidates++;
          const bounds = drawable.animation ? binding.bounds : part.bounds;
          if (
            bounds &&
            !visibleFor(drawable.id,'shadow',
              bounds,
              shadowProjection, matrixFor(drawable),
            )
          ) {
            state.visibility.shadowCulled++;
            continue;
          }
          casters.push({
            buffer: part.buffer,
            deformedBuffer: part.deformedBuffer,
            deformedByteOffset: part.deformedByteOffset,
            count: part.count,
            texture: override ?? part.texture ?? state.whiteTexture,
            alpha: part.color[3] * (drawable.tint?.[3] ?? 1),
            cutoff: drawable.materialBinding
              ? drawable.materialBinding.alpha === 'mask'
                ? drawable.materialBinding.cutoff
                : -1
              : part.alphaCutoff,
            doubleSided:
              drawable.materialBinding?.doubleSided ?? part.doubleSided,
            matrix: shadowCasterMatrix(matrixFor(drawable)),
          });
        }
    }
    return casters;
  };
  let preparedShadowCasters: ShadowCaster[] | undefined;
  if (asyncIdentity) {
    cpuPhases?.mark('resources_camera');
    preparedShadowCasters = prepareShadowCasters();
    cpuPhases?.count('shadow_casters_before_draw_barrier', preparedShadowCasters.length);
    cpuPhases?.mark('shadow_caster_prepare');
  }
  if(asyncIdentity){cpuPhases?.pause();yield 'draw-ready';cpuPhases?.resume();clearSurface();}
  gl.useProgram(state.program);
  gl.uniform1i(state.instanced,0);
  if (!asyncIdentity) cpuPhases?.mark('resources_camera');
  if (shadowSettings&&shadowFrame&&shadowProjection) {
    const frame=shadowFrame;
    const casters = preparedShadowCasters ?? prepareShadowCasters();
    let pass = shadows.get(gl);
    if (!pass || pass.resolution !== shadowSettings.resolution) {
      const next = new ModelShadowPass(gl, shadowSettings.resolution);
      pass?.dispose();
      pass = next;
      shadows.set(gl, pass);
    }
    state.visibility.shadowSubmissions += casters.length;
    const shadowSubmitStarted = cpuPhases ? performance.now() : 0;
    const shadowSelection=selectedActive?{instancing:input.animationBatch?.enabled!==false,
      gpuAllowance:256*1024*1024-otherResourceBytes-animationBytes-(instancePool?.report().residentGpuBytes??0)
        -[...state.meshes.values()].reduce((sum,mesh)=>sum+mesh.count*24,0)}:undefined;
    if(asyncIdentity&&!input.animationBatch?.onStats){
      pass.drawOwnedFrame(frame.matrix,casters,shadowSelection);
      gl.bindVertexArray(state.vao);gl.viewport(0,0,pixelWidth,pixelHeight);
    }else pass.draw(frame.matrix,casters,shadowSelection);
    cpuPhases?.cost('shadow_driver_submission', performance.now() - shadowSubmitStarted);
    gl.useProgram(state.program);
    gl.uniformMatrix4fv(
      gl.getUniformLocation(state.program, 'shadowMatrix'),
      false,
      frame.matrix,
    );
    gl.uniform1f(
      gl.getUniformLocation(state.program, 'shadowBias'),
      shadowSettings.bias / frame.depthSpan,
    );
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, pass.texture);
  } else {
    shadows.get(gl)?.dispose();
    shadows.delete(gl);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, state.whiteTexture);
  }
  gl.uniform1i(
    gl.getUniformLocation(state.program, 'shadowEnabled'),
    shadowSettings ? 1 : 0,
  );
  gl.uniform1i(gl.getUniformLocation(state.program, 'shadowDepth'), 4);
  gl.activeTexture(gl.TEXTURE0);
  cpuPhases?.mark('shadow_prepare_submit');
  const ordered: Array<{
    drawable: RuntimeDrawableProjection;
    partIndex: number;
    blend: boolean;
    depth: number;
  }> = [];
  const frameWeightDefaults=selectedActive&&!input.weightBoneId;
  const resetWeights=()=>{
    gl.uniform1i(state.weightView, 0);
    gl.uniform1i(state.weightBone, -1);
    for (const location of state.weightJoints) {
      gl.disableVertexAttribArray(location);
      gl.vertexAttribI4ui(location, 0, 0, 0, 0);
    }
    for (const location of state.weightValues) {
      gl.disableVertexAttribArray(location);
      gl.vertexAttrib4f(location, 0, 0, 0, 0);
    }
  };
  for (const drawable of snapshot.payload.drawables) {
    if (!drawable.visible || drawable.space !== '3d' || !drawable.transform3d)
      continue;
    if(!frameWeightDefaults)resetWeights();
    const resource = drawable.asset?.projectPath.toLowerCase().endsWith('.glb')
      ? resources.get(
          resourcePreviewKey({
            resourceId: drawable.asset.id,
            expectedArtifactHash:
              drawable.asset.derivedHash ?? drawable.asset.sourceHash,
          }),
        )
      : undefined;
    if (resource) {
      const binding = bindingFor(drawable, resource),
        matrix = multiply(
          view,
          matrixFor(drawable),
        );
      binding.parts.forEach((part, partIndex) => {
        state.visibility.mainCandidates++;
        const bounds = drawable.animation ? binding.bounds : part.bounds;
        if (
          bounds &&
          !visibleFor(drawable.id,'main',
            bounds,
            viewProjection, matrixFor(drawable),
            Math.abs(part.outline[0]),
          )
        ) {
          state.visibility.mainCulled++;
          return;
        }
        const p = part.sortCenter;
        ordered.push({
          drawable,
          partIndex,
          blend: drawable.materialBinding ? false : part.alphaBlend,
          depth: -(
            matrix[2] * p[0] +
            matrix[6] * p[1] +
            matrix[10] * p[2] +
            matrix[14]
          ),
        });
      });
    } else {
      state.visibility.mainCandidates++;
      const key = drawable.asset
        ? `${drawable.asset.projectPath}@${drawable.asset.derivedHash ?? drawable.asset.sourceHash}`
        : undefined;
      const source = key ? assetSources[key] : undefined;
      // Hash-validated OBJ vertices are bounded once with their cached upload.
      const geometry = source
        ? meshBuffer(
            gl,
            state,
            key!,
            source,
            (selectedActive ? 256 : 384) * 1024 * 1024 - otherResourceBytes - (selectedActive ? animationBytes : 0) - (instancePool?.report().residentGpuBytes??0) - (shadows.get(gl)?.instanceReport().residentGpuBytes??0),
          )
        : undefined;
      if (
        !visibleFor(drawable.id,'main',
          geometry?.bounds ?? { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
          viewProjection, matrixFor(drawable),
        )
      ) {
        state.visibility.mainCulled++;
        continue;
      }
      ordered.push({ drawable, partIndex: 0, blend: false, depth: 0 });
    }
  }
  // Opaque coverage, translucency and mixed overlays resolve in the same linear
  // frame. Encoding before MSAA resolve darkens small geometry edges.
  const compositing = true;
  if (compositing) {
    ordered.sort(
      (a, b) =>
        Number(a.blend) - Number(b.blend) || (a.blend ? b.depth - a.depth : 0),
    );
    let target = composites.get(gl);
    if (!target) {
      target = new LinearCompositeTarget(gl);
      composites.set(gl, target);
    }
    target.begin(pixelWidth, pixelHeight);
    const linear = clear
      .slice(0, 3)
      .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    gl.depthMask(true);
    gl.clearColor(linear[0], linear[1], linear[2], clear[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  cpuPhases?.mark('visibility_prepare');
  gl.useProgram(state.program);
  gl.uniform1i(
    gl.getUniformLocation(state.program, 'uLinearTarget'),
    compositing ? 1 : 0,
  );
  gl.enableVertexAttribArray(state.position);
  gl.enableVertexAttribArray(state.normal);
  // Match Player's top-left framebuffer sample orientation, then flip at
  // presentation. Culling and editor picking keep the semantic camera matrix.
  const rasterProjection = new Float32Array(viewProjection);
  for (const index of [1, 5, 9, 13]) rasterProjection[index] *= -1;
  gl.uniformMatrix4fv(state.viewProjection, false, rasterProjection);
  gl.uniform3fv(state.eye, cameraTransform.position);
  const points = parseNativePointProjectionCatalog(snapshot.payload.lights);
  const pointValues = new Float32Array(32);
  for (const [index, point] of points.entries()) {
    pointValues.set([...point.position, point.radius], index * 4);
    pointValues.set(
      [...point.color.slice(0, 3), point.intensity],
      16 + index * 4,
    );
  }
  if (pointValues.some((value, index) => value !== state.pointValues[index])) {
    gl.uniform4fv(state.pointPositionRadius, pointValues.subarray(0, 16));
    gl.uniform4fv(state.pointColorIntensity, pointValues.subarray(16));
    state.pointValues = pointValues;
  }
  const light = snapshot.payload.lights.find((row) => row.kind !== 'point');
  const noDirectional = points.length > 0 && !light;
  gl.uniform3fv(state.lightDirection, light?.direction ?? [0.35, -1, 0.25]);
  gl.uniform3fv(state.lightColor, (light?.color ?? [1, 1, 1, 1]).slice(0, 3));
  gl.uniform1f(
    state.lightIntensity,
    light?.intensity ?? (noDirectional ? 0 : 1),
  );
  gl.uniform1f(
    state.ambientIntensity,
    light?.ambientIntensity ?? (noDirectional ? 0 : 0.22),
  );
  gl.uniform1i(state.materialTexture, 0);
  gl.uniform1i(state.emissiveTexture, 1);
  gl.uniform1i(state.normalTexture, 2);
  gl.uniform1i(state.pbrTexture, 3);
  gl.uniform1i(state.occlusionTexture, 5);
  cpuPhases?.mark('lights');
  gpuPass?.begin(snapshot.tick);
  if(frameWeightDefaults)resetWeights();
  const regions: WebGlHitRegion[] = [];
  const primitiveGroupKey=(d:RuntimeDrawableProjection) => {
    if(d.asset?.projectPath.toLowerCase().endsWith('.glb') || !d.transform3d
      || d.transform3d.scale.some(v=>!Number.isFinite(v)||v===0))return undefined;
    const m=matrixFor(d),mirror=m[0]*(m[5]*m[10]-m[9]*m[6])-m[4]*(m[1]*m[10]-m[9]*m[2])+m[8]*(m[1]*m[6]-m[5]*m[2])<0;
    return primitiveGroupSerialization(d.asset??null,d.texture??null,d.materialBinding??null,d.roughness??null,mirror,d);
  };
  const mainState=new StudioMainDrawState(gl,state.program,selectedActive&&input.animationBatch?.enabled!==false);
  const alphaBlendLocation=state.alphaBlend;
  for (let orderedIndex=0;orderedIndex<ordered.length;orderedIndex++) {
    const {drawable,partIndex,blend}=ordered[orderedIndex];
    mainState.i(
      alphaBlendLocation,
      blend ? 1 : 0,
    );
    if (blend) {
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
    if (!drawable.visible || drawable.space !== '3d' || !drawable.transform3d)
      continue;
    const scale = drawable.transform3d.scale;
    const m = matrixFor(drawable);
    const mirrored =
      m[0] * (m[5] * m[10] - m[9] * m[6]) -
        m[4] * (m[1] * m[10] - m[9] * m[2]) +
        m[8] * (m[1] * m[6] - m[5] * m[2]) <
      0;
    if (scale.some((value) => !Number.isFinite(value) || value === 0)) continue;
    const group=[drawable],groupKey=instancePool&&!blend?primitiveGroupKey(drawable):undefined;
    if(groupKey!==undefined){
      for(let next=orderedIndex+1;next<ordered.length;next++){
        const row=ordered[next];if(row.blend||primitiveGroupKey(row.drawable)!==groupKey)break;
        group.push(row.drawable);
      }
    }
    gl.frontFace(
      mirrored !== (affineCamera?.mirrored ?? false) ? gl.CCW : gl.CW,
    );
    if (drawable.asset?.projectPath.toLowerCase().endsWith('.glb')) {
      const resource = resources.get(
        resourcePreviewKey({
          resourceId: drawable.asset.id,
          expectedArtifactHash:
            drawable.asset.derivedHash ?? drawable.asset.sourceHash,
        }),
      );
      if (!resource) continue;
      const binding = bindingFor(drawable, resource);
      let overrideTexture: WebGLTexture | undefined;
      let normalOverride: WebGLTexture | undefined,
        mrOverride: WebGLTexture | undefined,
        dataReady = true;
      for (const [reference, slot] of [
        [drawable.materialBinding?.normalTexture, 'normal'],
        [drawable.materialBinding?.metallicRoughnessTexture, 'mr'],
      ] as const) {
        if (!reference) continue;
        const image = images?.get(reference.projectPath);
        if (!image || !materialImageComplete(image)) {
          dataReady = false;
          continue;
        }
        if (materialImageWidth(image) <= 0 || materialImageHeight(image) <= 0)
          throw Error('NATIVE_RENDER_MATERIAL_IMAGE_INVALID: ' + reference.id);
        const texture = imageTexture(
          gl,
          state,
          reference.projectPath,
          assetSources[reference.projectPath] ?? materialImageSource(image),
          image,
          true,
          true,
          ()=>mainState.invalidateTextures(),
        );
        if (slot === 'normal') normalOverride = texture;
        else mrOverride = texture;
      }
      if (!dataReady) continue;
      if (drawable.texture) {
        const path = drawable.texture.projectPath;
        const image = images?.get(path);
        if (!image || !materialImageComplete(image)) continue;
        if (materialImageWidth(image) <= 0 || materialImageHeight(image) <= 0)
          throw new Error(`模型覆盖贴图载入失败：${drawable.texture.id}`);
        overrideTexture = imageTexture(
          gl,
          state,
          path,
          assetSources[path] ?? materialImageSource(image),
          image,
          true,
          false,
          ()=>mainState.invalidateTextures(),
        );
      }
      mainState.i(state.useUv, 1);
      mainState.i(state.linearMaterial, 1);
      gl.enableVertexAttribArray(state.uv);
      gl.uniformMatrix4fv(state.model, false, matrixFor(drawable));
      for (const part of binding.parts.slice(partIndex, partIndex + 1)) {
        if (input.weightBoneId && part.influenceBuffer) {
          mainState.i(state.weightView, 1);
          mainState.i(
            state.weightBone,
            part.influenceBoneIds?.indexOf(input.weightBoneId) ?? -1,
          );
          gl.bindBuffer(gl.ARRAY_BUFFER, part.influenceBuffer);
          for (let i = 0; i < 2; i++) {
            gl.enableVertexAttribArray(state.weightJoints[i]);
            gl.vertexAttribIPointer(
              state.weightJoints[i],
              4,
              gl.UNSIGNED_INT,
              128,
              64 + i * 32,
            );
            gl.enableVertexAttribArray(state.weightValues[i]);
            gl.vertexAttribPointer(
              state.weightValues[i],
              4,
              gl.FLOAT,
              false,
              128,
              80 + i * 32,
            );
          }
        }
        gl.cullFace(gl.BACK);
        mainState.f(state.outlineWidth, 0);
        mainState.i(state.outlinePass, 0);
        mainState.f(
          state.alphaCutoff,
          drawable.materialBinding
            ? drawable.materialBinding.alpha === 'mask'
              ? drawable.materialBinding.cutoff
              : -1
            : part.alphaCutoff,
        );
        mainState.v3(
          state.toon,
          drawable.materialBinding
            ? drawable.materialBinding.mode === 'toon'
              ? [0.5, 0.05, 3]
              : [-1, 0, 3]
            : part.toon,
        );
        mainState.v3(
          state.toonShadow,
          drawable.materialBinding ? [0.2, 0.2, 0.2] : part.toonShadow,
        );
        mainState.v3(state.toonDirection, part.toonDirection);
        mainState.v3(state.emissive, part.emissive);
        mainState.v2(
          state.pbrFactors,
          drawable.materialBinding
            ? [
                drawable.materialBinding.mode === 'toon'
                  ? -1
                  : drawable.materialBinding.metallic,
                drawable.materialBinding.roughness,
              ]
            : part.pbr,
        );
        mainState.texture(3,mrOverride ?? part.pbrTexture ?? state.whiteTexture,
        );
        mainState.texture(5,part.occlusionTexture ?? state.whiteTexture,
        );
        mainState.f(state.occlusionStrength, part.occlusionStrength ?? 0);
        mainState.f(state.normalScale, normalOverride ? 1 : part.normalScale);
        mainState.texture(2,normalOverride ?? part.normalTexture ?? state.whiteTexture,
        );
        if (part.deformedBuffer || part.normalBuffer) {
          gl.bindBuffer(
            gl.ARRAY_BUFFER,
            part.deformedBuffer ?? part.normalBuffer!,
          );
          gl.enableVertexAttribArray(state.tangent);
          gl.vertexAttribPointer(
            state.tangent,
            4,
            gl.FLOAT,
            false,
            part.deformedBuffer ? 64 : 16,
            part.deformedBuffer ? (part.deformedByteOffset??0)+32 : 0,
          );
        } else {
          gl.disableVertexAttribArray(state.tangent);
          gl.vertexAttrib4f(state.tangent, 1, 0, 0, 1);
        }
        mainState.texture(1,part.emissiveTexture ?? state.whiteTexture,
        );
        if (drawable.materialBinding?.doubleSided ?? part.doubleSided)
          gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
        gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer);
        gl.vertexAttribPointer(state.uv, 2, gl.FLOAT, false, 44, 24);
        gl.bindBuffer(gl.ARRAY_BUFFER, part.deformedBuffer ?? part.buffer);
        gl.vertexAttribPointer(
          state.position,
          3,
          gl.FLOAT,
          false,
          part.deformedBuffer ? 64 : 44,
          part.deformedBuffer ? (part.deformedByteOffset??0) : 0,
        );
        gl.vertexAttribPointer(
          state.normal,
          3,
          gl.FLOAT,
          false,
          part.deformedBuffer ? 64 : 44,
          part.deformedBuffer ? (part.deformedByteOffset??0)+16 : 12,
        );
        gl.enableVertexAttribArray(state.outlineNormal);
        gl.vertexAttribPointer(
          state.outlineNormal,
          3,
          gl.FLOAT,
          false,
          part.deformedBuffer ? 64 : 44,
          part.deformedBuffer ? (part.deformedByteOffset??0)+48 : 32,
        );
        mainState.v4(
          state.color,
          part.color.map(
            (value, index) => value * (drawable.tint?.[index] ?? 1),
          ),
        );
        mainState.texture(0,overrideTexture ?? part.texture ?? state.whiteTexture,
        );
        state.visibility.mainSubmissions++;
        gl.drawArrays(gl.TRIANGLES, 0, part.count);
        if (part.outline[0] > 0) {
          gl.enable(gl.CULL_FACE);
          gl.cullFace(gl.FRONT);
          mainState.f(state.outlineWidth, part.outline[0]);
          mainState.i(state.outlinePass, 1);
          mainState.v3(state.outlineColor, part.outline.slice(1));
          gl.drawArrays(gl.TRIANGLES, 0, part.count);
        }
      }
      const region = projectedBoundsFor(
        drawable,
        binding.bounds ?? resource.data?.preview.draw.geometry.bounds,
        input.showBounds,
      );
      if (region && partIndex === 0) regions.push(region);
      continue;
    }
    if (drawable.materialBinding?.doubleSided) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);
    mainState.i(state.useUv, 0);
    // Primitive shading follows the native Player linear-light/sRGB output contract.
    mainState.i(state.linearMaterial, 1);
    gl.cullFace(gl.BACK);
    mainState.f(state.outlineWidth, 0);
    mainState.i(state.outlinePass, 0);
    mainState.f(state.alphaCutoff, -1);
    mainState.v3(
      state.toon,
      drawable.materialBinding?.mode === 'toon' ? [0.5, 0.05, 3] : [-1, 0, 2],
    );
    mainState.v3(
      state.toonShadow,
      drawable.materialBinding ? [0.2, 0.2, 0.2] : [1, 1, 1],
    );
    mainState.v3(state.toonDirection, [0, 0, 0]);
    mainState.v3(state.emissive, [0, 0, 0]);
    mainState.v2(
      state.pbrFactors,
      drawable.materialBinding
        ? [
            drawable.materialBinding.mode === 'toon'
              ? -1
              : drawable.materialBinding.metallic,
            drawable.materialBinding.roughness,
          ]
        : drawable.roughness === undefined
          ? [-1, 1]
          : [0, drawable.roughness],
    );
    mainState.texture(3,state.whiteTexture);
    mainState.texture(5,state.whiteTexture);
    mainState.f(state.occlusionStrength, 0);
    mainState.f(state.normalScale, 0);
    mainState.texture(2,state.whiteTexture);
    gl.disableVertexAttribArray(state.tangent);
    gl.vertexAttrib4f(state.tangent, 1, 0, 0, 1);
    mainState.texture(1,state.whiteTexture);
    gl.disableVertexAttribArray(state.uv);
    gl.disableVertexAttribArray(state.outlineNormal);
    gl.vertexAttrib3f(state.outlineNormal, 0, 0, 0);
    const assetKey = drawable.asset
      ? `${drawable.asset.projectPath}@${drawable.asset.derivedHash ?? drawable.asset.sourceHash}`
      : undefined;
    const imported = assetKey ? assetSources[assetKey] : undefined;
    if (drawable.asset && !imported)
      throw Error('OBJ resource is loading or failed content validation');
    const geometry = imported
      ? meshBuffer(
          gl,
          state,
          assetKey!,
          imported,
          (selectedActive ? 256 : 384) * 1024 * 1024 - otherResourceBytes - (selectedActive ? animationBytes : 0) - (instancePool?.report().residentGpuBytes??0) - (shadows.get(gl)?.instanceReport().residentGpuBytes??0),
        )
      : { buffer: state.vertexBuffer, count: 36 };
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry.buffer);
    gl.vertexAttribPointer(state.position, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(state.normal, 3, gl.FLOAT, false, 24, 12);
    gl.uniformMatrix4fv(state.model, false, matrixFor(drawable));
    mainState.v4(state.color, drawable.tint ?? [0.55, 0.65, 0.72, 1]);
    const texturePath = drawable.texture?.projectPath;
    const image = texturePath ? images?.get(texturePath) : undefined;
    if (
      texturePath &&
      ((!image || !materialImageComplete(image)) || materialImageWidth(image) <= 0 || materialImageHeight(image) <= 0)
    )
      throw Error('Material image is loading or failed content validation');
    const texture =
      texturePath && (image && materialImageComplete(image)) && materialImageWidth(image) > 0
        ? imageTexture(
            gl,
            state,
            texturePath,
            assetSources[texturePath] ?? materialImageSource(image),
            image,
            false,
            false,
            ()=>mainState.invalidateTextures(),
          )
        : state.whiteTexture;
    mainState.texture(0,texture);
    state.visibility.mainSubmissions+=group.length;
    if(instancePool&&group.length>1){
      const records=new Float32Array(group.length*20);
      group.forEach((d,i)=>{records.set(matrixFor(d),i*20);records.set(d.tint??[0.55,0.65,0.72,1],i*20+16);});
      const allowance=256*1024*1024-otherResourceBytes-animationBytes
        -(shadows.get(gl)?.instanceReport().residentGpuBytes??0)
        -[...state.meshes.values()].reduce((sum,mesh)=>sum+mesh.count*24,0);
      const buffer=instancePool.prepare(JSON.stringify([drawable.objectId,groupKey]),
        group.map(d=>d.objectId),records,allowance);
      const attributes=[...Array.from({length:4},(_,i)=>state.instanceModel+i),state.instanceColor];
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      try{
        attributes.forEach((location,i)=>{gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,4,gl.FLOAT,false,80,i*16);gl.vertexAttribDivisor(location,1);});
        mainState.i(state.instanced,1);gl.drawArraysInstanced(gl.TRIANGLES,0,geometry.count,group.length);
        instancePool.submitted();
      }finally{mainState.i(state.instanced,0);attributes.forEach(location=>{gl.vertexAttribDivisor(location,0);gl.disableVertexAttribArray(location);});}
      orderedIndex+=group.length-1;
    }else gl.drawArrays(gl.TRIANGLES, 0, geometry.count);
    for(const d of group){
      const region = projectedBoundsFor(d);
      if (region) regions.push(region);
    }
  }
  gpuPass?.end();
  mainState.finish();
  if(cpuPhases)for(const[name,value]of Object.entries(mainState.report()))cpuPhases.count('main_state_'+name,value);
  instancePool?.finish();
  boundsCache?.finish();
  numericOwner?.matrices.finish();numericOwner?.frusta.finish();
  cpuPhases?.mark('main_draw');
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  input.drawSelected2dOverlay?.();
  if (compositing) {
    if(asyncIdentity&&!input.animationBatch?.onStats)composites.get(gl)!.presentFinalFrame(true);
    else composites.get(gl)!.present(true);
  }
  input.animationBatch?.onStats?.({
    sampled: animationFrame.sampled,
    reused: animationFrame.reused,
  });
  state.visibilityLast = {
    mainCandidates:
      state.visibility.mainCandidates - visibilityBefore.mainCandidates,
    mainCulled: state.visibility.mainCulled - visibilityBefore.mainCulled,
    mainSubmissions:
      state.visibility.mainSubmissions - visibilityBefore.mainSubmissions,
    shadowCandidates:
      state.visibility.shadowCandidates - visibilityBefore.shadowCandidates,
    shadowCulled: state.visibility.shadowCulled - visibilityBefore.shadowCulled,
    shadowSubmissions:
      state.visibility.shadowSubmissions - visibilityBefore.shadowSubmissions,
  };
  if (gl.isContextLost()) { selectedPresenter.cadence.abort(); throw Error('RENDER_DEVICE_LOST'); }
  if (gpuPass) gpuPass.present(state.visibility.mainSubmissions - visibilityBefore.mainSubmissions,
    () => selectedPresenter!.cadence.commit());
  else selectedPresenter.cadence.commit();
  selectedPresenter.frame++;
  cpuPhases?.mark('overlay_composite');
  if (cpuPhases) for (const [name, value] of Object.entries(selectedPaletteFrame.report()))
    cpuPhases.count('palette_' + name, value);
  if (cpuPhases) for (const [name, value] of Object.entries(numericOwner?.matrices.report()??matrixFrame.report()))
    cpuPhases.count('model_matrices_' + name, value);
  if (cpuPhases && boundsCache) for (const [name, value] of Object.entries(boundsCache.report()))
    cpuPhases.count('bounds_projection_' + name, value);
  cpuPhases?.finish();
  completed=true;
  return regions;
  } catch (error) { failed=true;gpuPass?.abort(); throw error; }
  finally{if(!completed){selectedPresenters.get(gl)?.cadence.abort();gpuPass?.abort();cpuPhases?.abort();const numeric=numericOwners.get(gl);if(failed){numeric?.matrices.clear();numeric?.frusta.clear();}else{numeric?.matrices.cancelFrame();numeric?.frusta.cancelFrame();}numeric?.controllerBounds.clear();}}
}
