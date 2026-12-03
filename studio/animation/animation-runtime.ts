import { sampleAnimationMachine } from './animation-state-machine.ts';
import { type AnimationMachineState } from '../contracts/animation-bindings.ts';
import { sampleAnimationInstanceBatch } from './animation-batch.ts';
import { animationRetargetSkeletons, type AnimationRetargetProfile } from './animation-retarget-profile.ts';
import { retargetAnimationPose } from './animation-retarget.ts';
import { sampleAnimationLayerInstance } from './animation-layer-instance.ts';
import { type AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import type { importAnimationGlb } from './animation-glb-import.ts';
import { animationGlbGpu } from './animation-glb-gpu.ts';
import { animationModelGpu } from './animation-model-gpu.ts';
import type { animationGpuPacket } from './animation-gpu-packet.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationSkinPalette } from './animation-skinning.ts';
import { parseAnimationInstance, sampleAnimationInstance, controlAnimationInstance, type AnimationInstanceControl } from './animation-instance.ts';
import { type AnimationInstance } from '../contracts/animation-bindings.ts';

/** Per-resource CPU runtime. Simulation time is supplied explicitly; no wall clock or GPU handles. */
export class AnimationRuntime {
  readonly #source: AnimationSource;
  readonly #geometry: Map<
    string,
    { packet: ReturnType<typeof animationGpuPacket> }
  >;
  readonly #instances = new Map<string, AnimationInstance>();

  constructor(
    imported: ReturnType<typeof importAnimationGlb> | null,
    current?: {
      source?: AnimationSource;
      models: ReadonlyMap<string, string>;
      materials?: ReadonlyMap<string, string>;
    },
  ) {
    const source = current?.source ?? imported?.source;
    if (!source)
      throw new Error(
        'Authored animation runtime requires a current source and models.',
      );
    if (
      imported &&
      current?.source &&
      current.source.animationId !== imported.source.animationId
    )
      throw new Error(
        'Current animation identity differs from imported resource.',
      );
    this.#source = parseAnimationSource(JSON.stringify(source));
    const importedSnapshot = imported ? structuredClone(imported) : null;
    this.#geometry = new Map(
      this.#source.skins.map((skin) => [
        skin.id,
        current
          ? (() => {
              const model = current.models.get(skin.meshResourceId);
              if (!model)
                throw new Error(`Missing current model ${skin.meshResourceId}`);
              return animationModelGpu(
                this.#source,
                skin.id,
                model,
                undefined,
                current.materials,
              );
            })()
          : (() => {
              if (!importedSnapshot)
                throw new Error(
                  'Authored animation requires linked model sources.',
                );
              return animationGlbGpu(importedSnapshot, skin.id);
            })(),
      ]),
    );
  }

  add(state: AnimationInstance) {
    const validated = parseAnimationInstance(
      JSON.stringify(state),
      this.#source,
    );
    if (this.#instances.has(validated.instanceId))
      throw new Error('Animation instance already exists.');
    this.#instances.set(validated.instanceId, validated);
  }

  #state(id: string) {
    const state = this.#instances.get(id);
    if (!state) throw new Error(`Unknown animation instance: ${id}`);
    return state;
  }

  control(id: string, tick: number, control: AnimationInstanceControl) {
    const next = controlAnimationInstance(
      this.#source,
      this.#state(id),
      tick,
      control,
    );
    this.#instances.set(id, next);
    return structuredClone(next);
  }

  sample(id: string, tick: number) {
    const state = this.#state(id);
    const sample = sampleAnimationInstance(this.#source, state, tick);
    return this.#packSample(id, sample.sourceTick, sample.poses);
  }

  /** Stateless presentation sampling; does not add or change an authoritative instance. */
  sampleState(state: AnimationInstance, tick: number) {
    const validated = parseAnimationInstance(
      JSON.stringify(state),
      this.#source,
    );
    const sample = sampleAnimationInstance(this.#source, validated, tick);
    return this.#packSample(
      validated.instanceId,
      sample.sourceTick,
      sample.poses,
    );
  }
  sampleBatch(ids: readonly string[], tick: number) {
    const bytesPerInstance = [...this.#geometry.values()].reduce(
      (sum, g) =>
        sum +
        g.packet.vertexBytes.byteLength +
        g.packet.nativeBytes.byteLength +
        g.packet.boneIds.length * 64,
      0,
    );
    if (bytesPerInstance * ids.length > 64 * 1024 * 1024)
      throw new Error('ANIMATION_BATCH_BUDGET: packed output exceeds 64 MiB');
    const batch = sampleAnimationInstanceBatch(
      this.#source,
      ids.map((id) => this.#state(id)),
      tick,
    );
    const cache = new Map<string, ReturnType<AnimationRuntime['sample']>>();
    const samples = batch.samples.map((sample) => {
      const key = JSON.stringify([sample.clipId, sample.sourceTick]);
      let packed = cache.get(key);
      if (!packed) {
        packed = this.#packSample(
          sample.instanceId,
          sample.sourceTick,
          sample.poses,
        );
        cache.set(key, packed);
      }
      return { ...structuredClone(packed), instanceId: sample.instanceId };
    });
    return {
      samples,
      stats: {
        ...batch.stats,
        uniquePalettes: cache.size,
        outputBytes: bytesPerInstance * ids.length,
      },
    };
  }
  sampleMachine(state: AnimationMachineState) {
    return this.#packSample(
      state.instanceId,
      state.tick,
      sampleAnimationMachine(this.#source, state),
    );
  }
  sampleLayer(stack: AnimationLayerStack, state: AnimationLayerInstance) {
    return this.#packSample(
      state.instanceId,
      state.tick,
      sampleAnimationLayerInstance(this.#source, stack, state).poses,
    );
  }
  #packSample(
    id: string,
    sourceTick: number,
    localPoses: ReturnType<typeof sampleAnimationMachine>,
  ) {
    const poses = new Map(localPoses.map((entry) => [entry.id, entry.pose]));
    const skins = [...this.#geometry].map(([skinId, geometry]) => {
      const matrices = animationSkinPalette(this.#source, skinId, poses);
      const bytes = new Uint8Array(geometry.packet.boneIds.length * 64),
        view = new DataView(bytes.buffer);
      geometry.packet.boneIds.forEach((id, index) => {
        const matrix = matrices.get(id);
        if (!matrix) throw new Error('Animation palette identity changed.');
        matrix.forEach((value, component) => {
          if (!Number.isFinite(Math.fround(value)))
            throw new RangeError('Animation palette exceeds finite f32.');
          view.setFloat32(index * 64 + component * 4, value, true);
        });
      });
      return {
        skinId,
        vertexCount: geometry.packet.vertexCount,
        vertexBytes: geometry.packet.vertexBytes.slice(),
        nativeBytes: geometry.packet.nativeBytes.slice(),
        paletteBytes: bytes,
      };
    });
    return { instanceId: id, sourceTick, skins };
  }

  /** Evaluate donor motion against this runtime's target geometry and skin palettes. */
  sampleRetarget(
    source: AnimationSource,
    profile: AnimationRetargetProfile,
    state: AnimationInstance,
    tick: number,
  ) {
    const { sourceSkeleton, targetSkeleton } = animationRetargetSkeletons(
      source,
      this.#source,
      profile,
    );
    const sample = sampleAnimationInstance(source, state, tick);
    const result = retargetAnimationPose(
      sourceSkeleton,
      targetSkeleton,
      new Map(
        sample.poses
          .filter((p) => p.kind === 'bone')
          .map((p) => [p.id, p.pose]),
      ),
      profile.mapping,
    );
    return this.#packSample(
      state.instanceId,
      sample.sourceTick,
      [...result.poses].map(([id, pose]) => ({
        id,
        kind: 'bone' as const,
        pose,
      })),
    );
  }

  snapshot() {
    return [...this.#instances.values()].map((state) => structuredClone(state));
  }
  remove(id: string) {
    this.#state(id);
    this.#instances.delete(id);
  }
  clear() {
    this.#instances.clear();
  }
}
