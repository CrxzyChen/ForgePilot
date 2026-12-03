import { selectAnimationBoneLod } from '../../resource-validation/animation-bone-lod-binding.ts';
import { parseAnimationNodeMachineBinding } from '../../resource-validation/animation-node-machine-binding-parser.js';
import { animationLodSchedule } from '../../animation/animation-lod.ts';
import { animationInstancePosition } from '../../animation/animation-instance-sampling.ts';
import { applyAnimationConstraintBinding } from '../../animation/animation-constraint-binding.ts';
import { type AnimationConstraintBinding } from '../../contracts/animation-bindings.ts';
import { consumeAnimationRootMotion, consumeAnimationMachineRootMotion, consumeAnimationLayerRootMotion } from '../../animation/animation-root-motion.ts';
import type { AnimationRootMotionBinding } from '../../contracts/animation-bindings.ts';
import { sampleAnimationMachine } from '../../animation/animation-state-machine.ts';
import { selectedSkinModelResource, selectedSkinModelWork, retainSelectedSkinModels, selectedSkinModelsBatch } from './selected-skin-model-resource.ts';
import { WebGlSkinner } from './webgl-animation-skinner.ts';
import { WebGlNodeMesh } from './webgl-node-mesh.ts';
import { animationNodeMeshPoseTransform } from '../../animation/animation-node-mesh-sampling.ts';
import { parseAnimationNodeLayerBinding } from '../../resource-validation/animation-node-layer-binding-parser.js';
import { parseAnimationNodeBinding } from '../../resource-validation/animation-node-binding-parser.js';
import { webGlModelResource } from './webgl-model-resource.ts';
import type { ResourceLoadState } from './model-resource-loader.ts';
import type { AnimationResourceState } from './animation-resource-loader.ts';
import { sampleAnimationInstance } from '../../animation/animation-instance-sampling.ts';
import type { AnimationFrameCache } from '../../animation/animation-frame-cache.ts';
import { parseAnimationSceneBinding } from '../../resource-validation/animation-scene-binding-parser.js';
import { animationSkinPalette } from '../../animation/animation-skinning.ts';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationRetargetBinding } from '../../contracts/animation-bindings.ts';
import { parseRetargetBinding as parseAnimationRetargetBinding } from '../../animation/animation-retarget-binding-parser.ts';
import { sampleAnimationRetargetBinding } from '../../animation/animation-retarget-binding-sampling.ts';
import { consumeAnimationRetargetRootMotion } from '../../animation/animation-retarget-root-motion.ts';
import { parseAnimationLayerBinding } from '../../resource-validation/animation-layer-binding-parser.js';
import { type AnimationLayerBinding } from '../../contracts/animation-bindings.ts';
import { sampleAnimationLayerInstance } from '../../animation/animation-layer-instance-sampling.ts';
import { compileAnimationMorphGpuInput } from '../../animation/animation-morph-gpu-input.ts';
import { sampleAnimationMorphWeights, sampleAnimationMachineMorphWeights } from '../../animation/animation-morph.ts';
import { parseSceneAnimationMorphBinding } from '../../resource-validation/animation-morph-retarget-binding.ts';
import { retargetAnimationMorphWeights } from '../../animation/animation-morph-retarget.ts';
import { sampleAnimationLayerMorphWeights } from '../../animation/animation-morph-layers.ts';
import type { SelectedActorDecision } from '../../engine-math/selected-animation-cadence.ts';
import type { SelectedFramePaletteCache } from './selected-frame-palette-cache.ts';
import type { WebGlCpuPhaseObserver } from './webgl-cpu-phase-observer.ts';
type Bounds = { min: [number, number, number]; max: [number, number, number] };
type Entry = {
  key: string;
  skins: Map<string, WebGlSkinner | WebGlNodeMesh>;
  frame: string;
  bounds: Map<string, Bounds>;
  morphApply?: Map<string, ReturnType<typeof compileAnimationMorphGpuInput>>;
};
const caches = new WeakMap<WebGL2RenderingContext, Map<string, Entry>>();
const work = new WeakMap<WebGL2RenderingContext, { allocations:number; deformations:number; readbacks:number; reusedParts:number }>();
export function webGlAnimationWork(gl: WebGL2RenderingContext) {
  const cache = caches.get(gl), selected = selectedSkinModelWork(gl);
  const legacy = work.get(gl) ?? {allocations:0,deformations:0,readbacks:0,reusedParts:0};
  const legacyOutputs = [...(cache?.values() ?? [])].reduce((sum,entry)=>sum+entry.skins.size,0);
  return {allocations:legacy.allocations+(selected?.allocations ?? 0),
    deformations:legacy.deformations+(selected?.deformations ?? 0),
    readbacks:legacy.readbacks+(selected?.readbacks ?? 0),
    reusedParts:legacy.reusedParts+(selected?.reusedParts ?? 0),pooledReuse:selected?.pooledReuse ?? 0,
    residentDrawables:(cache?.size ?? 0)+(selected?.residentDrawables ?? 0),
    residentUniqueOutputs:legacyOutputs+(selected?.residentUniqueOutputs ?? 0),
    pendingOutputs:selected?.pendingOutputs??0,pendingCpuBytes:selected?.pendingCpuBytes??0,
    residentImmutableInputBytes:selected?.residentImmutableInputBytes ?? 0,
    residentStagingGpuBytes:selected?.residentStagingGpuBytes??0,stagingAllocations:selected?.stagingAllocations??0,
    batchReadbacks:selected?.batchReadbacks??0,batchValidatedOutputs:selected?.batchValidatedOutputs??0,
    batchPaletteTextureUploads:selected?.batchPaletteTextureUploads??0,batchPaletteTextureReuses:selected?.batchPaletteTextureReuses??0,
    copiedOutputBytes:selected?.copiedOutputBytes??0,
    directOutputBytes:selected?.directOutputBytes??0,
    residentCertificateGpuBytes:selected?.residentCertificateGpuBytes??0,residentCertificateCpuBytes:selected?.residentCertificateCpuBytes??0,
    certificateSubmissions:selected?.certificateSubmissions??0,certificateReadbacks:selected?.certificateReadbacks??0,
    certifiedOutputs:selected?.certifiedOutputs??0,certificateFallbacks:selected?.certificateFallbacks??0,
    instancedSubmissions:selected?.instancedSubmissions??0,instancedOutputs:selected?.instancedOutputs??0,
    instancedPaletteBytes:selected?.instancedPaletteBytes??0,instancedWeightBytes:selected?.instancedWeightBytes??0,
    residentInstancingCpuBytes:selected?.residentInstancingCpuBytes??0,residentInstancingGpuBytes:selected?.residentInstancingGpuBytes??0,
    residentInputCpuPayloadBytes:selected?.residentInputCpuPayloadBytes??0,
    residentOutputArenas:selected?.residentOutputArenas??0,
    spareOutputArenaBytes:selected?.spareOutputArenaBytes??0,
    recycledOutputArenas:selected?.recycledOutputArenas??0,
    spareOutputBuffers:selected?.spareOutputBuffers??0,spareGpuPayloadBytes:selected?.spareGpuPayloadBytes??0,
    recycledOutputBuffers:selected?.recycledOutputBuffers??0,
    outputBufferAllocations:selected?.outputBufferAllocations ?? 0,residentInputKernels:selected?.residentInputKernels ?? 0,
    residentGpuPayloadBytes:[...(cache?.values() ?? [])].reduce((sum,entry)=>sum+[...entry.skins.values()]
      .reduce((n,skin)=>n+skin.gpuPayloadBytes,0),0)+(selected?.residentGpuPayloadBytes ?? 0)};
}
export function retainWebGlAnimations(
  gl: WebGL2RenderingContext,
  ids: ReadonlySet<string>,
) {
  retainSelectedSkinModels(gl, ids);
  const cache = caches.get(gl);
  if (!cache) return;
  for (const [id, entry] of cache)
    if (!ids.has(id)) {
      for (const skin of entry.skins.values()) skin.dispose();
      cache.delete(id);
    }
}

function selectedValidatedTick(animation:AnimationResourceState,resource:ResourceLoadState,binding:AnimationSceneBinding,
  tick:number,selectedDecision:SelectedActorDecision|undefined,rootMotion?:AnimationRootMotionBinding,
  constraints?:AnimationConstraintBinding,observer?:WebGlCpuPhaseObserver){
  if(animation.status!=='ready'||!animation.data)throw Error('动画资源尚未准备完成。');
  const data=animation.data;
    const admissionStarted=observer?performance.now():0;
    const validated = parseAnimationSceneBinding(binding)!;
    if (validated.schemaVersion !== '1.9.0' || !selectedDecision
      || animation.controller || animation.controllerPresentation || data.controller
      || rootMotion || constraints || animation.morph || animation.animationLod || animation.boneLod
      || data.machine || data.layerStack || data.retarget || data.morph || data.animationLod || data.boneLod
      || data.sourceHash !== validated.sourceHash || data.artifactHash !== resource.expectedArtifactHash
      || data.resourceId !== resource.resourceId || data.skinId !== validated.skinId
      || !data.source.skins.some(skin=>skin.id===validated.skinId && skin.meshResourceId===resource.resourceId))
      throw Error('NATIVE_ANIMATION_SELECTED_RESOURCE_OR_CAPABILITY_INVALID');
    // This checks the authoritative current Tick even when presentation holds a prior pose.
    animationInstancePosition(data.source,validated.state,tick);
    const sampledTick = selectedDecision.sampledTick;
    observer?.cost('selected_binding_admission',performance.now()-admissionStarted);
  return sampledTick;
}
export type SelectedAnimatedModelRequest = {
  resource:ResourceLoadState;animation:AnimationResourceState;drawableId:string;binding:AnimationSceneBinding;
  tick:number;decision:SelectedActorDecision|undefined;rootMotion?:AnimationRootMotionBinding;constraints?:AnimationConstraintBinding;
};
/** Selected current clocks/capabilities are checked even for held output rows. */
export function prepareWebGlSelectedModels(gl:WebGL2RenderingContext,requests:readonly SelectedAnimatedModelRequest[],
  frameCache:AnimationFrameCache,paletteFrame:SelectedFramePaletteCache,gpuAllowance:number,observer?:WebGlCpuPhaseObserver){
  const plans=requests.map(request=>{
    const tick=selectedValidatedTick(request.animation,request.resource,request.binding,request.tick,
      request.decision,request.rootMotion,request.constraints,observer);
    const started=observer?performance.now():0,base=webGlModelResource(gl,request.resource);
    observer?.cost('selected_base_resource',performance.now()-started);
    return {...request,tick,base,frameCache,paletteFrame,observer};
  });
  return selectedSkinModelsBatch(gl,plans,gpuAllowance);
}

/** Selected1.9 owns immutable leased outputs; other bindings retain their original per-drawable path. */
export function webGlAnimatedModelResource(
  gl: WebGL2RenderingContext,
  resource: ResourceLoadState,
  animation: AnimationResourceState,
  drawableId: string,
  binding:
    | import('../../contracts/animation-bindings.ts').AnimationNodeLayerBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeMachineBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeBinding
    | AnimationSceneBinding
    | AnimationLayerBinding
    | AnimationRetargetBinding,
  tick: number,
  rootMotion?: AnimationRootMotionBinding,
  constraints?: AnimationConstraintBinding,
  frameCache?: AnimationFrameCache,
  cameraDistance?: number,
  selectedDecision?: SelectedActorDecision,
  selectedPaletteFrame?: SelectedFramePaletteCache,
  observer?: WebGlCpuPhaseObserver,
) {
  if (
    (binding.schemaVersion === '1.5.0' ||
      binding.schemaVersion === '1.6.0' ||
      binding.schemaVersion === '1.7.0') &&
    (rootMotion || constraints)
  )
    throw Error('ANIMATION_NODE_SKELETAL_FEATURE_UNSUPPORTED');
  if (animation.status !== 'ready' || !animation.data)
    throw Error('动画资源尚未准备完成。');
  let data = animation.data;
  if(animation.controller || animation.controllerPresentation || data.controller)
    throw Error('NATIVE_CONTROLLER_VIEWPORT_EXPLICIT_PORT_REQUIRED');
  const counters = work.get(gl) ?? { allocations:0,deformations:0,readbacks:0,reusedParts:0 };
  work.set(gl,counters);
  if(binding.schemaVersion==='1.9.0')tick=selectedValidatedTick(animation,resource,binding,tick,selectedDecision,rootMotion,constraints,observer);
  const baseStarted=observer?performance.now():0;
  const base = webGlModelResource(gl, resource);
  observer?.cost('selected_base_resource',performance.now()-baseStarted);
  if (binding.schemaVersion === '1.9.0')
    return selectedSkinModelResource(gl,resource,animation,drawableId,binding,tick,base,frameCache,selectedPaletteFrame,observer);
  if (data.boneLod) {
    if (
      rootMotion ||
      constraints ||
      data.morph ||
      !['1.0.0', '1.3.0'].includes(binding.schemaVersion)
    )
      throw Error('ANIMATION_BONE_LOD_GRAPH_PENDING');
    if (cameraDistance === undefined) throw Error('ANIMATION_BONE_LOD_CAMERA');
    if (
      selectAnimationBoneLod(data.boneLod.binding, cameraDistance) === 'reduced'
    ) {
      const reduced = data.boneLod;
      data = {
        ...data,
        source: reduced.source,
        sourceHash: reduced.derivedHash,
        parts: reduced.parts,
        revision: data.revision + ':bone-reduced:' + reduced.derivedHash,
      };
    }
  }
  if (data.animationLod) {
    if (
      rootMotion ||
      constraints ||
      !['1.0.0', '1.3.0', '1.5.0'].includes(binding.schemaVersion)
    )
      throw Error(
        'ANIMATION_LOD_GRAPH_PENDING: LOD currently requires a plain clip without root motion or constraints',
      );
    if (cameraDistance === undefined)
      throw Error('ANIMATION_LOD_CAMERA: camera distance required');
    const state = (binding as AnimationSceneBinding).state;
    if (
      state.animationId !== data.source.animationId ||
      !data.source.clips.some((c) => c.id === state.clipId)
    )
      throw Error('ANIMATION_LOD_SOURCE: invalid playback');
    animationInstancePosition(data.source, state, tick);
    tick = animationLodSchedule(
      state,
      tick,
      data.animationLod.policy,
      cameraDistance,
    ).sampledSimulationTick;
  }
  const key = JSON.stringify([
    resource.key,
    data.revision,
    data.skinId,
    data.meshBindingId,
  ]);
  const cache = caches.get(gl) ?? new Map<string, Entry>();
  caches.set(gl, cache);
  let entry = cache.get(drawableId);
  if (entry?.key !== key) {
    if (entry) for (const skin of entry.skins.values()) skin.dispose();
    cache.delete(drawableId);
    entry = { key, skins: new Map(), frame: '', bounds: new Map() };
    if (data.morph) {
      entry.morphApply = new Map(
        data.parts.map((part) => {
          if (!part.morphPartTransform) throw Error('变形网格缺少部件变换。');
          return [
            part.partId,
            compileAnimationMorphGpuInput(
              data.morph!.definition,
              part.morphPartTransform,
            ),
          ];
        }),
      );
    }
    try {
      for (const part of data.parts) {
        if (
          !base.parts.some(
            (p) => p.partId === part.partId && p.count === part.vertexCount,
          )
        )
          throw Error('动画网格与绘制资源不一致。');
        entry.skins.set(
          part.partId,
          binding.schemaVersion === '1.5.0' ||
            binding.schemaVersion === '1.6.0' ||
            binding.schemaVersion === '1.7.0'
            ? new WebGlNodeMesh(gl, part.vertexBytes)
            : new WebGlSkinner(gl, part.vertexBytes, part.boneIds.length),
        );
      }
      cache.set(drawableId, entry);
      counters.allocations += entry.skins.size;
    } catch (error) {
      for (const skin of entry.skins.values()) skin.dispose();
      throw error;
    }
  }
  const frame = JSON.stringify([
    tick,
    binding,
    rootMotion,
    constraints,
    animation.morph,
  ]);
  if (entry.frame !== frame) {
    if (rootMotion && rootMotion.sourceHash !== data.sourceHash)
      throw Error('Root motion source or graph is unsupported.');
    const sample =
      binding.schemaVersion === '1.4.0'
        ? (() => {
            const validated = parseAnimationRetargetBinding(binding),
              r = validated.retarget,
              resource = data.retarget;
            if (
              !resource ||
              resource.sourcePath !== r.sourcePath ||
              resource.targetPath !== validated.sourcePath ||
              resource.sourceHash !== r.sourceHash ||
              resource.targetHash !== r.targetHash ||
              resource.profilePath !== r.profilePath ||
              resource.profileHash !== r.profileHash ||
              data.sourceHash !== r.targetHash
            )
              throw Error('重定向资源版本与绑定不一致。');
            if (rootMotion)
              return consumeAnimationRetargetRootMotion(
                { ...resource, target: data.source, binding: validated },
                rootMotion.target,
                { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
                tick,
                tick,
              ).sample;
            return sampleAnimationRetargetBinding(
              { ...resource, target: data.source, binding: validated },
              tick,
            );
          })()
        : rootMotion &&
            binding.schemaVersion !== '1.2.0' &&
            binding.schemaVersion !== '1.6.0' &&
            !binding.machine
          ? consumeAnimationRootMotion(
              data.source,
              binding.state,
              rootMotion.target,
              { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
              tick,
              tick,
            ).sample
          : binding.schemaVersion === '1.2.0' ||
              binding.schemaVersion === '1.6.0'
            ? (() => {
                const layer = (
                  binding.schemaVersion === '1.6.0'
                    ? parseAnimationNodeLayerBinding(binding)
                    : parseAnimationLayerBinding(binding)
                ).layerStack;
                if (
                  !data.layerStack ||
                  data.layerStack.path !== layer.path ||
                  data.layerStack.hash !== layer.stackHash ||
                  data.sourceHash !== layer.sourceHash ||
                  layer.state.tick !== tick
                )
                  throw Error('层栈状态或资源版本与绘制时刻不一致。');
                if (rootMotion)
                  return consumeAnimationLayerRootMotion(
                    data.source,
                    data.layerStack.definition,
                    layer.state,
                    rootMotion.target,
                    { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
                    tick,
                  ).sample;
                return sampleAnimationLayerInstance(
                  data.source,
                  data.layerStack.definition,
                  layer.state,
                );
              })()
            : (() => {
                const state =
                  binding.schemaVersion === '1.7.0'
                    ? parseAnimationNodeMachineBinding(binding).machine.state
                        .playback
                    : (binding.schemaVersion === '1.5.0'
                        ? parseAnimationNodeBinding(binding)
                        : parseAnimationSceneBinding(binding)!
                      ).state;
                if (
                  state.animationId !== data.source.animationId ||
                  !data.source.clips.some((clip) => clip.id === state.clipId)
                )
                  throw Error('动画实例引用已失效。');
                return binding.machine
                  ? (() => {
                      const m = binding.machine,
                        checkpoint =
                          binding.schemaVersion === '1.7.0'
                            ? binding.machine
                            : binding.machine.checkpoint;
                      if (
                        !data.machine ||
                        data.machine.path !== m.path ||
                        data.machine.hash !== checkpoint.machineHash ||
                        data.sourceHash !== checkpoint.sourceHash ||
                        checkpoint.state.tick !== tick
                      )
                        throw Error('状态机检查点或资源版本与绘制时刻不一致。');
                      if (rootMotion)
                        return consumeAnimationMachineRootMotion(
                          data.source,
                          checkpoint.state,
                          rootMotion.target,
                          { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
                          tick,
                        ).sample;
                      return {
                        poses: sampleAnimationMachine(
                          data.source,
                          checkpoint.state,
                        ),
                      };
                    })()
                  : frameCache
                    ? frameCache.sample(
                        data.source,
                        data.sourceHash,
                        state,
                        tick,
                      )
                    : sampleAnimationInstance(data.source, state, tick);
              })();
    let poses = new Map(sample.poses.map((p) => [p.id, p.pose]));
    if (constraints) {
      if (!data.constraints) throw Error('约束资源尚未准备完成。');
      poses = applyAnimationConstraintBinding(
        data.source,
        poses,
        {
          constraintPath: data.constraints.path,
          sourceHash: data.sourceHash,
          constraintHash: data.constraints.hash,
          definition: data.constraints.definition,
        },
        constraints,
      ).poses;
    }
    const nodeMatrix =
      binding.schemaVersion === '1.5.0' ||
      binding.schemaVersion === '1.6.0' ||
      binding.schemaVersion === '1.7.0'
        ? animationNodeMeshPoseTransform(
            data.source,
            binding.meshBindingId,
            animation.resourceId,
            data.source.meshes!.find((m) => m.id === binding.meshBindingId)!
              .meshPartId,
            sample.poses,
          )
        : undefined;
    const matrices =
      binding.schemaVersion === '1.5.0' ||
      binding.schemaVersion === '1.6.0' ||
      binding.schemaVersion === '1.7.0'
        ? undefined
        : animationSkinPalette(data.source, binding.skinId, poses);
    let morphWeights: Record<string, number> | undefined;
    if (animation.morph) {
      const m = parseSceneAnimationMorphBinding(animation.morph),
        loaded = data.morph;
      if (
        !loaded ||
        !entry.morphApply ||
        loaded.binding.morphPath !== m.morphPath ||
        loaded.binding.morphHash !== m.morphHash ||
        loaded.binding.modelHash !== m.modelHash ||
        loaded.binding.sourceHash !== m.sourceHash ||
        data.sourceHash !== m.sourceHash
      )
        throw Error('变形资源版本与绑定不一致。');
      if (
        binding.schemaVersion !== '1.0.0' &&
        binding.schemaVersion !== '1.1.0' &&
        binding.schemaVersion !== '1.2.0' &&
        binding.schemaVersion !== '1.3.0' &&
        binding.schemaVersion !== '1.4.0' &&
        binding.schemaVersion !== '1.5.0' &&
        binding.schemaVersion !== '1.6.0' &&
        binding.schemaVersion !== '1.7.0'
      )
        throw Error('变形播放需要片段、状态机或分层绑定。');
      morphWeights = {
        ...(binding.schemaVersion === '1.4.0'
          ? (() => {
              const r = loaded.retarget;
              if (
                m.schemaVersion !== '1.1.0' ||
                !r ||
                Object.entries(r.driver).some(
                  ([key, value]) =>
                    m.retarget[key as keyof typeof m.retarget] !== value,
                ) ||
                m.retarget.sourcePath !== binding.retarget.sourcePath ||
                m.retarget.sourceHash !== binding.retarget.sourceHash
              )
                throw Error('表情重定向驱动版本与绑定不一致。');
              return retargetAnimationMorphWeights(
                r.definition,
                loaded.definition,
                sampleAnimationMorphWeights(
                  r.definition,
                  r.source,
                  binding.state,
                  tick,
                ).weights,
                r.profile,
              );
            })()
          : m.schemaVersion !== '1.0.0'
            ? (() => {
                throw Error('表情重定向需要骨骼重定向绑定。');
              })()
            : binding.schemaVersion === '1.2.0' ||
                binding.schemaVersion === '1.6.0'
              ? sampleAnimationLayerMorphWeights(
                  loaded.definition,
                  data.source,
                  data.layerStack!.definition,
                  binding.layerStack.state,
                )
              : binding.machine
                ? sampleAnimationMachineMorphWeights(
                    loaded.definition,
                    data.source,
                    (binding.schemaVersion === '1.7.0'
                      ? binding.machine
                      : binding.machine.checkpoint
                    ).state,
                  )
                : sampleAnimationMorphWeights(
                    loaded.definition,
                    data.source,
                    binding.state,
                    tick,
                  ).weights),
        ...m.weights,
      };
    } else if (data.morph) throw Error('变形资源缺少实例绑定。');
    for (const part of data.parts) {
      const palette = new Float32Array(
        nodeMatrix ??
          part.boneIds.flatMap((id) => {
            const matrix = matrices!.get(id);
            if (!matrix) throw Error('动画骨骼映射已失效。');
            return matrix;
          }),
      );
      const skin = entry.skins.get(part.partId)!;
      skin.update(
        new Uint8Array(palette.buffer),
        morphWeights
          ? entry.morphApply!.get(part.partId)!(
              part.vertexBytes,
              part.renderVertexIds,
              morphWeights,
            )
          : undefined,
      );
      counters.deformations++;
      // Bounds observation currently reads GPU output; draw buffers themselves remain on GPU.
      const output = skin.read(),
        bounds: Bounds = {
          min: [Infinity, Infinity, Infinity],
          max: [-Infinity, -Infinity, -Infinity],
        };
      if (skin instanceof WebGlSkinner) counters.readbacks++;
      for (let i = 0; i < output.length; i += 16) {
        if (output[i + 7] !== 1) throw Error('动画变形产生退化切线框架。');
        for (let axis = 0; axis < 3; axis++) {
          const value = output[i + axis];
          if (!Number.isFinite(value)) throw Error('动画变形坐标无效。');
          bounds.min[axis] = Math.min(bounds.min[axis], value);
          bounds.max[axis] = Math.max(bounds.max[axis], value);
        }
      }
      entry.bounds.set(part.partId, bounds);
    }
    entry.frame = frame;
  } else counters.reusedParts += entry.skins.size;
  const parts = base.parts.map((part) => {
    const skin = entry.skins.get(part.partId),
      bounds = entry.bounds.get(part.partId);
    return skin && bounds
      ? {
          ...part,
          deformedBuffer: skin.buffer,
          ...('influenceBuffer' in skin
            ? {
                influenceBuffer: skin.influenceBuffer,
                influenceBoneIds: data.parts.find(
                  (p) => p.partId === part.partId,
                )!.boneIds,
              }
            : {}),
          sortCenter: bounds.min.map((v, i) => (v + bounds.max[i]) / 2),
        }
      : part;
  });
  const bounds: Bounds = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  for (const mesh of resource.data!.preview.draw.geometry.meshes) {
    const partBounds = entry.bounds.get(mesh.partId) ?? mesh.bounds;
    for (let i = 0; i < 3; i++) {
      bounds.min[i] = Math.min(bounds.min[i], partBounds.min[i]);
      bounds.max[i] = Math.max(bounds.max[i], partBounds.max[i]);
    }
  }
  return { ...base, parts, bounds };
}
