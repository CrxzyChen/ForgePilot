import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { readGlbContainer } from './model-glb-container.ts';
import { readStaticGltfJson } from './model-gltf-json.ts';
import { modelDependencyPath } from './model-gltf-image.ts';
import { resolveGltfSource } from './model-gltf-source.ts';
import { resolveObjSource } from './model-obj-source.ts';
import { readObjGeometry } from './model-obj-geometry.ts';
import { readObjMaterials } from './model-obj-material.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

const MAX_BYTES = 128 * 1024 * 1024;
function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}

/** Private worker-side read grant. The trusted host supplies a user-selected file.
 * Reads only declared local dependencies beneath its directory, never enumerates it.
 * No project writes, network, decoding or model-compatibility claim.
 */
export function collectSelectedModelSource(selectedFile: string) {
  if (
    typeof selectedFile !== 'string' ||
    !isAbsolute(selectedFile) ||
    selectedFile.length > 32768
  )
    fail(
      'MODEL_IMPORT_SELECTION_INVALID',
      '/source',
      'Expected a user-selected absolute model file.',
    );
  const sourcePath = basename(selectedFile);
  if (!/\.(glb|gltf|obj)$/iu.test(sourcePath))
    fail(
      'MODEL_IMPORT_SELECTION_FORMAT',
      '/source',
      'This reader accepts GLB/glTF/OBJ only; no external converter is started.',
    );
  let root: string;
  try {
    root = realpathSync(dirname(selectedFile));
  } catch {
    return fail(
      'MODEL_IMPORT_SELECTION_MISSING',
      '/source',
      'Selected source directory is unavailable.',
    );
  }
  const files = new Map<string, Uint8Array>();
  const names = new Set<string>();
  let total = 0;
  const read = (path: string, maximum = MAX_BYTES) => {
    if (files.has(path)) return files.get(path)!;
    if (
      !path.isWellFormed() ||
      modelDependencyPath(path.split('/').map(encodeURIComponent).join('/')) !==
        path
    )
      fail(
        'MODEL_IMPORT_SELECTION_PATH',
        '/dependencies',
        'Invalid selected source path.',
      );
    const folded = path.normalize('NFC').toLowerCase();
    if (names.has(folded))
      fail(
        'MODEL_IMPORT_SELECTION_COLLISION',
        '/dependencies',
        'Case or Unicode collision in source dependencies.',
      );
    if (files.size >= 256)
      fail(
        'MODEL_IMPORT_SELECTION_BUDGET',
        '/dependencies',
        'Source exceeds 256 files.',
      );
    let handle: number | undefined;
    try {
      assertModelTransactionPaths(root, [path]);
      const target = join(root, path);
      const before = lstatSync(target);
      if (
        !before.isFile() ||
        before.size > Math.min(maximum, MAX_BYTES - total)
      )
        fail(
          'MODEL_IMPORT_SELECTION_BUDGET',
          '/dependencies',
          `Not a bounded regular file: ${path}`,
        );
      handle = openSync(target, 'r');
      const opened = fstatSync(handle);
      assertModelTransactionPaths(root, [path]);
      if (
        opened.dev !== before.dev ||
        opened.ino !== before.ino ||
        opened.size !== before.size ||
        opened.mtimeMs !== before.mtimeMs
      )
        fail(
          'MODEL_IMPORT_SELECTION_CHANGED',
          '/dependencies',
          `Source changed while opening: ${path}`,
        );
      // Allocate only the checked length; readFileSync could grow without bound.
      const bytes = Buffer.alloc(opened.size);
      let offset = 0;
      while (offset < bytes.length) {
        const count = readSync(
          handle,
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (!count)
          fail(
            'MODEL_IMPORT_SELECTION_CHANGED',
            '/dependencies',
            `Truncated source: ${path}`,
          );
        offset += count;
      }
      const after = fstatSync(handle);
      if (
        readSync(handle, Buffer.alloc(1), 0, 1, bytes.length) ||
        after.size !== opened.size ||
        after.mtimeMs !== opened.mtimeMs ||
        after.ctimeMs !== opened.ctimeMs
      )
        fail(
          'MODEL_IMPORT_SELECTION_CHANGED',
          '/dependencies',
          `Source changed while reading: ${path}`,
        );
      total += bytes.length;
      files.set(path, bytes);
      names.add(folded);
      return bytes;
    } catch (error) {
      if (error instanceof ModelDocumentError) throw error;
      return fail(
        'MODEL_IMPORT_SELECTION_READ_FAILED',
        '/dependencies',
        `Cannot read authorized regular dependency: ${path}`,
      );
    } finally {
      if (handle !== undefined) closeSync(handle);
    }
  };
  const source = read(
    sourcePath,
    /\.gltf$/iu.test(sourcePath) ? 16 * 1024 * 1024 : MAX_BYTES,
  );
  if (/\.obj$/iu.test(sourcePath)) {
    // This dependency pass does not publish generated geometry or select import settings.
    const geometry = readObjGeometry(source, {
      missingNormals: 'generate-flat',
    });
    for (const library of geometry.libraries) {
      const path = modelDependencyPath(
        library.split('/').map(encodeURIComponent).join('/'),
      );
      const material = readObjMaterials(read(path));
      const prefix = path.slice(0, path.lastIndexOf('/') + 1);
      for (const entry of material.materials)
        if (entry.baseColorTexture) read(prefix + entry.baseColorTexture);
    }
    const resolved = resolveObjSource(sourcePath, files, {
      missingNormals: 'generate-flat',
    });
    return {
      sourcePath,
      files,
      sourceHash: resolved.sourceHash,
      snapshotHash: resolved.snapshotHash,
      dependencies: resolved.snapshot,
    };
  }
  const document = /\.glb$/iu.test(sourcePath)
    ? readGlbContainer(source).document
    : readStaticGltfJson(source, (message) =>
        fail('MODEL_IMPORT_SELECTION_INVALID', '/source', message),
      );
  for (const tableName of ['buffers', 'images']) {
    const table = document[tableName];
    if (table === undefined && tableName === 'images') continue;
    if (!Array.isArray(table) || table.length > 256)
      fail(
        'MODEL_IMPORT_SELECTION_INVALID',
        `/${tableName}`,
        'Invalid dependency table.',
      );
    for (const entry of table) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry))
        fail(
          'MODEL_IMPORT_SELECTION_INVALID',
          `/${tableName}`,
          'Invalid dependency descriptor.',
        );
      if (entry.uri !== undefined) read(modelDependencyPath(entry.uri));
    }
  }
  const resolved = resolveGltfSource(sourcePath, files);
  return {
    sourcePath,
    files,
    sourceHash: resolved.sourceHash,
    snapshotHash: resolved.snapshotHash,
    dependencies: resolved.snapshot,
  };
}
