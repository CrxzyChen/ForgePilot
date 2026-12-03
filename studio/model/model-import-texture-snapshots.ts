import { createHash } from 'node:crypto';
import { inspectModelImage } from './model-image-inspection.ts';
import { importTextureReference, type ImportTextureBindings } from './model-import-texture.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export type ImportTextureSnapshot = {
  resourceId: string;
  sha256: string;
  projectPath: string;
  sourcePath: string;
  manifestSha256: string;
  mimeType: 'image/png' | 'image/jpeg';
  bytes: number;
  license: string | null;
  sourceProvenance: ReturnType<typeof checkedProvenance>;
};
type Reader = (path: string, maximum?: number) => Buffer;
const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const sha = /^[a-f0-9]{64}$/u;
const pathFor = (base: string, digest: string, mime: string) =>
  `${base}/textures/${digest}.${mime === 'image/png' ? 'png' : 'jpg'}`;
function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_TEXTURE_INVALID',
    '/overrides/images',
    message,
  );
}
function assetPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 4096 &&
    value.startsWith('assets/') &&
    !value.includes('\\') &&
    !value.includes(':') &&
    value.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

function checkedProvenance(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Invalid texture provenance.');
  const input = value as Record<string, unknown>;
  const fields = [
    'providerId',
    'modelId',
    'jobId',
    'candidateId',
    'reviewDecisionId',
  ] as const;
  if (
    Object.keys(input).length !== fields.length + 1 ||
    Object.keys(input).some(
      (key) =>
        key !== 'restrictions' &&
        !fields.includes(key as (typeof fields)[number]),
    )
  )
    fail('Unexpected texture provenance fields.');
  const strings = fields.map((key) => {
    const item = input[key];
    if (
      item !== null &&
      (typeof item !== 'string' || !item.length || item.length > 4096)
    )
      fail('Invalid texture provenance identity.');
    return item as string | null;
  });
  if (
    !Array.isArray(input.restrictions) ||
    input.restrictions.length > 32 ||
    input.restrictions.some(
      (item) => typeof item !== 'string' || !item.length || item.length > 4096,
    )
  )
    fail('Invalid texture restrictions.');
  return {
    providerId: strings[0],
    modelId: strings[1],
    jobId: strings[2],
    candidateId: strings[3],
    reviewDecisionId: strings[4],
    restrictions: [...input.restrictions] as string[],
  };
}

/** Read-only ingestion plan. The registry, not this helper, owns every file write. */
export function prepareImportTextureSnapshot(
  value: unknown,
  base: string,
  read: Reader,
  inspector: string,
  maximumImageBytes = 128 * 1024 * 1024,
) {
  const reference = importTextureReference(value);
  const manifestPath = 'assets/asset-manifest.json';
  const manifestBytes = read(manifestPath, 32 * 1024 * 1024);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (manifest?.schemaVersion !== '1.0.0' || !Array.isArray(manifest.assets))
    fail('Invalid asset manifest.');
  const matches = manifest.assets.filter(
    (asset: { id?: string } | null) => asset?.id === reference.resourceId,
  );
  if (matches.length !== 1) fail('Image identity is missing or ambiguous.');
  const asset = matches[0];
  if (
    asset.kind !== 'image' ||
    asset.status !== 'ready' ||
    !assetPath(asset.path) ||
    !['image/png', 'image/jpeg'].includes(asset.mime)
  )
    fail('Expected a ready project PNG/JPEG image resource.');
  const bytes = read(asset.path, maximumImageBytes);
  if (
    bytes.length !== asset.bytes ||
    hash(bytes) !== asset.sha256 ||
    asset.sha256 !== reference.sha256
  )
    fail('Requested image hash no longer matches the ready resource.');
  const media = inspectModelImage(bytes, asset.mime, inspector);
  const provenance =
    asset.source &&
    typeof asset.source === 'object' &&
    !Array.isArray(asset.source)
      ? asset.source
      : {};
  if (
    asset.license !== undefined &&
    provenance.license !== undefined &&
    asset.license !== provenance.license
  )
    fail('Ambiguous image license metadata.');
  const licenseValue = asset.license ?? provenance.license;
  if (
    licenseValue !== undefined &&
    licenseValue !== null &&
    (typeof licenseValue !== 'string' ||
      !licenseValue.trim() ||
      licenseValue.length > 4096)
  )
    fail('Invalid image license metadata.');
  const license =
    typeof licenseValue === 'string' && licenseValue.trim()
      ? licenseValue
      : null;
  if (license && license.length > 4096)
    fail('Image license metadata is oversized.');
  const record: ImportTextureSnapshot = {
    ...reference,
    projectPath: pathFor(base, reference.sha256, media.mimeType),
    sourcePath: asset.path,
    manifestSha256: hash(manifestBytes),
    mimeType: media.mimeType as 'image/png' | 'image/jpeg',
    bytes: bytes.length,
    license,
    sourceProvenance: checkedProvenance({
      providerId: provenance.providerId ?? null,
      modelId: provenance.modelId ?? null,
      jobId: provenance.jobId ?? null,
      candidateId: provenance.candidateId ?? null,
      reviewDecisionId: provenance.reviewDecisionId ?? null,
      restrictions: provenance.restrictions ?? [],
    }),
  };
  return {
    record,
    bytes,
    media,
    guards: [
      {
        path: manifestPath,
        content: manifestBytes.toString('base64'),
        encoding: 'base64' as const,
      },
      {
        path: asset.path,
        content: bytes.toString('base64'),
        encoding: 'base64' as const,
      },
    ],
  };
}

/** Reopen uses owned bytes only, never the original asset path or live manifest. */
export function readImportTextureSnapshots(
  value: unknown,
  base: string,
  read: Reader,
  inspector: string,
  source: { count: number; bytes: number; decodedBytes: number },
) {
  const records = value === undefined ? [] : value;
  if (
    ![source.count, source.bytes, source.decodedBytes].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    ) ||
    source.count > 256 ||
    source.bytes > 128 * 1024 * 1024 ||
    source.decodedBytes > 256 * 1024 * 1024
  )
    fail('Invalid combined source budget.');
  if (
    !Array.isArray(records) ||
    records.length > 256 ||
    records.length + source.count > 256
  )
    fail('Combined source and texture file budget exceeded.');
  const bindings = new Map<string, Set<string>>();
  let encodedBytes = source.bytes,
    decodedBytes = source.decodedBytes;
  const images = records.map((value: unknown, adapterImageIndex: number) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      fail('Invalid owned texture metadata.');
    const record = value as ImportTextureSnapshot;
    const keys = [
      'resourceId',
      'sha256',
      'projectPath',
      'sourcePath',
      'manifestSha256',
      'mimeType',
      'bytes',
      'license',
      'sourceProvenance',
    ];
    if (
      Object.keys(record).length !== keys.length ||
      Object.keys(record).some((key) => !keys.includes(key))
    )
      fail('Unexpected owned texture metadata.');
    importTextureReference({
      resourceId: record.resourceId,
      sha256: record.sha256,
    });
    checkedProvenance(record.sourceProvenance);
    if (
      !['image/png', 'image/jpeg'].includes(record.mimeType) ||
      record.projectPath !== pathFor(base, record.sha256, record.mimeType) ||
      !assetPath(record.sourcePath) ||
      typeof record.manifestSha256 !== 'string' ||
      !sha.test(record.manifestSha256) ||
      !Number.isSafeInteger(record.bytes) ||
      record.bytes <= 0 ||
      (record.license !== null &&
        (typeof record.license !== 'string' ||
          !record.license.trim() ||
          record.license.length > 4096))
    )
      fail('Invalid owned texture path, provenance or size.');
    const hashes = bindings.get(record.resourceId) ?? new Set<string>();
    if (hashes.has(record.sha256)) fail('Duplicate image revision binding.');
    hashes.add(record.sha256);
    bindings.set(record.resourceId, hashes);
    if (record.bytes > 128 * 1024 * 1024 - encodedBytes)
      fail('Combined imported texture byte budget exceeded.');
    const bytes = read(record.projectPath, 128 * 1024 * 1024 - encodedBytes);
    if (bytes.length !== record.bytes || hash(bytes) !== record.sha256)
      fail('Owned image snapshot integrity mismatch.');
    encodedBytes += bytes.length;
    const media = inspectModelImage(bytes, record.mimeType, inspector);
    decodedBytes += media.decodedBytes;
    if (encodedBytes > 128 * 1024 * 1024 || decodedBytes > 256 * 1024 * 1024)
      fail('Combined imported texture budget exceeded.');
    return { adapterImageIndex, dependencyPath: null, bytes, ...media };
  });
  return {
    records: records as ImportTextureSnapshot[],
    images,
    bindings: bindings as ImportTextureBindings,
  };
}
