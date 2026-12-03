import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices } from '../engine-math/animation-math.ts';
import { skinAnimationPositions } from './animation-skinning.ts';
import { sampleAnimationSourceTick } from './animation-sampler.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Disposable LOD source. Original IDs/authoring remain authoritative; no project writes. */
export function deriveAnimationBoneLod(
  source: AnimationSource,
  skeletonId: string,
  keepBoneIds: readonly string[],
) {
  const derived = parseAnimationSource(JSON.stringify(source));
  const skeleton = derived.skeletons.find((s) => s.id === skeletonId);
  if (
    !skeleton ||
    keepBoneIds.length > 4096 ||
    new Set(keepBoneIds).size !== keepBoneIds.length
  )
    throw Error('ANIMATION_BONE_LOD_ARGUMENT: invalid skeleton or keep list');
  const bones = new Map(skeleton.bones.map((b) => [b.id, b]));
  const keep = new Set(
    skeleton.bones.filter((b) => b.parentId === null).map((b) => b.id),
  );
  for (const id of keepBoneIds) {
    if (!bones.has(id))
      throw Error('ANIMATION_BONE_LOD_REFERENCE: unknown retained bone');
    let bone = bones.get(id)!;
    while (true) {
      keep.add(bone.id);
      if (bone.parentId === null) break;
      bone = bones.get(bone.parentId)!;
    }
  }
  const remap = new Map<string, string>();
  for (const bone of skeleton.bones) {
    let target = bone;
    while (!keep.has(target.id)) target = bones.get(target.parentId!)!;
    remap.set(bone.id, target.id);
  }
  const world = animationWorldMatrices(skeleton.bones);
  let beforeInfluences = 0,
    afterInfluences = 0,
    beforeBindings = 0,
    afterBindings = 0;
  for (const skin of derived.skins.filter((s) => s.skeletonId === skeletonId)) {
    beforeBindings += skin.bindings.length;
    for (const vertex of skin.vertices) {
      beforeInfluences += vertex.influences.length;
      const merged = new Map<string, number>();
      for (const influence of vertex.influences) {
        const id = remap.get(influence.boneId)!;
        merged.set(id, (merged.get(id) ?? 0) + influence.weight);
      }
      const sum = [...merged.values()].reduce((a, b) => a + b, 0);
      vertex.influences = [...merged]
        .filter(([, weight]) => weight > 0)
        .map(([boneId, weight]) => ({ boneId, weight: weight / sum }));
      afterInfluences += vertex.influences.length;
    }
    const used = new Set(
      skin.vertices.flatMap((v) => v.influences.map((i) => i.boneId)),
    );
    const original = new Map(skin.bindings.map((b) => [b.boneId, b]));
    skin.bindings = skeleton.bones
      .filter((b) => used.has(b.id))
      .map((b) => {
        const binding = original.get(b.id);
        if (binding) return binding;
        const inverse = invertAnimationMatrix(world.get(b.id)!);
        return {
          boneId: b.id,
          inverseBindMatrix:
            skin.bindingMode === 'mesh-to-joint'
              ? multiplyAnimationMatrices(inverse, skin.bindMatrix)
              : inverse,
        };
      });
    afterBindings += skin.bindings.length;
  }
  const removed = skeleton.bones
      .filter((b) => !keep.has(b.id))
      .map((b) => b.id),
    removedSet = new Set(removed),
    removedTrackIds: string[] = [];
  skeleton.bones = skeleton.bones.filter((b) => keep.has(b.id));
  for (const clip of derived.clips)
    clip.tracks = clip.tracks.filter((track) => {
      const remove =
        track.target.kind === 'bone' && removedSet.has(track.target.id);
      if (remove) removedTrackIds.push(track.id);
      return !remove;
    });
  const validated = parseAnimationSource(JSON.stringify(derived));
  return {
    source: validated,
    report: {
      skeletonId,
      retainedBoneIds: skeleton.bones.map((b) => b.id),
      removedBoneIds: removed,
      removedTrackIds,
      remap: Object.fromEntries(remap),
      beforeBindings,
      afterBindings,
      beforeInfluences,
      afterInfluences,
    },
    scope:
      'Derived reduced skeleton/skin only. External graphs, sockets, constraints and morph resources need separate binding validation. No persistence or renderer activation.',
  };
}

/** Explicit sample set, measured on deformed authoring vertices; not a continuous bound. */
export function measureAnimationBoneLod(
  source: AnimationSource,
  derived: AnimationSource,
  skinId: string,
  clipId: string,
  vertices: ReadonlyMap<string, AnimationVector3>,
  ticks: readonly number[],
) {
  const skin = source.skins.find((s) => s.id === skinId),
    clip = source.clips.find((c) => c.id === clipId);
  if (
    !skin ||
    !clip ||
    ticks.length < 1 ||
    ticks.length > 4096 ||
    ticks.length * skin.vertices.length > 1_000_000 ||
    ticks.some((t) => !Number.isFinite(t) || t < 0 || t > clip.durationTicks)
  )
    throw Error('ANIMATION_BONE_LOD_BUDGET: invalid samples or workload');
  let maxError = 0,
    sumSquared = 0,
    count = 0,
    worstVertexId: string | null = null,
    worstTick: number | null = null;
  for (const tick of ticks) {
    const deform = (s: AnimationSource) =>
      skinAnimationPositions(
        s,
        skinId,
        vertices,
        new Map(
          sampleAnimationSourceTick(s, clipId, tick).poses.map((p) => [
            p.id,
            p.pose,
          ]),
        ),
      );
    const a = deform(source),
      b = deform(derived);
    for (const [id, point] of a) {
      const other = b.get(id);
      if (!other)
        throw Error('ANIMATION_BONE_LOD_VERTEX: missing derived vertex');
      const error = Math.hypot(...point.map((v, i) => v - other[i]));
      sumSquared += error * error;
      count++;
      if (error > maxError) {
        maxError = error;
        worstVertexId = id;
        worstTick = tick;
      }
    }
  }
  return {
    maxError,
    rmsError: Math.sqrt(sumSquared / count),
    worstVertexId,
    worstTick,
    vertexSamples: count,
    ticks: [...ticks],
    scope:
      'Sampled mesh-local deformed position error; not continuous, normal/tangent, morph-composed or final-world error.',
  };
}
