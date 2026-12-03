import type { RuntimeDrawableProjection } from '../contracts/runtime-session-protocol.ts';
import type { SelectedActorInput } from '../engine-math/selected-animation-cadence.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';

const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  // Preserve sorted reads and own __proto__ keys without allocating key/value pairs.
  const sorted: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(v).sort()) sorted[key] = v[key];
  return sorted;
});
type Binding=NonNullable<ReturnType<typeof parseAnimationSceneBinding>>;
export function selectedAnimationControl(binding:Extract<Binding,{schemaVersion:'1.9.0'}>){
  return canonical([binding.sourcePath,binding.sourceHash,binding.state]);
}
/** Internal presentation preparation; generic callers retain the original parser. */
export type SelectedAnimationControlPreparation={
  parse(value:unknown):ReturnType<typeof parseAnimationSceneBinding>;
  control(binding:Extract<Binding,{schemaVersion:'1.9.0'}>):string;
};
/** Same semantic actor owns all material parts; geometry remains per drawable. */
export function selectedAnimationActors(
  drawables: readonly RuntimeDrawableProjection[],
  camera: readonly number[],
  tick: number,
  generation: string,
  preparation?:SelectedAnimationControlPreparation,
): SelectedActorInput[] {
  const actors = new Map<string, {
    control: string; parts: Map<string, unknown>; distance: number; playing: boolean; playbackRate: number;
  }>();
  for (const drawable of drawables) {
    if (!drawable.visible || drawable.animation?.schemaVersion !== '1.9.0') continue;
    const binding = (preparation?preparation.parse(drawable.animation):parseAnimationSceneBinding(drawable.animation))!;
    if (!drawable.asset || drawable.rootMotion || drawable.constraints || drawable.morph
      || drawable.animationLod || drawable.boneLod)
      throw Error('NATIVE_ANIMATION_SELECTED_ADVANCED_UNAVAILABLE');
    if (binding.schemaVersion !== '1.9.0') throw Error('NATIVE_ANIMATION_CADENCE_INPUT_INVALID');
    const control = preparation?preparation.control(binding):selectedAnimationControl(binding);
    const distance = Math.hypot(...[0,1,2].map(axis => Math.fround(camera[axis]!)
      - Math.fround(drawable.worldMatrix?.[12+axis] ?? drawable.transform3d?.position[axis] ?? 0)));
    const row = actors.get(binding.state.instanceId) ?? {
      control,parts:new Map(),distance,playing:binding.state.playing && binding.state.speed.numerator !== 0,
      playbackRate:binding.state.speed.numerator / binding.state.speed.denominator,
    };
    if (row.control !== control) throw Error('NATIVE_ANIMATION_ACTOR_PART_CLOCK_MISMATCH');
    if (row.parts.has(drawable.id)) throw Error('NATIVE_ANIMATION_ACTOR_PART_IDENTITY_DUPLICATE');
    row.parts.set(drawable.id,[drawable.asset.projectPath,drawable.asset.id,
      drawable.asset.derivedHash ?? drawable.asset.sourceHash,binding.skinId]);
    row.distance = Math.min(row.distance,distance);
    actors.set(binding.state.instanceId,row);
    if (actors.size > 4096) throw Error('NATIVE_ANIMATION_ACTOR_BUDGET_EXCEEDED');
  }
  return [...actors].map(([actor,row]) => ({actor,revision:canonical([
    generation,row.control,[...row.parts].sort(([a],[b])=>a.localeCompare(b)),
  ]),distance:row.distance,playing:row.playing,playbackRate:row.playbackRate,tick}));
}
