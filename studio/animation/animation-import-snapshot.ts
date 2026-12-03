import { createHash } from 'node:crypto';
import { planAnimationGlb } from './animation-glb-plan.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import {
  ANIMATION_RESOURCE_SAFETY,
  animationSnapshotDataLimit,
  validAnimationSnapshotVersion,
  type AnimationSnapshotVersion,
} from '../contracts/animation-resource-safety.ts';

const hash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const json = (value: unknown, limit = ANIMATION_RESOURCE_SAFETY.metadataBytes) => {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  if (bytes.length > limit)
    throw new ModelDocumentError(
      'ANIMATION_SNAPSHOT_BUDGET',
      '/snapshot',
      `Snapshot resource exceeds its versioned safety limit (${limit} bytes).`,
    );
  return bytes;
};

/** Prepare project-owned binary/text files; this function never writes or approves. */
export function prepareAnimationImportSnapshot(
  input: Parameters<typeof planAnimationGlb>[0] & {
    snapshotVersion?: AnimationSnapshotVersion;
  },
) {
  const schemaVersion = input.snapshotVersion ?? (input.materialMode ? '1.1.0' : '1.0.0');
  if (!validAnimationSnapshotVersion({ schemaVersion, materialMode: input.materialMode }))
    throw new ModelDocumentError('ANIMATION_SNAPSHOT_VERSION', '/schemaVersion', 'Unsupported snapshot version or material contract.');
  const plan = planAnimationGlb(input);
  if (!plan.result || !plan.identity.mapping) return { plan, bundle: null };
  const base = `models/imports/animation-${hash(input.importId).slice(0, 32)}`;
  const files: {
    path: string;
    sha256: string;
    bytes: number;
    content: Buffer;
  }[] = [];
  let total = 0;
  const add = (path: string, value: Uint8Array) => {
    const content = Buffer.from(value);
    total += content.length;
    if (total > ANIMATION_RESOURCE_SAFETY.snapshotBytes || files.length >= 260)
      throw new ModelDocumentError(
        'ANIMATION_SNAPSHOT_BUDGET',
        '/snapshot',
        'Owned snapshot exceeds file/byte budget.',
      );
    const record = {
      path,
      sha256: hash(content),
      bytes: content.length,
      content,
    };
    files.push(record);
    return { path: record.path, sha256: record.sha256, bytes: record.bytes };
  };
  const source = add(`${base}/source.glb`, input.bytes);
  const dependencies = plan.result.dependencySnapshot.map((dependency) => {
    const bytes = input.imageDependencies?.get(dependency.path);
    if (
      !bytes ||
      hash(bytes) !== dependency.sha256 ||
      bytes.length !== dependency.bytes
    )
      throw new ModelDocumentError(
        'ANIMATION_SNAPSHOT_STALE',
        '/dependencies',
        'Image bytes changed during snapshot preparation.',
      );
    return {
      sourcePath: dependency.path,
      ...add(`${base}/dependencies/${hash(dependency.path)}`, bytes),
    };
  });
  const mapping = add(`${base}/identities.json`, json(plan.identity.mapping, animationSnapshotDataLimit(schemaVersion, 'identity')));
  const animation = add(
    `${base}/source.animation-source.json`,
    json(plan.result.source, animationSnapshotDataLimit(schemaVersion, 'source')),
  );
  const descriptor = {
    schemaVersion,
    ...(input.materialMode ? { materialMode: input.materialMode } : {}),
    kind: 'animation-import-snapshot',
    importId: input.importId,
    animationId: input.animationId,
    ticksPerSecond: input.ticksPerSecond,
    missingNormals: input.missingNormals ?? 'reject',
    ...(input.parts
      ? { parts: input.parts }
      : { meshResourceId: input.meshResourceId }),
    source,
    dependencies,
    mapping,
    animation,
    snapshotHash: plan.result.snapshotHash,
  };
  const descriptorPath = `${base}/animation.import.json`;
  const descriptorRecord = add(descriptorPath, json(descriptor));
  return {
    plan,
    bundle: {
      base,
      descriptorPath,
      descriptorHash: descriptorRecord.sha256,
      descriptor,
      files,
    },
  };
}

/** Verify an immutable prepared bundle before transaction construction or in-memory replay. */
export function verifyAnimationImportSnapshot(
  bundle: NonNullable<
    ReturnType<typeof prepareAnimationImportSnapshot>['bundle']
  >,
  expectedDescriptorHash: string,
) {
  const fail = (): never => {
    throw new ModelDocumentError(
      'ANIMATION_SNAPSHOT_STALE',
      '/snapshot',
      'Snapshot bytes, paths or descriptor changed.',
    );
  };
  const byPath = new Map(bundle.files.map((file) => [file.path, file]));
  if (
    !validAnimationSnapshotVersion(bundle.descriptor) ||
    byPath.size !== bundle.files.length ||
    bundle.descriptorHash !== expectedDescriptorHash ||
    hash(json(bundle.descriptor)) !== expectedDescriptorHash
  )
    fail();
  const descriptor = byPath.get(bundle.descriptorPath);
  if (
    !descriptor ||
    hash(descriptor.content) !== expectedDescriptorHash ||
    !descriptor.content.equals(json(bundle.descriptor))
  )
    fail();
  const declared = [
    bundle.descriptor.source,
    bundle.descriptor.mapping,
    bundle.descriptor.animation,
    ...bundle.descriptor.dependencies,
  ];
  if (declared.length + 1 !== byPath.size) fail();
  let total = descriptor!.content.length;
  for (const record of declared) {
    const file = byPath.get(record.path);
    const limit = record === bundle.descriptor.mapping
      ? animationSnapshotDataLimit(bundle.descriptor.schemaVersion, 'identity')
      : record === bundle.descriptor.animation
        ? animationSnapshotDataLimit(bundle.descriptor.schemaVersion, 'source')
        : 128 * 1024 * 1024;
    total += record.bytes;
    if (
      record.bytes > limit || total > ANIMATION_RESOURCE_SAFETY.snapshotBytes ||
      !file ||
      file.bytes !== record.bytes ||
      file.content.length !== record.bytes ||
      hash(file.content) !== record.sha256 ||
      file.sha256 !== record.sha256 ||
      !record.path.startsWith(`${bundle.base}/`)
    )
      fail();
  }
}
