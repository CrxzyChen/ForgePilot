import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices } from '../engine-math/animation-math.ts';
import type { AnimationNode, AnimationSkeleton, AnimationSource } from '../contracts/animation-source.ts';
const id = { type: 'string', minLength: 1, maxLength: 160 };
const vector = (size: number) => ({
  type: 'array',
  minItems: size,
  maxItems: size,
  items: { type: 'number' },
});
const object = (
  properties: Record<
    string,
    import('../contracts/commands/json.ts').JsonSchemaDocument
  >,
) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const bone = object({
  id,
  parentId: { anyOf: [id, { type: 'null' }] },
  pose: object({
    translation: vector(3),
    rotation: vector(4),
    scale: vector(3),
  }),
});
export const ANIMATION_SKELETON_EDIT_SCHEMA = object({
  path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
  expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
  edits: {
    type: 'array',
    minItems: 1,
    maxItems: 256,
    items: {
      oneOf: [
        object({
          kind: { const: 'skeleton.upsert' },
          skeleton: object({
            id,
            bones: { type: 'array', minItems: 1, maxItems: 16384, items: bone },
          }),
        }),
        object({ kind: { const: 'skeleton.remove' }, skeletonId: id }),
        object({ kind: { const: 'bone.upsert' }, skeletonId: id, bone }),
        object({ kind: { const: 'bone.remove' }, skeletonId: id, boneId: id }),
        object({ kind: { const: 'skin.rebind' }, skinId: id }),
        object({
          kind: { const: 'skin.bind_skeleton' },
          skinId: id,
          skeletonId: id,
          boneMap: {
            type: 'array',
            minItems: 1,
            maxItems: 16384,
            items: object({ fromBoneId: id, toBoneId: id }),
          },
        }),
      ],
    },
  },
});
export type AnimationSkeletonEdit =
  | { kind: 'skeleton.upsert'; skeleton: AnimationSkeleton }
  | { kind: 'skeleton.remove'; skeletonId: string }
  | { kind: 'bone.upsert'; skeletonId: string; bone: AnimationNode }
  | { kind: 'bone.remove'; skeletonId: string; boneId: string }
  | { kind: 'skin.rebind'; skinId: string }
  | {
      kind: 'skin.bind_skeleton';
      skinId: string;
      skeletonId: string;
      boneMap: { fromBoneId: string; toBoneId: string }[];
    };

/** Rebind is explicit and runs after structural edits. Weights and clip keys are
 * preserved; dangling references, cycles and singular bind poses fail atomically. */
export function editAnimationSkeleton(
  source: AnimationSource,
  edits: AnimationSkeletonEdit[],
) {
  if (!edits.length || edits.length > 256)
    throw Error('ANIMATION_SKELETON_EDIT_BUDGET');
  const draft = structuredClone(source);
  const rebind = new Map<
    string,
    Extract<AnimationSkeletonEdit, { skinId: string }>
  >();
  for (const edit of edits) {
    if (edit.kind === 'skin.rebind' || edit.kind === 'skin.bind_skeleton') {
      if (rebind.has(edit.skinId))
        throw Error(
          'ANIMATION_REBIND_DUPLICATE: one binding operation per skin',
        );
      rebind.set(edit.skinId, edit);
      continue;
    }
    if (edit.kind === 'skeleton.upsert') {
      const i = draft.skeletons.findIndex((s) => s.id === edit.skeleton.id);
      if (i < 0) draft.skeletons.push(structuredClone(edit.skeleton));
      else draft.skeletons[i] = structuredClone(edit.skeleton);
      continue;
    }
    const skeleton = draft.skeletons.find((s) => s.id === edit.skeletonId);
    if (!skeleton)
      throw Error(
        'ANIMATION_SKELETON_TARGET: unknown skeleton ' + edit.skeletonId,
      );
    if (edit.kind === 'skeleton.remove') {
      draft.skeletons = draft.skeletons.filter((s) => s.id !== edit.skeletonId);
      continue;
    }
    if (edit.kind === 'bone.upsert') {
      const i = skeleton.bones.findIndex((b) => b.id === edit.bone.id);
      if (i < 0) skeleton.bones.push(structuredClone(edit.bone));
      else skeleton.bones[i] = structuredClone(edit.bone);
    } else {
      if (!skeleton.bones.some((b) => b.id === edit.boneId))
        throw Error('ANIMATION_SKELETON_TARGET: unknown bone ' + edit.boneId);
      skeleton.bones = skeleton.bones.filter((b) => b.id !== edit.boneId);
    }
  }
  for (const [skinId, edit] of rebind) {
    const skin = draft.skins.find((s) => s.id === skinId);
    const skeleton = draft.skeletons.find(
      (s) =>
        s.id ===
        (edit.kind === 'skin.bind_skeleton'
          ? edit.skeletonId
          : skin?.skeletonId),
    );
    if (!skin || !skeleton)
      throw Error('ANIMATION_REBIND_TARGET: skin or skeleton missing');
    if (edit.kind === 'skin.bind_skeleton') {
      const mapping = new Map(
        edit.boneMap.map((m) => [m.fromBoneId, m.toBoneId]),
      );
      if (
        mapping.size !== edit.boneMap.length ||
        new Set(mapping.values()).size !== mapping.size ||
        mapping.size !== skin.bindings.length ||
        skin.bindings.some((b) => !mapping.has(b.boneId)) ||
        [...mapping.values()].some(
          (id) => !skeleton.bones.some((b) => b.id === id),
        )
      )
        throw Error(
          'ANIMATION_REBIND_MAPPING: expected complete one-to-one mapping to target bones',
        );
      skin.skeletonId = skeleton.id;
      skin.bindings = skin.bindings.map((b) => ({
        ...b,
        boneId: mapping.get(b.boneId)!,
      }));
      skin.vertices = skin.vertices.map((v) => ({
        ...v,
        influences: v.influences.map((i) => ({
          ...i,
          boneId: mapping.get(i.boneId)!,
        })),
      }));
    }
    const world = animationWorldMatrices(skeleton.bones);
    skin.bindings = skin.bindings.map((binding) => {
      const matrix = world.get(binding.boneId);
      if (!matrix)
        throw Error(
          'ANIMATION_REBIND_TARGET: binding bone missing ' + binding.boneId,
        );
      const inverse = invertAnimationMatrix(matrix);
      return {
        ...binding,
        inverseBindMatrix:
          skin.bindingMode === 'mesh-to-joint'
            ? multiplyAnimationMatrices(inverse, skin.bindMatrix)
            : inverse,
      };
    });
  }
  return parseAnimationSource(JSON.stringify(draft));
}
