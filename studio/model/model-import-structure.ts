import type { ImportedDocument } from './model-import-overrides.ts';
import { composeModelMatrix, multiplyModelMatrices } from './model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_OVERRIDE_INVALID',
    '/overrides',
    message,
  );
}
function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    fail('Unexpected structural operation fields.');
  return value as Record<string, unknown>;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096)
    fail('Expected a bounded nonempty name.');
  return value as string;
}
function freshId(value: unknown, used: Set<string>): string {
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    !/^part:[a-z0-9][a-z0-9_./-]*$/u.test(value) ||
    used.has(value)
  )
    fail('Expected a fresh semantic part identity.');
  used.add(value as string);
  return value as string;
}

/** Locally authored groups/copies are replayed, never reconciled as external nodes. */
export function importedSourceEditIds(
  operations: Record<string, unknown>[],
  sourceIds: string[],
) {
  const known = new Set(sourceIds),
    referenced = new Set<string>();
  const add = (id: unknown) => {
    if (typeof id === 'string' && known.has(id)) referenced.add(id);
  };
  for (const operation of operations) {
    add(operation.id);
    if (operation.kind === 'node.duplicate') {
      const value = record(operation.value, ['name', 'ids']);
      if (Array.isArray(value.ids))
        for (const entry of value.ids)
          add(record(entry, ['sourceId', 'id']).sourceId);
    } else if (operation.kind === 'node.add-parametric') {
      const value = record(operation.value, [
        'name',
        'parentId',
        'materialId',
        'geometry',
        'parameters',
      ]);
      add(value.parentId);
      add(value.materialId);
    } else if (operation.kind === 'node.group') {
      const value = record(operation.value, ['name', 'children']);
      if (Array.isArray(value.children)) value.children.forEach(add);
    }
  }
  return [...referenced];
}

/** Called only on the disposable clone. Geometry is immutable and shared by instances. */
export function applyImportStructure(
  document: ImportedDocument,
  operation: Record<string, unknown>,
) {
  const nodes = document.nodes;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const childrenByParent = new Map<string, string[]>();
  for (const node of nodes)
    if (node.parentId) {
      const siblings = childrenByParent.get(node.parentId) ?? [];
      siblings.push(node.id);
      childrenByParent.set(node.parentId, siblings);
    }
  const used = new Set([
    ...byId.keys(),
    ...document.meshes.map((mesh) => mesh.partId),
  ]);
  const descendants = (id: string) => {
    if (!byId.has(id)) fail('Unknown source part.');
    const selected = new Set([id]);
    const pending = [id];
    while (pending.length) {
      for (const child of childrenByParent.get(pending.pop()!) ?? []) {
        if (selected.has(child)) continue;
        selected.add(child);
        pending.push(child);
      }
    }
    return selected;
  };
  if (operation.kind === 'node.delete') {
    const selected = descendants(operation.id as string);
    document.nodes = nodes.filter((node) => !selected.has(node.id));
    document.meshes = document.meshes.filter(
      (mesh) => !selected.has(mesh.nodeId),
    );
  } else if (operation.kind === 'node.duplicate') {
    const value = record(operation.value, ['name', 'ids']);
    const rootName = name(value.name);
    const selected = descendants(operation.id as string);
    if (!Array.isArray(value.ids) || value.ids.length !== selected.size)
      fail('Supply one stable identity for every source node in the subtree.');
    const mapping = new Map<string, string>();
    for (const entry of value.ids as unknown[]) {
      const pair = record(entry, ['sourceId', 'id']);
      if (
        typeof pair.sourceId !== 'string' ||
        !selected.has(pair.sourceId) ||
        mapping.has(pair.sourceId)
      )
        fail('Duplicate mapping must cover the exact semantic subtree.');
      mapping.set(pair.sourceId as string, freshId(pair.id, used));
    }
    const meshes = document.meshes.filter((mesh) => selected.has(mesh.nodeId));
    if (
      nodes.length + selected.size > 4096 ||
      document.meshes.length + meshes.length > 250 ||
      [...document.meshes, ...meshes].reduce(
        (sum, mesh) => sum + mesh.geometry.indices.length / 3,
        0,
      ) > 100000
    )
      fail('Duplicated model exceeds node or geometry budget.');
    for (const mesh of meshes)
      if (!mapping.has(mesh.partId))
        fail('Mesh identity is missing from the subtree mapping.');
    document.nodes.push(
      ...nodes
        .filter((node) => selected.has(node.id))
        .map((node) => ({
          ...node,
          id: mapping.get(node.id)!,
          name: node.id === operation.id ? rootName : node.name,
          parentId: node.parentId
            ? (mapping.get(node.parentId) ?? node.parentId)
            : null,
          localMatrix: [...node.localMatrix],
          worldMatrix: [...node.worldMatrix],
        })),
    );
    document.meshes.push(
      ...meshes.map((mesh) => ({
        ...mesh,
        partId: mapping.get(mesh.partId)!,
        nodeId: mapping.get(mesh.nodeId)!,
        parentId: mesh.parentId
          ? (mapping.get(mesh.parentId) ?? mesh.parentId)
          : null,
      })),
    );
  } else if (operation.kind === 'node.group') {
    const value = record(operation.value, ['name', 'children']);
    const groupName = name(value.name);
    const groupId = freshId(operation.id, used);
    if (
      !Array.isArray(value.children) ||
      !value.children.length ||
      value.children.length > 250 ||
      new Set(value.children).size !== value.children.length ||
      nodes.length >= 4096
    )
      fail('Expected bounded distinct group members.');
    const children = value.children as unknown[];
    for (const child of children) {
      if (typeof child !== 'string' || !byId.has(child))
        fail('Unknown group member.');
      const subtree = descendants(child as string);
      if (
        children.some(
          (other) => other !== child && subtree.has(other as string),
        )
      )
        fail(
          'Select disjoint subtrees, not both an ancestor and its descendant.',
        );
    }
    const cache = new Map<string, number[]>();
    const visiting = new Set<string>();
    const world = (id: string, depth = 0): number[] => {
      if (cache.has(id)) return cache.get(id)!;
      const node = byId.get(id);
      if (!node || depth > 128 || visiting.has(id))
        return fail('Invalid imported hierarchy.');
      visiting.add(id);
      const result = node.parentId
        ? multiplyModelMatrices(
            world(node.parentId, depth + 1),
            node.localMatrix,
          )
        : [...node.localMatrix];
      visiting.delete(id);
      cache.set(id, result);
      return result;
    };
    // Capture all worlds before reparenting any member, including edited parents.
    const worlds = children.map((child) => world(child as string));
    const identity = composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
    document.nodes.push({
      id: groupId,
      name: groupName,
      parentId: null,
      localMatrix: identity,
      worldMatrix: [...identity],
    });
    children.forEach((child, index) => {
      const node = byId.get(child as string)!;
      node.parentId = groupId;
      node.localMatrix = worlds[index];
    });
    for (const mesh of document.meshes)
      if (children.includes(mesh.nodeId)) mesh.parentId = groupId;
  } else fail('Unknown structural operation.');
}
