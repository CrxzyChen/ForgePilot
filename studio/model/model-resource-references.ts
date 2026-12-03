import { createHash } from 'node:crypto';
import { lstatSync, opendirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const identity = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 1024;

/** Reads authoring documents only. No text substring matches, filesystem writes or runtime handles. */
export function queryModelResourceReferences(
  projectRoot: string,
  args: Record<string, unknown>,
) {
  if (
    Object.keys(args).length !== 1 ||
    typeof args.resourceId !== 'string' ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,180}$/.test(args.resourceId)
  )
    throw new ModelDocumentError(
      'MODEL_REFERENCE_ARGUMENT',
      '/resourceId',
      'Expected one stable resource ID.',
    );
  const result = queryModelResourceReferencesForIds(projectRoot, [
    args.resourceId,
  ]);
  return {
    resourceId: args.resourceId,
    ...result,
    revision: createHash('sha256')
      .update(
        JSON.stringify({
          resourceId: args.resourceId,
          documents: result.documents,
          diagnostics: result.diagnostics,
        }),
      )
      .digest('hex'),
  };
}

/** Internal multi-resource scan; each scene is read once regardless of asset count. */
export function queryModelResourceReferencesForIds(
  projectRoot: string,
  resourceIds: readonly string[],
) {
  if (
    resourceIds.length > 4096 ||
    resourceIds.some(
      (id) =>
        typeof id !== 'string' ||
        !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,180}$/.test(id),
    )
  )
    throw new ModelDocumentError(
      'MODEL_REFERENCE_ARGUMENT',
      '/resourceIds',
      'Invalid or oversized resource identity set.',
    );
  const wanted = new Set(resourceIds);
  const root = realpathSync(projectRoot);
  const diagnostics: Array<{ code: string; path: string; message: string }> =
    [];
  const documents: Array<{
    path: string;
    documentId: string;
    kind: 'scene' | 'prefab';
    sha256: string;
  }> = [];
  const references: Array<{
    documentPath: string;
    documentId: string;
    kind: 'scene' | 'prefab';
    sourceHash: string;
    objectId: string;
    objectName: string;
    componentId: string;
    field: 'mesh';
    resourceId: string;
    objectEnabled: boolean;
    componentEnabled: boolean;
  }> = [];
  const report = (code: string, path: string, message: string) =>
    diagnostics.push({ code, path, message });
  let bytesRead = 0,
    entriesRead = 0;
  const read = (path: string, maximum = 8 * 1024 * 1024) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (
      !stat.isFile() ||
      stat.size > maximum ||
      bytesRead + stat.size > 32 * 1024 * 1024
    )
      throw new Error('Reference scan file/total byte budget exceeded.');
    bytesRead += stat.size;
    return readFileSync(join(root, path));
  };
  let sceneDirectory: string;
  try {
    const manifest = object(
      JSON.parse(read('project.aigame.json', 1024 * 1024).toString('utf8')),
    );
    const paths = object(manifest?.paths);
    if (!identity(paths?.scenes))
      throw new Error('Missing scenes directory in project manifest.');
    sceneDirectory = paths.scenes;
  } catch (error) {
    throw new ModelDocumentError(
      'MODEL_REFERENCE_MANIFEST',
      'project.aigame.json',
      String(error),
    );
  }
  const files: Array<{ path: string; kind: 'scene' | 'prefab' }> = [];
  const walk = (path: string, kind: 'scene' | 'prefab', depth: number) => {
    if (depth > 32 || entriesRead >= 4096) {
      report(
        'MODEL_REFERENCE_BUDGET',
        path,
        'Reference scan depth/entry budget exceeded.',
      );
      return;
    }
    try {
      assertModelTransactionPaths(root, [path]);
      const directory = opendirSync(join(root, path));
      try {
        for (
          let entry = directory.readSync();
          entry;
          entry = directory.readSync()
        ) {
          if (++entriesRead > 4096 || files.length >= 512) {
            report(
              'MODEL_REFERENCE_BUDGET',
              path,
              'Reference scan entry/document budget exceeded.',
            );
            break;
          }
          const child = `${path}/${entry.name}`;
          if (entry.isSymbolicLink())
            report('MODEL_REFERENCE_PATH', child, 'Links are not scanned.');
          else if (entry.isDirectory()) walk(child, kind, depth + 1);
          else if (entry.isFile() && entry.name.endsWith('.json'))
            files.push({ path: child, kind });
        }
      } finally {
        directory.closeSync();
      }
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== 'ENOENT' ||
        kind === 'scene' ||
        depth > 0
      )
        report('MODEL_REFERENCE_PATH', path, String(error));
    }
  };
  walk(sceneDirectory, 'scene', 0);
  if (sceneDirectory !== 'prefabs') walk('prefabs', 'prefab', 0);
  for (const { path, kind } of files.sort((a, b) =>
    a.path.localeCompare(b.path),
  )) {
    try {
      const bytes = read(path);
      const sourceHash = createHash('sha256').update(bytes).digest('hex');
      const document = object(JSON.parse(bytes.toString('utf8')));
      if (
        document?.schemaVersion !== '2.0.0-alpha.1' ||
        !identity(document.id) ||
        !Array.isArray(document.objects)
      )
        throw new Error('Unsupported or malformed scene/Prefab document.');
      const documentReferences: typeof references = [];
      const objectIds = new Set<string>();
      for (const value of document.objects) {
        const entity = object(value);
        if (
          !identity(entity?.id) ||
          objectIds.has(entity.id) ||
          !Array.isArray(entity.components)
        )
          throw new Error(
            'Missing or duplicate object identity, or invalid components.',
          );
        objectIds.add(entity.id);
        const componentIds = new Set<string>();
        for (const value of entity.components) {
          const component = object(value);
          if (
            !identity(component?.id) ||
            componentIds.has(component.id) ||
            !identity(component.type)
          )
            throw new Error('Missing or duplicate component identity.');
          componentIds.add(component.id);
          if (component.type !== 'render:mesh3d') continue;
          const data = object(component.data);
          if (!data) throw new Error('Invalid mesh component data.');
          if (typeof data.mesh !== 'string' || !wanted.has(data.mesh)) continue;
          documentReferences.push({
            documentPath: path,
            documentId: document.id,
            kind,
            sourceHash,
            objectId: entity.id,
            objectName:
              typeof entity.name === 'string' ? entity.name : entity.id,
            componentId: component.id,
            field: 'mesh',
            resourceId: data.mesh,
            objectEnabled: entity.enabled !== false,
            componentEnabled: component.enabled !== false,
          });
        }
      }
      documents.push({
        path,
        documentId: document.id,
        kind,
        sha256: sourceHash,
      });
      references.push(...documentReferences);
    } catch (error) {
      report('MODEL_REFERENCE_DOCUMENT', path, String(error));
    }
  }
  references.sort(
    (a, b) =>
      a.documentPath.localeCompare(b.documentPath) ||
      a.objectId.localeCompare(b.objectId) ||
      a.componentId.localeCompare(b.componentId),
  );
  return {
    revision: createHash('sha256')
      .update(
        JSON.stringify({
          resourceIds: [...wanted].sort(),
          documents,
          diagnostics,
        }),
      )
      .digest('hex'),
    scope: 'scene-prefab-render:mesh3d.mesh-stable-id',
    complete: diagnostics.length === 0,
    references,
    documents,
    diagnostics,
  };
}
