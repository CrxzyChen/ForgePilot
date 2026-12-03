import type { AnimationSource, AnimationTrack } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';
import { sampleAnimationTrack } from './animation-sampler.ts';
import { sampleAnimationCrossfade } from './animation-crossfade.ts';
import type { AnimationMachineState } from '../contracts/animation-bindings.ts';
export type AnimationMorphSet = {
  schemaVersion: '1.0.0';
  id: string;
  animationId: string;
  meshResourceId: string;
  meshPartId: string;
  meshSourceHash: string;
  targets: {
    id: string;
    name: string;
    defaultWeight: number;
    deltas: {
      vertexId: string;
      position: AnimationVector3;
      normal?: AnimationVector3;
      tangent?: AnimationVector3;
    }[];
  }[];
  tracks: {
    id: string;
    clipId: string;
    targetId: string;
    interpolation: AnimationTrack['interpolation'];
    keys: {
      id: string;
      tick: number;
      value: number;
      inTangent?: number;
      outTangent?: number;
    }[];
  }[];
};
export type MorphVertex = {
  id: string;
  position: AnimationVector3;
  normal?: AnimationVector3;
  tangent?: [number, number, number, number];
};
const order = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
/** A transition blends independently sampled scalar channels, including defaults
 * for targets with no track in a clip. Explicit instance overrides apply later. */
export function sampleAnimationMachineMorphWeights(
  set: AnimationMorphSet,
  source: AnimationSource,
  state: AnimationMachineState,
) {
  if (!state.transition)
    return sampleAnimationMorphWeights(set, source, state.playback, state.tick)
      .weights;
  const blend = state.transition.blend;
  const weight = sampleAnimationCrossfade(source, blend, state.tick).weight;
  const from = sampleAnimationMorphWeights(
    set,
    source,
    blend.from,
    state.tick,
  ).weights;
  const to = sampleAnimationMorphWeights(
    set,
    source,
    blend.to,
    state.tick,
  ).weights;
  return Object.fromEntries(
    Object.keys(from)
      .sort()
      .map((id) => [id, from[id] + (to[id] - from[id]) * weight]),
  );
}
/** Scalar weights retain signed values and cubic overshoot; there is no implicit
 * clamp or normalization across independent expression targets. */
export function sampleAnimationMorphWeights(
  set: AnimationMorphSet,
  source: AnimationSource,
  state: AnimationInstance,
  tick: number,
) {
  if (
    set.animationId !== source.animationId ||
    state.animationId !== source.animationId
  )
    throw Error('ANIMATION_MORPH_SOURCE');
  const clip = source.clips.find((c) => c.id === state.clipId);
  if (!clip) throw Error('ANIMATION_MORPH_CLIP');
  const position = animationInstancePosition(source, state, tick);
  const sourceTick =
    state.loop && clip.durationTicks > 0
      ? position % clip.durationTicks
      : Math.min(position, clip.durationTicks);
  const weights = new Map(set.targets.map((t) => [t.id, t.defaultWeight]));
  for (const track of set.tracks.filter((t) => t.clipId === clip.id)) {
    const packed: AnimationTrack = {
      id: track.id,
      target: { kind: 'node', id: track.targetId },
      path: 'translation',
      interpolation: track.interpolation,
      keys: track.keys.map((k) => ({
        id: k.id,
        tick: k.tick,
        value: [k.value, 0, 0],
        ...(k.inTangent === undefined
          ? {}
          : { inTangent: [k.inTangent, 0, 0] as AnimationVector3 }),
        ...(k.outTangent === undefined
          ? {}
          : { outTangent: [k.outTangent, 0, 0] as AnimationVector3 }),
      })),
    };
    const weight = sampleAnimationTrack(packed, sourceTick)[0];
    if (!Number.isFinite(weight) || Math.abs(weight) > 1000000)
      throw Error('ANIMATION_MORPH_WEIGHT_BUDGET');
    weights.set(track.targetId, weight);
  }
  return {
    sourceTick,
    weights: Object.fromEntries(
      [...weights].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
  };
}
/** Derived mesh-local deformation, before skinning. Public references remain
 * vertex IDs; caller supplies a revision-validated base mesh part. */
export function deformAnimationMorph(
  set: AnimationMorphSet,
  vertices: readonly MorphVertex[],
  weights: Readonly<Record<string, number>>,
) {
  const known = new Set(set.targets.map((t) => t.id));
  for (const [id, w] of Object.entries(weights))
    if (!known.has(id) || !Number.isFinite(w) || Math.abs(w) > 1000000)
      throw Error('ANIMATION_MORPH_WEIGHT');
  const output = new Map(vertices.map((v) => [v.id, structuredClone(v)]));
  if (output.size !== vertices.length || vertices.length > 250000)
    throw Error('ANIMATION_MORPH_VERTICES');
  for (const vertex of output.values()) {
    if (
      vertex.position.length !== 3 ||
      vertex.position.some((v) => !Number.isFinite(v)) ||
      (vertex.normal &&
        (vertex.normal.length !== 3 ||
          vertex.normal.some((v) => !Number.isFinite(v)))) ||
      (vertex.tangent &&
        (vertex.tangent.length !== 4 ||
          vertex.tangent.some((v) => !Number.isFinite(v)) ||
          Math.abs(vertex.tangent[3]) !== 1))
    )
      throw Error('ANIMATION_MORPH_BASE_VERTEX');
  }
  for (const target of [...set.targets].sort(order)) {
    const weight = weights[target.id] ?? target.defaultWeight;
    if (!Number.isFinite(weight) || Math.abs(weight) > 1000000)
      throw Error('ANIMATION_MORPH_WEIGHT');
    for (const delta of target.deltas) {
      const vertex = output.get(delta.vertexId);
      if (!vertex) throw Error('ANIMATION_MORPH_VERTEX_REFERENCE');
      for (let axis = 0; axis < 3; axis++) {
        vertex.position[axis] += delta.position[axis] * weight;
        if (delta.normal) {
          if (!vertex.normal) throw Error('ANIMATION_MORPH_NORMAL_REQUIRED');
          vertex.normal[axis] += delta.normal[axis] * weight;
        }
        if (delta.tangent) {
          if (!vertex.tangent) throw Error('ANIMATION_MORPH_TANGENT_REQUIRED');
          vertex.tangent[axis] += delta.tangent[axis] * weight;
        }
      }
    }
  }
  const normalize = (v: AnimationVector3) => {
    const length = Math.hypot(...v);
    if (!Number.isFinite(length) || length < 1e-12)
      throw Error('ANIMATION_MORPH_SINGULAR_DIRECTION');
    return v.map((n) => n / length) as AnimationVector3;
  };
  for (const vertex of output.values()) {
    if (vertex.position.some((v) => !Number.isFinite(v)))
      throw Error('ANIMATION_MORPH_NONFINITE');
    if (vertex.normal) vertex.normal = normalize(vertex.normal);
    if (vertex.tangent) {
      const v = normalize(vertex.tangent.slice(0, 3) as AnimationVector3);
      vertex.tangent = [...v, vertex.tangent[3]];
    }
  }
  return [...output.values()].sort(order);
}
