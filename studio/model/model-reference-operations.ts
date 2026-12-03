import { applyModelOperations } from './model-commands.ts';
import { createScalarResolver, parseModelRecipe } from './model-recipe.ts';
import { type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export type ModelReferenceOwner = {
  kind: 'part' | 'parameter';
  id: string;
  name: string;
};

/** One traversal, keyed by semantic identity; no renderer or mesh handles. */
export function describeModelReferences(recipe: ModelRecipe) {
  const parameters = new Map<string, ModelReferenceOwner[]>();
  const materials = new Map<string, ModelReferenceOwner[]>();
  const add = (
    map: Map<string, ModelReferenceOwner[]>,
    id: string,
    owner: ModelReferenceOwner,
  ) => {
    const owners = map.get(id) ?? [];
    if (
      !owners.some((item) => item.kind === owner.kind && item.id === owner.id)
    )
      owners.push(owner);
    map.set(id, owners);
  };
  const visit = (value: unknown, owner: ModelReferenceOwner) => {
    if (!value || typeof value !== 'object') return;
    if ('parameter' in value && typeof value.parameter === 'string')
      add(parameters, value.parameter, owner);
    else for (const child of Object.values(value)) visit(child, owner);
  };
  for (const parameter of recipe.parameters)
    visit(parameter.value, {
      kind: 'parameter',
      id: parameter.id,
      name: parameter.id,
    });
  for (const part of recipe.parts) {
    const owner: ModelReferenceOwner = {
      kind: 'part',
      id: part.id,
      name: part.name,
    };
    visit(part, owner);
    add(materials, part.materialId, owner);
  }
  return { parameters, materials };
}

/** Propose normal shared operations only. Callers still owe geometry validation,
 * source-revision checks, authorization, audit and durable commit. */
export function parameterRemovalOperations(
  source: string,
  parameterId: string,
  preserveValues: boolean,
): unknown[] {
  const recipe = parseModelRecipe(source);
  if (!recipe.parameters.some((item) => item.id === parameterId))
    throw new ModelDocumentError(
      'MODEL_PARAMETER_MISSING',
      '/parameterId',
      parameterId,
    );
  const references =
    describeModelReferences(recipe).parameters.get(parameterId) ?? [];
  if (references.length && !preserveValues)
    throw new ModelDocumentError(
      'MODEL_PARAMETER_IN_USE',
      '/parameterId',
      '参数仍被引用；需明确选择保留当前求值后删除。',
    );
  const value = createScalarResolver(recipe)(
    { parameter: parameterId },
    '/parameterId',
  );
  const replace = (input: unknown): unknown => {
    if (!input || typeof input !== 'object') return input;
    if ('parameter' in input && input.parameter === parameterId) return value;
    if (Array.isArray(input)) return input.map(replace);
    return Object.fromEntries(
      Object.entries(input).map(([key, child]) => [key, replace(child)]),
    );
  };
  const operations: unknown[] = [];
  for (const owner of references) {
    if (owner.kind === 'parameter') {
      const parameter = recipe.parameters.find((item) => item.id === owner.id)!;
      operations.push({
        kind: 'parameter.set',
        parameterId: owner.id,
        value: replace(parameter.value),
      });
    } else {
      const part = recipe.parts.find((item) => item.id === owner.id)!;
      operations.push({
        kind: 'part.update',
        partId: owner.id,
        patch: {
          geometry: replace(part.geometry),
          transform: replace(part.transform),
          ...(part.array ? { array: replace(part.array) } : {}),
        },
      });
    }
  }
  operations.push({ kind: 'parameter.remove', parameterId });
  // Enforce the same batch budget and final reference validity; never split a
  // large deletion into partially committed batches.
  applyModelOperations(source, operations);
  return operations;
}

export function materialRemovalOperations(
  source: string,
  materialId: string,
  replacementId?: string,
): unknown[] {
  const recipe = parseModelRecipe(source);
  if (!recipe.materials.some((item) => item.id === materialId))
    throw new ModelDocumentError(
      'MODEL_MATERIAL_MISSING',
      '/materialId',
      materialId,
    );
  if (recipe.materials.length === 1)
    throw new ModelDocumentError(
      'MODEL_MATERIAL_REQUIRED',
      '/materialId',
      '模型至少保留一个材质槽。',
    );
  const references =
    describeModelReferences(recipe).materials.get(materialId) ?? [];
  if (
    replacementId !== undefined &&
    (replacementId === materialId ||
      !recipe.materials.some((item) => item.id === replacementId))
  )
    throw new ModelDocumentError(
      'MODEL_MATERIAL_REPLACEMENT',
      '/replacementId',
      '请选择另一个已有材质槽。',
    );
  if (references.length && !replacementId)
    throw new ModelDocumentError(
      'MODEL_MATERIAL_IN_USE',
      '/replacementId',
      '材质仍被引用；请明确选择替代材质。',
    );
  const operations: unknown[] = references.map((owner) => ({
    kind: 'part.update',
    partId: owner.id,
    patch: { materialId: replacementId },
  }));
  operations.push({ kind: 'material.remove', materialId });
  applyModelOperations(source, operations);
  return operations;
}
