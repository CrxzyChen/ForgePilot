import type { MaterialAlpha } from '../contracts/material-source.ts';
import type { planGltfImport } from './model-gltf-import-plan.ts';
import { composeModelMatrix, multiplyModelMatrices } from './model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { applyImportStructure } from './model-import-structure.ts';
import { applyImportParametric } from './model-import-parametric.ts';
import { validateMaterialEmissive } from './material-emissive.ts';
import { validateMaterialPbr } from './material-pbr.ts';
import { validateMaterialAlpha } from './material-alpha.ts';
import type { Geometry, ModelRecipe } from './model-types.ts';
import {
  applyImportTexture,
  type ImportTextureBindings,
} from './model-import-texture.ts';

type ImportedBaseDocument = NonNullable<
  ReturnType<typeof planGltfImport>['document']
>;
export type ImportedDocument = Omit<ImportedBaseDocument, 'nodes'> & {
  nodes: (ImportedBaseDocument['nodes'][number] & {
    localParametric?: {
      geometry: Geometry;
      parameters: ModelRecipe['parameters'];
    };
  })[];
};

/** Apply bounded declarative overlays to derived data, never to original model bytes. */
export function applyImportOverrides(
  source: ImportedDocument,
  operations: unknown,
  textureBindings: ImportTextureBindings = new Map(),
): ImportedDocument {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_OVERRIDE_INVALID',
      '/overrides',
      message,
    );
  };
  if (!Array.isArray(operations) || operations.length > 1024)
    return fail('Expected at most 1024 override operations.');
  const document = structuredClone(source);
  const vector = (value: unknown, length: number): number[] => {
    if (
      !Array.isArray(value) ||
      value.length !== length ||
      value.some((item) => typeof item !== 'number' || !Number.isFinite(item))
    )
      return fail('Expected finite vector components.');
    return value;
  };
  for (const input of operations) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      fail('Expected an override object.');
    const operation = input as Record<string, unknown>;
    if (typeof operation.id !== 'string' || typeof operation.kind !== 'string')
      fail('Expected semantic target and operation kind.');
    const kind = operation.kind as string;
    const expected =
      kind === 'node.transform'
        ? ['kind', 'id', 'translation', 'rotation', 'scale']
        : kind === 'node.delete'
          ? ['kind', 'id']
          : kind === 'material.texture' && Object.hasOwn(operation, 'channel')
            ? ['kind', 'id', 'value', 'channel']
            : ['kind', 'id', 'value'];
    if (
      Object.keys(operation).length !== expected.length ||
      Object.keys(operation).some((key) => !expected.includes(key))
    )
      fail('Unexpected or missing override fields.');
    if (
      kind === 'node.duplicate' ||
      kind === 'node.delete' ||
      kind === 'node.group'
    ) {
      applyImportStructure(document, operation);
    } else if (kind === 'node.add-parametric' || kind === 'node.geometry') {
      applyImportParametric(document, operation);
    } else if (kind === 'node.rename' || kind === 'material.rename') {
      if (
        typeof operation.value !== 'string' ||
        !operation.value.trim() ||
        operation.value.length > 4096
      )
        fail('Expected a nonempty bounded name.');
      const target =
        kind === 'node.rename'
          ? document.nodes.find((node) => node.id === operation.id)
          : document.materials.find((material) => material.id === operation.id);
      if (!target) fail('Unknown semantic target.');
      target!.name = operation.value as string;
    } else if (kind === 'node.transform') {
      const target = document.nodes.find((node) => node.id === operation.id);
      if (!target)
        fail('Unknown transform node; no implicit geometry splitting.');
      const translation = vector(operation.translation, 3),
        rotation = vector(operation.rotation, 4),
        scale = vector(operation.scale, 3);
      if (
        Math.abs(Math.hypot(...rotation) - 1) > 1e-6 ||
        scale.some((value) => value === 0 || Math.abs(value) > 1e6) ||
        translation.some((value) => Math.abs(value) > 1e9)
      )
        fail(
          'Expected normalized rotation, nonzero bounded signed scale and bounded translation.',
        );
      target!.localMatrix = composeModelMatrix(translation, rotation, scale);
    } else if (kind === 'material.alpha') {
      const target = document.materials.find(
        (material) => material.id === operation.id,
      );
      if (!target) fail('Unknown material.');
      const value = operation.value;
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        !Object.hasOwn(value, 'alphaMode') ||
        Object.keys(value).some(
          (key) => !['alphaMode', 'alphaCutoff'].includes(key),
        )
      )
        fail('Expected alphaMode and optional MASK alphaCutoff.');
      const alpha = value as MaterialAlpha;
      validateMaterialAlpha(
        { ...alpha, outline: target!.outline },
        '/material',
      );
      if (!['OPAQUE', 'MASK', 'BLEND'].includes(alpha.alphaMode ?? ''))
        fail('Expected an explicit alphaMode.');
      target!.alphaMode = alpha.alphaMode!;
      delete target!.alphaCutoff;
      if (alpha.alphaMode === 'MASK')
        target!.alphaCutoff = alpha.alphaCutoff ?? 0.5;
    } else if (kind === 'material.texture') {
      applyImportTexture(document, operation, textureBindings);
    } else if (kind === 'material.normal-scale') {
      const target = document.materials.find(
        (material) => material.id === operation.id,
      );
      if (!target?.normalTexture)
        fail('Normal strength requires an assigned normal texture.');
      if (
        typeof operation.value !== 'number' ||
        !Number.isFinite(operation.value) ||
        operation.value < 0 ||
        operation.value > 4
      )
        fail('Normal strength must be finite and between 0 and 4.');
      target!.normalTexture!.scale = operation.value as number;
    } else if (kind === 'material.occlusion-strength') {
      const target = document.materials.find(
        (material) => material.id === operation.id,
      );
      if (!target?.occlusionTexture)
        fail('AO strength requires an assigned occlusion texture.');
      if (
        typeof operation.value !== 'number' ||
        !Number.isFinite(operation.value) ||
        operation.value < 0 ||
        operation.value > 1
      )
        fail('AO strength must be finite and between 0 and 1.');
      target!.occlusionTexture!.strength = operation.value as number;
    } else if (kind === 'material.emissive') {
      const target = document.materials.find(
        (material) => material.id === operation.id,
      );
      if (!target) fail('Unknown material identity.');
      validateMaterialEmissive(operation.value);
      target!.emissiveFactor = [...operation.value];
    } else if (kind === 'material.pbr') {
      const target = document.materials.find(
        (material) => material.id === operation.id,
      );
      if (!target) fail('Unknown material identity.');
      if (operation.value === null) {
        delete target!.pbr;
        delete target!.metallicRoughnessTexture;
        target!.metallicFactor = 0;
        target!.roughnessFactor = 1;
      } else {
        validateMaterialPbr(operation.value);
        delete target!.toon;
        target!.pbr = { ...operation.value };
        target!.metallicFactor = operation.value.metallic;
        target!.roughnessFactor = operation.value.roughness;
      }
    } else if (kind === 'material.color') {
      const target = document.materials.find(
        (material) => material.id === operation.id,
      );
      if (!target) fail('Unknown material identity.');
      const color = vector(operation.value, 4);
      if (
        color.some((value) => value < 0 || value > 1) ||
        (!['MASK', 'BLEND'].includes(target!.alphaMode) && color[3] !== 1)
      )
        fail(
          'Expected colors in [0,1]; non-unit alpha requires MASK or BLEND.',
        );
      target!.baseColor = color;
    } else fail('Unsupported imported-model override operation.');
  }
  const done = new Set<string>(),
    visiting = new Set<string>();
  const updateWorld = (
    node: ImportedDocument['nodes'][number],
    depth: number,
  ): number[] => {
    if (done.has(node.id)) return node.worldMatrix;
    if (depth > 128 || visiting.has(node.id))
      return fail('Invalid imported hierarchy.');
    visiting.add(node.id);
    if (node.parentId === null) node.worldMatrix = [...node.localMatrix];
    else {
      const parent = document.nodes.find((entry) => entry.id === node.parentId);
      if (!parent) return fail('Missing imported parent.');
      node.worldMatrix = multiplyModelMatrices(
        updateWorld(parent, depth + 1),
        node.localMatrix,
      );
    }
    if (node.worldMatrix.some((value) => !Number.isFinite(value)))
      fail('World transform overflow.');
    visiting.delete(node.id);
    done.add(node.id);
    return node.worldMatrix;
  };
  for (const node of document.nodes) updateWorld(node, 0);
  return document;
}
