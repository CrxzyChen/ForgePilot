import { createHash } from 'node:crypto';
import { lstatSync, opendirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { animationTextResourceBudget } from './animation-text-resource-budget.ts';

/** Conservative exact-value references in authoring JSON. Historical import snapshots are excluded. */
export function scanAnimationReferences(
  root: string,
  removedIds: readonly string[],
  excludedPaths: readonly string[] = [],
  candidateFiles?: ReadonlyMap<string, Buffer | null>,
) {
  const wanted = new Set(removedIds),
    excluded = new Set(excludedPaths);
  const documents: { path: string; sha256: string }[] = [];
  const references: { path: string; pointer: string; id: string }[] = [];
  const diagnostics: { path: string; message: string }[] = [];
  const visited = new Set<string>();
  let entries = 0,
    totalBytes = 0,
    nodes = 0;
  const hash = (bytes: Uint8Array | string) =>
    createHash('sha256').update(bytes).digest('hex');
  const read = (path: string) => {
    assertModelTransactionPaths(root, [path]);
    if (candidateFiles?.has(path)) {
      const bytes = candidateFiles.get(path);
      if (!bytes) return null;
      if (
        bytes.length > animationTextResourceBudget(path) ||
        (totalBytes += bytes.length) > 64 * 1024 * 1024
      )
        throw new Error('Reference document byte budget exceeded.');
      documents.push({ path, sha256: hash(bytes) });
      return JSON.parse(bytes.toString('utf8')) as unknown;
    }
    const stat = lstatSync(join(root, path));
    if (
      !stat.isFile() ||
      stat.size > animationTextResourceBudget(path) ||
      (totalBytes += stat.size) > 64 * 1024 * 1024
    )
      throw new Error('Reference document byte budget/type exceeded.');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw new Error('Reference file changed during read.');
    documents.push({ path, sha256: hash(bytes) });
    return JSON.parse(bytes.toString('utf8')) as unknown;
  };
  const inspect = (
    value: unknown,
    path: string,
    pointer: string,
    depth: number,
  ) => {
    // Only strings can be semantic references. Numeric geometry payloads must
    // not consume the bounded recursive reference search used for rig edits.
    if (
      value === null ||
      (typeof value !== 'string' && typeof value !== 'object')
    )
      return;
    if (++nodes > 1000000 || depth > 64)
      throw new Error('Reference JSON budget exceeded.');
    if (typeof value === 'string' && wanted.has(value)) {
      if (references.length >= 10000)
        throw new Error('Reference count budget exceeded.');
      references.push({ path, pointer, id: value });
    } else if (value && typeof value === 'object')
      for (const [key, child] of Object.entries(value))
        inspect(
          child,
          path,
          `${pointer}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`,
          depth + 1,
        );
  };
  const walk = (path: string, depth: number, required = false) => {
    if (
      visited.has(path) ||
      path === 'models/imports' ||
      path.startsWith('models/imports/')
    )
      return;
    visited.add(path);
    try {
      if (depth > 32 || entries > 4096)
        throw new Error('Reference directory budget exceeded.');
      assertModelTransactionPaths(root, [path]);
      const directory = opendirSync(join(root, path));
      try {
        for (
          let entry = directory.readSync();
          entry;
          entry = directory.readSync()
        ) {
          if (++entries > 4096 || documents.length >= 512)
            throw new Error('Reference entry/document budget exceeded.');
          const child = `${path}/${entry.name}`;
          if (excluded.has(child)) continue;
          if (entry.isSymbolicLink())
            throw new Error(`Linked authoring path: ${child}`);
          if (entry.isDirectory()) walk(child, depth + 1, true);
          else if (entry.isFile() && child.endsWith('.json')) {
            try {
              inspect(read(child), child, '', 0);
            } catch (error) {
              diagnostics.push({ path: child, message: String(error) });
            }
          }
        }
      } finally {
        directory.closeSync();
      }
    } catch (error) {
      if (required || (error as NodeJS.ErrnoException).code !== 'ENOENT')
        diagnostics.push({ path, message: String(error) });
    }
  };
  try {
    const manifest = read('project.aigame.json') as {
      paths?: { scenes?: unknown };
    } | null;
    const scenes = manifest?.paths?.scenes;
    if (typeof scenes !== 'string') throw new Error('Missing scene directory.');
    walk(scenes, 0, true);
    for (const path of ['animations', 'prefabs', 'models']) walk(path, 0);
    // Include newly created candidate documents as well as replacements read above.
    for (const path of candidateFiles?.keys() ?? []) {
      if (
        excluded.has(path) ||
        documents.some((d) => d.path === path) ||
        !path.endsWith('.json') ||
        path.startsWith('models/imports/') ||
        ![scenes, 'animations', 'prefabs', 'models'].some((dir) =>
          path.startsWith(dir + '/'),
        )
      )
        continue;
      try {
        if (++entries > 4096 || documents.length >= 512)
          throw new Error('Reference entry/document budget exceeded.');
        inspect(read(path), path, '', 0);
      } catch (error) {
        diagnostics.push({ path, message: String(error) });
      }
    }
  } catch (error) {
    diagnostics.push({ path: 'project.aigame.json', message: String(error) });
  }
  documents.sort((a, b) => a.path.localeCompare(b.path));
  references.sort((a, b) =>
    `${a.path}/${a.pointer}`.localeCompare(`${b.path}/${b.pointer}`),
  );
  return {
    documents,
    references,
    diagnostics,
    complete: diagnostics.length === 0,
    revision: hash(JSON.stringify({ documents, references, diagnostics })),
    scope:
      'Exact semantic-ID values in scene, prefab, animation and model JSON. Excludes owned snapshots and replacement candidates. Script-computed references are not analyzed.',
  };
}
