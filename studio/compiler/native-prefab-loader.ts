import { ProjectError } from '../contracts/project.ts';
import type { PrefabDocument } from '../contracts/scene-documents.ts';

const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const id = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 256 &&
  /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value);
const fail = (): never => {
  throw new ProjectError(
    'NATIVE_PREFAB_INVALID',
    'Invalid prefab identity, fields, hierarchy or component data.',
  );
};

/** Shared cold-path source admission for authoring and project preparation. */
export function parseNativePrefab(
  source: string,
  metadata = false,
): PrefabDocument {
  if (Buffer.byteLength(source) > MAX_SOURCE_BYTES)
    throw new ProjectError(
      'NATIVE_PREFAB_LIMIT',
      'Prefab source exceeds 8MiB.',
    );
  let prefab: PrefabDocument;
  try {
    prefab = JSON.parse(source) as PrefabDocument;
  } catch {
    return fail();
  }
  if (
    !prefab ||
    prefab.schemaVersion !== '2.0.0-alpha.1' ||
    !id(prefab.id) ||
    !Array.isArray(prefab.objects) ||
    !prefab.objects.length ||
    prefab.objects.length > 256 ||
    !Array.isArray(prefab.rootObjectIds) ||
    Object.keys(prefab).some(
      (k) =>
        !['schemaVersion', 'id', 'name', 'objects', 'rootObjectIds'].includes(
          k,
        ),
    )
  )
    fail();
  const parents = new Map<string, string | null>();
  for (const object of prefab.objects) {
    if (
      !object ||
      !id(object.id) ||
      parents.has(object.id) ||
      !Array.isArray(object.components) ||
      object.components.length > 256 ||
      typeof object.name !== 'string' ||
      object.name.length < 1 ||
      object.name.length > 120 ||
      !Number.isSafeInteger(object.order) ||
      object.order < 0 ||
      typeof object.enabled !== 'boolean' ||
      (object.parentId !== null && !id(object.parentId)) ||
      (object.visible !== undefined && typeof object.visible !== 'boolean') ||
      (object.locked !== undefined && typeof object.locked !== 'boolean') ||
      Object.keys(object).some(
        (k) =>
          ![
            'id',
            'name',
            'enabled',
            'visible',
            'locked',
            'parentId',
            'order',
            'components',
            'prefab',
          ].includes(k),
      )
    )
      fail();
    parents.set(object.id, object.parentId);
    if (
      !metadata &&
      (object.parentId !== null ||
        object.enabled !== true ||
        object.visible === false)
    )
      throw new ProjectError(
        'NATIVE_PREFAB_SEMANTICS_UNSUPPORTED',
        'Hierarchy, disabled and hidden prefab objects require their native metadata adapter.',
      );
    const components = new Set<string>();
    for (const c of object.components) {
      if (
        !c ||
        !id(c.id) ||
        !id(c.type) ||
        components.has(c.id) ||
        !c.data ||
        typeof c.data !== 'object' ||
        Array.isArray(c.data) ||
        typeof c.enabled !== 'boolean' ||
        Object.keys(c).some(
          (k) => !['id', 'type', 'enabled', 'data'].includes(k),
        )
      )
        fail();
      components.add(c.id);
      if (!c.enabled && !metadata)
        throw new ProjectError(
          'NATIVE_PREFAB_SEMANTICS_UNSUPPORTED',
          'Disabled prefab component.',
        );
    }
  }
  const roots = new Set(
    prefab.objects.filter((o) => o.parentId === null).map((o) => o.id),
  );
  if (
    !roots.size ||
    prefab.rootObjectIds.length !== roots.size ||
    new Set(prefab.rootObjectIds).size !== roots.size ||
    prefab.rootObjectIds.some((root) => !roots.has(root))
  )
    fail();
  const done = new Set<string>();
  for (const object of prefab.objects) {
    const chain = new Set<string>();
    let current: string | null = object.id;
    while (current !== null && !done.has(current)) {
      if (!parents.has(current) || chain.has(current)) fail();
      chain.add(current);
      current = parents.get(current)!;
    }
    for (const entry of chain) done.add(entry);
  }
  return prefab;
}

/** Prefab source is read only during project preparation; native code receives typed data. */
export function compileNativePrefabs(
  paths: unknown,
  read: (path: string, limit: number) => string,
  metadata = false,
  onPrefab?: (prefab: PrefabDocument, path: string) => void,
) {
  if (
    !Array.isArray(paths) ||
    paths.length > 256 ||
    paths.some((p) => typeof p !== 'string') ||
    new Set(paths).size !== paths.length
  )
    throw new ProjectError(
      'NATIVE_PREFAB_INVALID',
      'Expected at most 256 unique prefab source paths.',
    );
  const catalog: Record<string, unknown> = Object.create(null);
  let bytes = 0;
  for (const path of paths as string[]) {
    const source = read(path, MAX_SOURCE_BYTES);
    bytes += Buffer.byteLength(source);
    if (bytes > MAX_SOURCE_BYTES)
      throw new ProjectError(
        'NATIVE_PREFAB_LIMIT',
        'Total prefab source exceeds 8MiB.',
      );
    const prefab = parseNativePrefab(source, metadata);
    if (Object.hasOwn(catalog, prefab.id)) fail();
    const objects = prefab.objects.map((object) => {
      const components: Record<string, unknown> = Object.create(null);
      for (const c of object.components)
        components[c.id] = {
          component_type: c.type,
          ...(c.enabled ? {} : { enabled: false }),
          value: c.data,
        };
      return {
        id: object.id,
        components,
        ...(metadata
          ? {
              state: {
                name: object.name,
                parent: object.parentId,
                enabled: object.enabled,
                visible: object.visible !== false,
                order: object.order,
              },
            }
          : {}),
      };
    });
    catalog[prefab.id] = { root: prefab.rootObjectIds[0], objects };
    onPrefab?.(prefab, path);
  }
  return catalog;
}
