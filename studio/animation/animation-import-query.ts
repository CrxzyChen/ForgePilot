import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { prepareAnimationImportSnapshot } from './animation-import-snapshot.ts';
import { ANIMATION_RESOURCE_SAFETY, animationSnapshotDataLimit, validAnimationSnapshotVersion } from '../contracts/animation-resource-safety.ts';

const hash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');

/** Rebuild from persisted owned inputs; never trust a descriptor's paths or derived source. */
export function rebuildAnimationImport(
  root: string,
  args: Record<string, unknown>,
  inspectorExecutable?: string,
  onRead?: (path: string, bytes: Buffer) => void,
) {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_IMPORT_SNAPSHOT_INVALID',
      path,
      message,
    );
  };
  if (
    Object.keys(args).some(
      (key) => !['descriptorPath', 'expectedDescriptorHash'].includes(key),
    ) ||
    typeof args.descriptorPath !== 'string' ||
    !/^models\/imports\/animation-[a-f0-9]{32}\/animation\.import\.json$/u.test(
      args.descriptorPath,
    ) ||
    typeof args.expectedDescriptorHash !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(args.expectedDescriptorHash)
  )
    return fail('/arguments', 'Expected owned descriptor path and SHA-256.');
  const base = args.descriptorPath.slice(0, -'/animation.import.json'.length);
  let total = 0;
  const read = (path: string, limit: number) => {
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (!stat.isFile() || stat.size > limit)
      return fail(path, 'Invalid snapshot file size/type.');
    total += stat.size;
    if (total > ANIMATION_RESOURCE_SAFETY.snapshotBytes) fail(path, 'Snapshot byte budget exceeded.');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size) fail(path, 'Snapshot changed during read.');
    onRead?.(path, bytes);
    return bytes;
  };
  const parse = (bytes: Buffer): Record<string, unknown> => {
    let value;
    try {
      value = JSON.parse(bytes.toString('utf8'));
    } catch {
      return fail('/snapshot', 'Invalid JSON.');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail('/snapshot', 'Expected metadata object.');
    return value;
  };
  const descriptorBytes = read(args.descriptorPath, 4 * 1024 * 1024);
  if (hash(descriptorBytes) !== args.expectedDescriptorHash)
    fail('/expectedDescriptorHash', 'Descriptor changed.');
  const descriptor = parse(descriptorBytes);
  if (
    !validAnimationSnapshotVersion(descriptor) ||
    descriptor.kind !== 'animation-import-snapshot' ||
    typeof descriptor.importId !== 'string' ||
    descriptor.importId.length > 160 ||
    base !==
      `models/imports/animation-${hash(descriptor.importId).slice(0, 32)}` ||
    typeof descriptor.animationId !== 'string' ||
    descriptor.animationId.length > 160 ||
    !Number.isSafeInteger(descriptor.ticksPerSecond) ||
    Number(descriptor.ticksPerSecond) < 1 ||
    Number(descriptor.ticksPerSecond) > 1000 ||
    !['reject', 'generate-flat'].includes(String(descriptor.missingNormals)) ||
    !Array.isArray(descriptor.dependencies) ||
    descriptor.dependencies.length > 256
  )
    return fail('/descriptor', 'Invalid snapshot metadata.');
  const loaded = new Map<string, Buffer>([
    [args.descriptorPath, descriptorBytes],
  ]);
  const record = (value: unknown, path: string, limit: number) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail(path, 'Missing file record.');
    const entry = value as Record<string, unknown>;
    if (
      entry.path !== path ||
      typeof entry.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(entry.sha256) ||
      !Number.isSafeInteger(entry.bytes) ||
      Number(entry.bytes) < 0 ||
      Number(entry.bytes) > limit ||
      loaded.has(path)
    )
      return fail(path, 'Invalid or duplicate file record.');
    const bytes = read(path, limit);
    if (bytes.length !== entry.bytes || hash(bytes) !== entry.sha256)
      fail(path, 'Snapshot file changed.');
    loaded.set(path, bytes);
    return bytes;
  };
  const source = record(
    descriptor.source,
    `${base}/source.glb`,
    128 * 1024 * 1024,
  );
  const mapping = parse(
    record(descriptor.mapping, `${base}/identities.json`, animationSnapshotDataLimit(descriptor.schemaVersion, 'identity')),
  );
  record(
    descriptor.animation,
    `${base}/source.animation-source.json`,
    animationSnapshotDataLimit(descriptor.schemaVersion, 'source'),
  );
  const images = new Map<string, Uint8Array>();
  for (const value of descriptor.dependencies) {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      typeof value.sourcePath !== 'string' ||
      value.sourcePath.length > 1024
    )
      return fail('/dependencies', 'Invalid dependency.');
    assertModelTransactionPaths(root, [value.sourcePath]);
    if (images.has(value.sourcePath))
      fail('/dependencies', 'Duplicate dependency URI.');
    images.set(
      value.sourcePath,
      record(
        value,
        `${base}/dependencies/${hash(value.sourcePath)}`,
        128 * 1024 * 1024,
      ),
    );
  }
  const prepared = prepareAnimationImportSnapshot({
    bytes: source,
    snapshotVersion: descriptor.schemaVersion,
    ...(descriptor.materialMode === 'standard-pbr'
      ? { materialMode: 'standard-pbr' as const }
      : {}),
    importId: descriptor.importId,
    animationId: descriptor.animationId,
    ticksPerSecond: Number(descriptor.ticksPerSecond),
    missingNormals: descriptor.missingNormals as 'reject' | 'generate-flat',
    ...(descriptor.parts !== undefined
      ? {
          parts: descriptor.parts as Parameters<
            typeof prepareAnimationImportSnapshot
          >[0]['parts'],
        }
      : { meshResourceId: descriptor.meshResourceId as string }),
    previous: mapping as Parameters<
      typeof prepareAnimationImportSnapshot
    >[0]['previous'],
    imageDependencies: images,
    inspectorExecutable,
  });
  if (!prepared.bundle || !prepared.plan.result)
    return fail('/snapshot', 'Persisted identities cannot be rebuilt.');
  if (
    prepared.bundle.files.length !== loaded.size ||
    prepared.bundle.files.some(
      (file) => !loaded.get(file.path)?.equals(file.content),
    )
  )
    return fail(
      '/snapshot',
      'Persisted derived data differs from source reconstruction.',
    );
  return {
    imported: prepared.plan.result,
    report: {
      descriptorPath: args.descriptorPath,
      descriptorHash: args.expectedDescriptorHash,
      descriptor: prepared.bundle.descriptor,
      mapping: prepared.plan.identity.mapping,
      source: prepared.plan.result.source,
      conversions: prepared.plan.result.conversions,
      scope:
        'Verified immutable import snapshot; live edited model/animation and GPU playback are separate.',
    },
  };
}

export function queryAnimationImport(
  root: string,
  args: Record<string, unknown>,
  inspectorExecutable?: string,
): import('../contracts/commands/animation-command-results.ts').AnimationCommandResults['animation.import.query'] {
  return rebuildAnimationImport(root, args, inspectorExecutable).report;
}
