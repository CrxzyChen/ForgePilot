import { createHash } from 'node:crypto';
import { readGlbContainer } from './model-glb-container.ts';
import { readStaticGltfJson } from './model-gltf-json.ts';
import { modelDependencyPath } from './model-gltf-image.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Resolves an authorized byte snapshot, never disk/network paths. Caller owns staging and cancellation. */
export function resolveGltfSource(
  sourcePath: string,
  files: ReadonlyMap<string, Uint8Array>,
) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_SOURCE_INVALID',
      '/source',
      message,
    );
  };
  const canonical = (path: string) => {
    if (typeof path !== 'string' || !path.isWellFormed())
      fail('Invalid snapshot path.');
    if (
      modelDependencyPath(path.split('/').map(encodeURIComponent).join('/')) !==
      path
    )
      fail('Noncanonical snapshot path.');
  };
  if (!files.size || files.size > 256) fail('Snapshot exceeds 256 files.');
  let bytesTotal = 0;
  const names = new Set<string>();
  for (const [path, bytes] of files) {
    canonical(path);
    const folded = path.normalize('NFC').toLowerCase();
    if (names.has(folded)) fail('Case or Unicode collision in snapshot.');
    names.add(folded);
    if (!(bytes instanceof Uint8Array)) fail('Expected snapshot bytes.');
    bytesTotal += bytes.byteLength;
    if (bytesTotal > 128 * 1024 * 1024)
      fail('Source plus dependencies exceed 128 MiB.');
  }
  canonical(sourcePath);
  const source = files.get(sourcePath);
  if (!source) return fail('Missing source snapshot.');
  const format = sourcePath.toLowerCase().endsWith('.glb')
    ? 'glb'
    : sourcePath.toLowerCase().endsWith('.gltf')
      ? 'gltf'
      : null;
  if (!format) return fail('Expected a GLB or glTF source.');
  const container = format === 'glb' ? readGlbContainer(source) : null;
  const document = container?.document ?? readStaticGltfJson(source, fail);
  const prefix = sourcePath.slice(0, sourcePath.lastIndexOf('/') + 1);
  const used = new Set([sourcePath]);
  const dependencies = new Map<string, Uint8Array>();
  const dependency = (uri: unknown) => {
    const local = modelDependencyPath(uri);
    const path = prefix + local;
    if (path === sourcePath)
      return fail('Source cannot be its own binary dependency.');
    const bytes = files.get(path);
    if (!bytes) return fail(`Missing authorized dependency: ${path}`);
    used.add(path);
    dependencies.set(local, bytes);
    return bytes;
  };
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail('Expected a dependency descriptor.');
    return value as Record<string, unknown>;
  };
  if (!Array.isArray(document.buffers) || document.buffers.length > 256)
    return fail('Invalid buffer table.');
  let consumedBin = false;
  const buffers = document.buffers.map((entry, index) => {
    const record = object(entry);
    const length = record.byteLength;
    if (
      typeof length !== 'number' ||
      !Number.isSafeInteger(length) ||
      length <= 0 ||
      length > 128 * 1024 * 1024
    )
      return fail('Invalid declared buffer length.');
    if (record.uri !== undefined) {
      const bytes = dependency(record.uri);
      if (bytes.byteLength !== length)
        return fail('External buffer length mismatch.');
      return bytes;
    }
    const binary = container?.binary;
    if (
      index !== 0 ||
      !binary ||
      binary.byteLength < length ||
      binary.byteLength - length > 3
    )
      return fail('Missing or incorrectly padded GLB binary buffer.');
    if (binary.subarray(length).some((value) => value !== 0))
      return fail('Nonzero GLB binary padding.');
    consumedBin = true;
    return binary.subarray(0, length);
  });
  if (container?.binary && !consumedBin) fail('Unreferenced GLB BIN chunk.');
  if (document.images !== undefined) {
    if (!Array.isArray(document.images) || document.images.length > 256)
      return fail('Invalid image table.');
    for (const entry of document.images) {
      const image = object(entry);
      if (image.uri !== undefined) dependency(image.uri);
    }
  }
  const snapshot = [...used].sort().map((path) => ({
    path,
    bytes: files.get(path)!.byteLength,
    sha256: createHash('sha256').update(files.get(path)!).digest('hex'),
  }));
  return {
    format,
    document,
    buffers,
    dependencies,
    snapshot,
    sourceHash: snapshot.find((file) => file.path === sourcePath)!.sha256,
    snapshotHash: createHash('sha256')
      .update(JSON.stringify(snapshot))
      .digest('hex'),
    ignoredChunkTypes: container?.ignoredChunkTypes ?? [],
  };
}
