import { ProjectError } from '../contracts/project.ts';
import { REFLECTION_PROBES_LIMITS } from '../contracts/native-reflection-probes.ts';
import { LIGHT_PROBES_LIMITS } from '../contracts/native-light-probes.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { groupNativeResourceReferences, type NativeResourceCostObserver } from './native-resource-cost.ts';

export const NATIVE_RESOURCE_LIMITS = {
  entries: 1024,
  catalogBytes: 1024 * 1024,
  fileBytes: 64 * 1024 * 1024,
  totalBytes: 256 * 1024 * 1024,
} as const;

const resourceProjectVersions = new Set([
  'game-project/6', 'game-project/7', 'game-project/8',
  'game-project/9', 'game-project/10',
]);

/** The same explicit manifest versions govern compiler and snapshot catalogs. */
export function isNativeResourceProjectVersion(value: unknown): value is string {
  return typeof value === 'string' && resourceProjectVersions.has(value);
}

/** Validate bounded catalog metadata only; never implies content admission. */
export function readNativeResourceCatalog(
  path: unknown,
  version: unknown,
  read: (path: string, limit: number) => string,
): RuntimeAssetReference[] {
  if (path === undefined) return [];
  const fail = (code: string, detail: string): never => {
    throw new ProjectError(code, detail);
  };
  if (!isNativeResourceProjectVersion(version))
    fail(
      'NATIVE_RESOURCE_VERSION',
      'Resource catalogs require an explicitly supported project /6 through /10.',
    );
  const validPath = (p: unknown): p is string =>
    typeof p === 'string' &&
    p.length > 0 &&
    p.length <= 1024 &&
    !/[\\:]/u.test(p) &&
    !/\p{Cc}/u.test(p) &&
    p.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
  if (!validPath(path)) fail('NATIVE_RESOURCE_PATH', 'Invalid catalog path.');
  const catalog = JSON.parse(
    read(path as string, NATIVE_RESOURCE_LIMITS.catalogBytes),
  );
  if (
    !catalog ||
    typeof catalog !== 'object' ||
    Array.isArray(catalog) ||
    ![
      'native-resource-catalog/1',
      'native-resource-catalog/2',
      'native-resource-catalog/3',
      'native-resource-catalog/4',
      'native-resource-catalog/5',
    ].includes(catalog.version) ||
    Object.keys(catalog).some((k) => !['version', 'resources'].includes(k)) ||
    !Array.isArray(catalog.resources) ||
    catalog.resources.length > NATIVE_RESOURCE_LIMITS.entries
  )
    fail('NATIVE_RESOURCE_CATALOG', 'Invalid or oversized resource catalog.');
  if (['native-resource-catalog/4', 'native-resource-catalog/5'].includes(catalog.version) && version !== 'game-project/10')
    fail('NATIVE_RESOURCE_VERSION', 'Resource catalog /4 or /5 requires explicit project /10.');
  if (
    version === 'game-project/6' &&
    !['native-resource-catalog/2', 'native-resource-catalog/3'].includes(
      catalog.version,
    )
  )
    fail(
      'NATIVE_RESOURCE_VERSION',
      '2D resources require explicit catalog /2 or /3.',
    );
  const ids = new Set<string>();
  const hash = (v: unknown): v is string =>
    typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
  return catalog.resources.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      fail('NATIVE_RESOURCE_ENTRY', 'Expected resource record.');
    const r = entry as Record<string, unknown>;
    if (
      Object.keys(r).some(
        (k) =>
          !['id', 'kind', 'sourceHash', 'derivedHash', 'projectPath'].includes(
            k,
          ),
      ) ||
      typeof r.id !== 'string' ||
      r.id.length > 256 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(r.id) ||
      ids.has(r.id) ||
      !validPath(r.projectPath) ||
      !(r.kind === 'mesh'
        ? /\.(obj|glb)$/iu.test(r.projectPath)
        : (['native-resource-catalog/2', 'native-resource-catalog/3', 'native-resource-catalog/4', 'native-resource-catalog/5'].includes(
            catalog.version,
          ) &&
            r.kind === 'audio' &&
            /\.wav$/iu.test(r.projectPath)) ||
          (['native-resource-catalog/3','native-resource-catalog/4','native-resource-catalog/5'].includes(catalog.version) &&
            r.kind === 'image' &&
            /\.(png|jpe?g)$/iu.test(r.projectPath)) ||
          (['native-resource-catalog/4','native-resource-catalog/5'].includes(catalog.version) && r.kind === 'light-probes' && r.projectPath.endsWith('.light-probes.json')) ||
          (catalog.version === 'native-resource-catalog/5' && r.kind === 'reflection-probes' && r.projectPath.endsWith('.reflection-probes.json'))) ||
      (['light-probes','reflection-probes'].includes(String(r.kind)) && Object.hasOwn(r, 'derivedHash')) ||
      !hash(r.sourceHash) ||
      (r.derivedHash !== undefined && !hash(r.derivedHash))
    )
      fail(
        'NATIVE_RESOURCE_ENTRY',
        'Invalid identity, format, hash or duplicate ID.',
      );
    ids.add(r.id as string);
    return { ...r } as RuntimeAssetReference;
  });
}

/** Full project admission retains hashes, never resource bytes. */
export function prepareNativeResources(
  path: unknown,
  version: unknown,
  read: (path: string, limit: number) => string,
  fingerprint: (path: string, limit: number) => { hash: string; bytes: number },
  resourceCost?: NativeResourceCostObserver,
  catalogLimit: number = NATIVE_RESOURCE_LIMITS.totalBytes,
): RuntimeAssetReference[] {
  const resources = readNativeResourceCatalog(path, version, read);
  const groups = resourceCost ? groupNativeResourceReferences(resources) : undefined;
  const observed = new Map<string, { hash: string; bytes: number }>();
  let total = 0;
  for (const r of resources) {
    const resourcePath = r.projectPath;
    let content = observed.get(resourcePath);
    if (!content) {
      const limit = Math.min(r.kind === 'reflection-probes' ? REFLECTION_PROBES_LIMITS.fileBytes : r.kind === 'light-probes' ? LIGHT_PROBES_LIMITS.fileBytes : NATIVE_RESOURCE_LIMITS.fileBytes, catalogLimit - total);
      content = resourceCost
        ? resourceCost.measure(groups!.get(resourcePath)!, 'catalog-fingerprint', () => fingerprint(resourcePath, limit))
        : fingerprint(resourcePath, limit);
      total += content.bytes;
      observed.set(resourcePath, content);
    }
    if (content.hash !== (r.derivedHash ?? r.sourceHash))
      throw new ProjectError(
        'NATIVE_RESOURCE_HASH_MISMATCH',
        `Content differs: ${r.id}`,
        {
          resourceId: r.id,
          path: resourcePath,
          catalogPath: path,
          field: r.derivedHash !== undefined ? 'derivedHash' : 'sourceHash',
          expectedHash: r.derivedHash ?? r.sourceHash,
          actualHash: content.hash,
        },
      );
  }
  return resources;
}
