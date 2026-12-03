import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { resolveWorkspacePath } from './project-path.ts';

export type NativeSceneCatalog = {
  version: 'native-scene-catalog/1';
  scenes: Record<string, { manifest: string }>;
};

export function validateNativeSceneCatalog(
  root: string,
  catalog: NativeSceneCatalog,
): Map<string, string> {
  if (
    catalog?.version !== 'native-scene-catalog/1' ||
    !catalog.scenes ||
    typeof catalog.scenes !== 'object' ||
    Array.isArray(catalog.scenes) ||
    Object.keys(catalog).some((key) => !['version', 'scenes'].includes(key))
  )
    throw new ProjectError('NATIVE_SCENE_CATALOG', 'Invalid scene catalog.');
  const entries = Object.entries(catalog.scenes);
  if (!entries.length || entries.length > 256)
    throw new ProjectError('NATIVE_SCENE_CATALOG', 'Expected 1–256 scenes.');
  return new Map(
    entries.map(([id, entry]) => {
      if (
        !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(id) ||
        id.length > 256 ||
        !entry ||
        typeof entry.manifest !== 'string' ||
        Object.keys(entry).some((key) => key !== 'manifest')
      )
        throw new ProjectError('NATIVE_SCENE_CATALOG', 'Invalid scene entry.');
      resolveWorkspacePath(root, entry.manifest);
      return [id, entry.manifest];
    }),
  );
}

/** Worker-only cold path. The fixed catalog is authored data; callers select IDs. */
export function readNativeSceneCatalog(root: string): Map<string, string> {
  const canonicalRoot = realpathSync(root);
  const path = realpathSync(
    resolveWorkspacePath(canonicalRoot, 'scripts/scenes.json'),
  );
  const fromRoot = relative(canonicalRoot, path);
  if (
    isAbsolute(fromRoot) ||
    fromRoot === '..' ||
    fromRoot.startsWith('..') ||
    fromRoot.startsWith('..')
  )
    throw new ProjectError(
      'NATIVE_SCENE_CATALOG',
      'Scene catalog escapes the project.',
    );
  if (!statSync(path).isFile() || statSync(path).size > 1024 * 1024)
    throw new ProjectError(
      'NATIVE_SCENE_CATALOG',
      'Scene catalog exceeds its size limit.',
    );
  const bytes = readFileSync(path);
  if (bytes.length > 1024 * 1024)
    throw new ProjectError(
      'NATIVE_SCENE_CATALOG',
      'Scene catalog exceeds its size limit.',
    );
  let catalog: NativeSceneCatalog;
  try {
    catalog = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new ProjectError(
      'NATIVE_SCENE_CATALOG',
      'Invalid scene catalog JSON.',
    );
  }
  return validateNativeSceneCatalog(canonicalRoot, catalog);
}

export function resolveNativeSceneManifest(
  root: string,
  sceneId: string,
): string {
  const manifest = readNativeSceneCatalog(root).get(sceneId);
  if (!manifest)
    throw new ProjectError(
      'NATIVE_SCENE_UNKNOWN',
      'Scene ID is not in the catalog.',
    );
  return manifest;
}
