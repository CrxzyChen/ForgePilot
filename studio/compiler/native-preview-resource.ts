import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readNativeResourceCatalog } from './native-resource-catalog.ts';
import { validateNativeSceneCatalog } from './native-scene-catalog.ts';
import { ProjectError } from '../contracts/project.ts';

/** Cold resource lookup by immutable draw identity, across the authored scene catalog.
 * This does not perform whole-project admission or certify conflicting scene definitions. */
export function resolveNativePreviewResource(
  root: string,
  id: string,
  expectedHash: string,
  read: (path: string, limit: number) => Uint8Array,
) {
  const cache = new Map<string, Uint8Array>();
  let total = 0;
  const bytes = (path: string, limit: number) => {
    const previous = cache.get(path);
    if (previous) return previous;
    const value = read(path, limit);
    total += value.byteLength;
    if (value.byteLength > limit || total > 64 * 1024 * 1024)
      throw new ProjectError(
        'NATIVE_PREVIEW_RESOURCE_BUDGET',
        'Scene resource lookup exceeds 64 MiB of metadata.',
      );
    cache.set(path, value);
    return value;
  };
  const text = (path: string, limit: number) =>
    Buffer.from(bytes(path, limit)).toString('utf8');
  const candidate = (path: string, catalogPath?: string) => {
    const manifest = JSON.parse(text(path, 1024 * 1024));
    const resources = readNativeResourceCatalog(
      manifest.resource_catalog,
      manifest.version,
      text,
    );
    const resource = resources.find(
      (r) => r.id === id && (r.derivedHash ?? r.sourceHash) === expectedHash,
    );
    if (!resource) return undefined;
    const dependencies = [
      ...new Set([
        path,
        manifest.resource_catalog as string,
        ...(catalogPath ? [catalogPath] : []),
      ]),
    ];
    return {
      resource,
      dependencies: dependencies.map((p) => ({
        path: p,
        bytes: cache.get(p)!,
      })),
    };
  };
  const entry = candidate('scripts/runtime.json');
  if (entry) return entry;
  const path = 'scripts/scenes.json';
  if (existsSync(join(root, path))) {
    const scenes = validateNativeSceneCatalog(
      root,
      JSON.parse(text(path, 1024 * 1024)),
    );
    for (const manifest of [...new Set(scenes.values())].sort()) {
      if (manifest === 'scripts/runtime.json') continue;
      const selected = candidate(manifest, path);
      if (selected) return selected;
    }
  }
  throw new ProjectError(
    'NATIVE_PREVIEW_RESOURCE_MISSING',
    'No declared scene contains the requested resource ID and content hash.',
  );
}
