import { createModelOperationPreview } from './model-commands.ts';
import { modelPartTransforms, multiplyModelMatrices } from './model-geometry.ts';
import { parseModelRecipe } from './model-recipe.ts';
import { type ModelPart, type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Selected descendants follow their selected ancestor, never receive the transform twice. */
export function modelSelectionRoots(
  recipe: ModelRecipe,
  ids: readonly string[],
): string[] {
  const selected = new Set(ids);
  if (
    !selected.size ||
    [...selected].some((id) => !recipe.parts.some((part) => part.id === id))
  )
    throw new ModelDocumentError(
      'MODEL_PART_MISSING',
      '/partIds',
      'Select existing authored model parts.',
    );
  const parents = new Map(recipe.parts.map((part) => [part.id, part.parentId]));
  return [...selected].filter((id) => {
    let parent = parents.get(id);
    while (parent) {
      if (selected.has(parent)) return false;
      parent = parents.get(parent);
    }
    return true;
  });
}

export type ModelTransformMode = 'move' | 'rotate' | 'scale';
export type ModelTransformAxis = 'x' | 'y' | 'z';
export function inverseModelMatrix(m: number[]): number[] {
  const [a, d, g, , b, e, h, , c, f, i] = m;
  const determinant =
    a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!Number.isFinite(determinant) || determinant === 0)
    throw new ModelDocumentError(
      'MODEL_TRANSFORM_SINGULAR',
      '',
      'Transform cannot be inverted.',
    );
  const inverse = [
    (e * i - f * h) / determinant,
    (f * g - d * i) / determinant,
    (d * h - e * g) / determinant,
    0,
    (c * h - b * i) / determinant,
    (a * i - c * g) / determinant,
    (b * g - a * h) / determinant,
    0,
    (b * f - c * e) / determinant,
    (c * d - a * f) / determinant,
    (a * e - b * d) / determinant,
    0,
    0,
    0,
    0,
    1,
  ];
  for (let axis = 0; axis < 3; axis++)
    inverse[12 + axis] = -(
      inverse[axis] * m[12] +
      inverse[4 + axis] * m[13] +
      inverse[8 + axis] * m[14]
    );
  if (!inverse.every(Number.isFinite))
    throw new ModelDocumentError(
      'MODEL_TRANSFORM_SINGULAR',
      '',
      'Transform inverse is numerically unstable.',
    );
  return inverse;
}

/** A gesture always derives from its start. No tessellation or file IO during preview.
 * Returned operations must still go through the normal validated draft/registry commit. */
export function createModelTransformPreview(
  source: string,
  partId: string | readonly string[],
) {
  const recipe = parseModelRecipe(source);
  const previewOperations = createModelOperationPreview(source);
  const rootIds = modelSelectionRoots(
    recipe,
    typeof partId === 'string' ? [partId] : partId,
  );
  const parts = rootIds.map((id) =>
    recipe.parts.find((part) => part.id === id)!,
  );
  const anchor = parts.at(-1)!;
  const before = modelPartTransforms(recipe);
  const inverses = new Map(
    [...before].map(([id, matrix]) => [id, inverseModelMatrix(matrix)]),
  );
  return (
    mode: ModelTransformMode,
    axis: ModelTransformAxis,
    amount: number,
  ) => {
    if (
      !['move', 'rotate', 'scale'].includes(mode) ||
      !['x', 'y', 'z'].includes(axis) ||
      !Number.isFinite(amount) ||
      (mode === 'scale' && amount <= 0)
    )
      throw new ModelDocumentError(
        'MODEL_TRANSFORM_ARGUMENT',
        '',
        'Invalid transform mode, axis or amount.',
      );
    const index = { x: 0, y: 1, z: 2 }[axis];
    const operations = parts.map((part) => {
      const transform: ModelPart['transform'] = structuredClone(part.transform);
      if (mode === 'rotate') {
        const q = transform.rotation;
        const half = ((amount % 360) * Math.PI) / 360;
        const r = [0, 0, 0, Math.cos(half)];
        r[index] = Math.sin(half);
        // Post-multiply: rotation about the part's own local axis.
        const next = [
          q[3] * r[0] + q[0] * r[3] + q[1] * r[2] - q[2] * r[1],
          q[3] * r[1] - q[0] * r[2] + q[1] * r[3] + q[2] * r[0],
          q[3] * r[2] + q[0] * r[1] - q[1] * r[0] + q[2] * r[3],
          q[3] * r[3] - q[0] * r[0] - q[1] * r[1] - q[2] * r[2],
        ];
        const length = Math.hypot(...next);
        transform.rotation = next.map((value) => value / length) as typeof q;
      } else if (mode === 'move' && parts.length > 1) {
        // Use the active root's parent-space axis for a common world displacement.
        const anchorParent = anchor.parentId
          ? before.get(anchor.parentId)!
          : null;
        const world = [0, 1, 2].map(
          (i) =>
            (anchorParent ? anchorParent[index * 4 + i] : Number(i === index)) *
            amount,
        );
        const inverseParent = part.parentId
          ? inverses.get(part.parentId)!
          : null;
        for (let axisIndex = 0; axisIndex < 3; axisIndex++) {
          const offset = inverseParent
            ? world.reduce(
                (sum, v, i) => sum + v * inverseParent[i * 4 + axisIndex],
                0,
              )
            : world[axisIndex];
          if (offset === 0) continue;
          const original = transform.translation[axisIndex];
          transform.translation[axisIndex] =
            typeof original === 'number'
              ? original + offset
              : { op: 'add', left: original, right: offset };
        }
      } else {
        const property = mode === 'move' ? 'translation' : 'scale';
        const original = transform[property][index];
        transform[property][index] =
          typeof original === 'number'
            ? mode === 'move'
              ? original + amount
              : original * amount
            : {
                op: mode === 'move' ? 'add' : 'multiply',
                left: original,
                right: amount,
              };
      }
      return { kind: 'part.update', partId: part.id, patch: { transform } };
    });
    const after = modelPartTransforms(previewOperations(operations));
    const matrices = Object.create(null) as Record<string, number[]>;
    for (const [id, matrix] of after) {
      if (matrix.every((value, index) => value === before.get(id)![index]))
        continue;
      const delta = multiplyModelMatrices(matrix, inverses.get(id)!);
      if (!delta.every(Number.isFinite))
        throw new ModelDocumentError(
          'MODEL_TRANSFORM_SINGULAR',
          '',
          'Preview transform is numerically unstable.',
        );
      matrices[id] = delta;
    }
    return { operations, matrices };
  };
}
