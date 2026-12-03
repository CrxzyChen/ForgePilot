import {hasAsciiControl} from '../contracts/ascii-control.ts';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ModelDocumentError } from '../contracts/model-error.ts';

export const MODEL_INPUT_ORIGIN_LIMITS = {
  entries: 256,
  assets: 64,
  metadataFiles: 16,
  fileBytes: 1024 * 1024,
  readBytes: 8 * 1024 * 1024,
  contentBytes: 128 * 1024 * 1024,
} as const;
export type ModelInputOriginPin = {
  contentHash: string;
  path: string;
  sha256: string;
  bytes: number;
};
export type ModelInputOrigins = {
  version: 'model-input-origins/1';
  entries: ModelInputOriginPin[];
};
type Metadata = { path: string; sha256: string; bytes: number };
export type ModelInputOriginAsset = Record<string, unknown> & {
  id: string;
  path: string;
  kind: 'binary';
  mime: 'model/gltf-binary';
  status: 'ready';
  bytes: number;
  sha256: string;
  source: Record<string, unknown>;
};
export type ModelInputOrigin = {
  version: 'model-input-origin/1';
  contentHash: string;
  contentBytes: number;
  assets: { asset: ModelInputOriginAsset; metadata: Metadata[] }[];
};
/** The caller supplies bounded, ownership-checked reads and adds every returned
 * file (including a missing planned receipt) to its transaction/capture guards. */
export type ModelInputOriginRead = (
  path: string,
  maximum: number,
) => Buffer | null;
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const receiptPath = (contentHash: string) =>
  `assets/import-origins/${contentHash}.json`;
function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_INPUT_ORIGIN_INVALID',
    '/inputOrigins',
    message,
  );
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Expected an origin object.');
  return value as Record<string, unknown>;
}
function exact(value: unknown, fields: string[]) {
  const row = object(value);
  if (
    Object.keys(row).length !== fields.length ||
    fields.some((key) => !Object.hasOwn(row, key))
  )
    fail('Unexpected or missing origin fields.');
  return row;
}
function digest(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
    fail('Invalid origin digest.');
}
function size(value: unknown, maximum: number): asserts value is number {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) <= 0 ||
    (value as number) > maximum
  )
    fail('Invalid origin byte budget.');
}
function path(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    !value.startsWith('assets/') ||
    (/[\\:]/.test(value) || hasAsciiControl(value,true)) ||
    value
      .split('/')
      .some((p) => !p || p === '.' || p === '..' || /[. ]$/.test(p))
  )
    fail('Invalid owned origin path.');
}
function metadataPath(value: unknown): asserts value is string {
  path(value);
  if (!value.endsWith('.json') || value.startsWith('assets/import-origins/'))
    fail('Origin metadata must be non-recursive assets JSON.');
}
function parse(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return fail('Invalid origin JSON.');
  }
}
function json(value: unknown): Buffer {
  const bytes = Buffer.from(JSON.stringify(value, null, 2) + '\n');
  if (bytes.length > MODEL_INPUT_ORIGIN_LIMITS.fileBytes)
    fail('Origin receipt exceeds byte budget.');
  return bytes;
}
function boundedRead(read: ModelInputOriginRead): ModelInputOriginRead {
  const cache = new Map<string, Buffer | null>();
  let total = 0;
  return (path, maximum) => {
    if (!cache.has(path)) {
      const bytes = read(path, maximum);
      if (bytes !== null && (!Buffer.isBuffer(bytes) || bytes.length > maximum))
        fail('Origin read exceeds byte budget.');
      total += bytes?.length ?? 0;
      if (total > MODEL_INPUT_ORIGIN_LIMITS.readBytes)
        fail('Origin closure exceeds read budget.');
      cache.set(path, bytes);
    }
    const bytes = cache.get(path)!;
    if (bytes !== null && bytes.length > maximum)
      fail('Origin read exceeds byte budget.');
    return bytes;
  };
}

/** Optional extension only. Unknown/null extensions do not mean no provenance. */
export function parseModelInputOrigins(
  value: unknown,
): ModelInputOrigins | undefined {
  if (value === undefined) return undefined;
  const row = exact(value, ['version', 'entries']);
  if (
    row.version !== 'model-input-origins/1' ||
    !Array.isArray(row.entries) ||
    row.entries.length > MODEL_INPUT_ORIGIN_LIMITS.entries
  )
    fail('Unsupported origin index or entry budget.');
  const seen = new Set<string>();
  const entries = row.entries.map((value) => {
    const pin = exact(value, ['contentHash', 'path', 'sha256', 'bytes']);
    digest(pin.contentHash);
    digest(pin.sha256);
    size(pin.bytes, MODEL_INPUT_ORIGIN_LIMITS.fileBytes);
    if (pin.path !== receiptPath(pin.contentHash) || seen.has(pin.contentHash))
      fail('Conflicting origin index identity/path.');
    seen.add(pin.contentHash);
    return {
      contentHash: pin.contentHash,
      path: receiptPath(pin.contentHash),
      sha256: pin.sha256,
      bytes: pin.bytes,
    };
  });
  return { version: 'model-input-origins/1', entries };
}
function assetRecord(value: unknown): ModelInputOriginAsset {
  const row = object(value);
  const allowed = [
    'id',
    'path',
    'kind',
    'mime',
    'bytes',
    'sha256',
    'status',
    'source',
    'importSettings',
    'importSettingsSha256',
    'provenance',
    'provenanceSha256',
    'provenancePath',
  ];
  if (
    Object.keys(row).some((key) => !allowed.includes(key)) ||
    typeof row.id !== 'string' ||
    row.id.length > 4096 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(row.id) ||
    row.kind !== 'binary' ||
    row.mime !== 'model/gltf-binary' ||
    row.status !== 'ready'
  )
    fail('Expected a complete ready binary GLB asset.');
  path(row.path);
  if (!row.path.endsWith('.glb')) fail('Expected a GLB input.');
  digest(row.sha256);
  size(row.bytes, MODEL_INPUT_ORIGIN_LIMITS.contentBytes);
  const source = object(row.source);
  // Preserve the original generated-source protocol as data, including license,
  // restrictions and approval. This receipt verifies consistency, not authenticity.
  if (
    source.schemaVersion !== '1.0.0' ||
    source.type !== 'generated' ||
    typeof source.license !== 'string' ||
    !source.license ||
    !['human', 'configured-policy'].includes(String(source.reviewedBy))
  )
    fail('Missing generated source/license/review.');
  if (
    row.importSettings !== undefined &&
    typeof row.importSettings !== 'string'
  )
    object(row.importSettings);
  json(row);
  return structuredClone(row) as ModelInputOriginAsset;
}
function metadataRefs(asset: ModelInputOriginAsset) {
  const refs = new Map<string, { digest?: string; provenance: boolean }>();
  for (const [value, expected, provenance] of [
    [asset.provenance, asset.provenanceSha256, true],
    [asset.provenancePath, undefined, true],
    [
      typeof asset.importSettings === 'string'
        ? asset.importSettings
        : undefined,
      asset.importSettingsSha256,
      false,
    ],
  ] as const) {
    if (expected !== undefined) digest(expected);
    if (value === undefined) {
      if (expected !== undefined) fail('Metadata digest has no path.');
      continue;
    }
    metadataPath(value);
    const previous = refs.get(value);
    if (
      [...refs.keys()].some(
        (p) => p !== value && p.toLowerCase() === value.toLowerCase(),
      ) ||
      (previous?.digest && expected && previous.digest !== expected)
    )
      fail('Conflicting metadata identity.');
    refs.set(value, {
      digest: (expected as string | undefined) ?? previous?.digest,
      provenance: provenance || !!previous?.provenance,
    });
  }
  return refs;
}
function inlineSettings(asset: ModelInputOriginAsset, value: unknown) {
  if (
    !asset.importSettings ||
    typeof asset.importSettings !== 'object' ||
    Array.isArray(asset.importSettings)
  )
    fail('Unexplained origin metadata.');
  if (
    Object.hasOwn(asset.importSettings, 'schemaVersion') ||
    Object.hasOwn(asset.importSettings, 'assetId')
  )
    fail('Inline settings collide with metadata identity.');
  if (
    !isDeepStrictEqual(value, {
      schemaVersion: '1.0.0',
      assetId: asset.id,
      ...asset.importSettings,
    })
  )
    fail('Inline import settings metadata differs from the original asset.');
}
function readMetadata(
  asset: ModelInputOriginAsset,
  metadata: Metadata[],
  read: ModelInputOriginRead,
) {
  if (
    !Array.isArray(metadata) ||
    metadata.length > MODEL_INPUT_ORIGIN_LIMITS.metadataFiles
  )
    fail('Origin metadata file budget exceeded.');
  const refs = metadataRefs(asset),
    seen = new Set<string>();
  for (const value of metadata) {
    const pin = exact(value, ['path', 'sha256', 'bytes']);
    metadataPath(pin.path);
    digest(pin.sha256);
    size(pin.bytes, MODEL_INPUT_ORIGIN_LIMITS.fileBytes);
    if (seen.has(pin.path.toLowerCase())) fail('Duplicate origin metadata.');
    seen.add(pin.path.toLowerCase());
    const bytes = read(pin.path, MODEL_INPUT_ORIGIN_LIMITS.fileBytes);
    if (!bytes || bytes.length !== pin.bytes || hash(bytes) !== pin.sha256)
      fail('Origin metadata is missing or changed.');
    const ref = refs.get(pin.path),
      parsed = parse(bytes);
    object(parsed);
    if (ref?.digest && ref.digest !== pin.sha256)
      fail('Asset metadata digest differs from receipt.');
    if (ref?.provenance && !isDeepStrictEqual(parsed, asset.source))
      fail('Provenance differs from the complete asset source.');
    if (!ref) inlineSettings(asset, parsed);
  }
  for (const path of refs.keys())
    if (!seen.has(path.toLowerCase())) fail('Receipt omits asset metadata.');
}
function readReceipt(
  pin: ModelInputOriginPin,
  read: ModelInputOriginRead,
): ModelInputOrigin {
  const bytes = read(pin.path, MODEL_INPUT_ORIGIN_LIMITS.fileBytes);
  if (!bytes || bytes.length !== pin.bytes || hash(bytes) !== pin.sha256)
    fail('Indexed origin receipt is missing or changed.');
  const row = exact(parse(bytes), [
    'version',
    'contentHash',
    'contentBytes',
    'assets',
  ]);
  if (
    row.version !== 'model-input-origin/1' ||
    row.contentHash !== pin.contentHash ||
    !Array.isArray(row.assets) ||
    !row.assets.length ||
    row.assets.length > MODEL_INPUT_ORIGIN_LIMITS.assets
  )
    fail('Invalid origin receipt version/identity/asset budget.');
  size(row.contentBytes, MODEL_INPUT_ORIGIN_LIMITS.contentBytes);
  const ids = new Set<string>(),
    paths = new Set<string>();
  const assets = row.assets.map((value) => {
    const entry = exact(value, ['asset', 'metadata']),
      asset = assetRecord(entry.asset);
    if (
      asset.sha256 !== row.contentHash ||
      asset.bytes !== row.contentBytes ||
      ids.has(asset.id) ||
      paths.has(asset.path.toLowerCase())
    )
      fail('Conflicting origin asset identity/content.');
    ids.add(asset.id);
    paths.add(asset.path.toLowerCase());
    readMetadata(asset, entry.metadata as Metadata[], read);
    return { asset, metadata: structuredClone(entry.metadata) as Metadata[] };
  });
  return {
    version: 'model-input-origin/1',
    contentHash: pin.contentHash,
    contentBytes: row.contentBytes,
    assets,
  };
}

/** Only the selected owned content closure is read. All index entries are shape-
 * checked; unrelated indexed receipts do not become shared package dependencies. */
export function readModelInputOrigin(
  index: ModelInputOrigins | undefined,
  contentHash: string,
  contentBytes: number,
  read: ModelInputOriginRead,
): ModelInputOrigin | undefined {
  digest(contentHash);
  size(contentBytes, MODEL_INPUT_ORIGIN_LIMITS.contentBytes);
  const pin = parseModelInputOrigins(index)?.entries.find(
    (pin) => pin.contentHash === contentHash,
  );
  if (!pin) return undefined;
  const receipt = readReceipt(pin, boundedRead(read));
  if (receipt.contentBytes !== contentBytes)
    fail('Owned content length differs from origin.');
  return receipt;
}

/** Plan only. No input file, manifest, descriptor or metadata is written/deleted.
 * Existing receipts are pinned and validated before an append; an unindexed file
 * is a conflict, never implicitly adopted. Extra metadata paths must be explicit
 * exact copies of inline settings, not a directory scan or recursive JSON graph. */
export function planModelInputOriginArchive(
  inputOrigins: unknown,
  values: readonly Record<string, unknown>[],
  readInput: ModelInputOriginRead,
  extraMetadata: ReadonlyMap<string, readonly string[]> = new Map(),
) {
  if (!values.length || values.length > MODEL_INPUT_ORIGIN_LIMITS.assets)
    fail('Invalid selected origin asset count.');
  const index = parseModelInputOrigins(inputOrigins) ?? {
    version: 'model-input-origins/1' as const,
    entries: [],
  };
  const read = boundedRead(readInput),
    receipts = new Map<string, ModelInputOrigin>();
  const identities = new Map<string, ModelInputOriginAsset>(),
    paths = new Map<string, string>();
  const register = (asset: ModelInputOriginAsset) => {
    const prior = identities.get(asset.id),
      pathId = paths.get(asset.path.toLowerCase());
    if (
      (prior && !isDeepStrictEqual(prior, asset)) ||
      (pathId !== undefined && pathId !== asset.id)
    )
      fail('Origin identity/path conflicts with retained history.');
    identities.set(asset.id, asset);
    paths.set(asset.path.toLowerCase(), asset.id);
  };
  for (const pin of index.entries) {
    const receipt = readReceipt(pin, read);
    for (const row of receipt.assets) register(row.asset);
    receipts.set(pin.contentHash, receipt);
  }
  const selected = new Set<string>(),
    selectedPaths = new Set<string>(),
    changed = new Set<string>();
  for (const value of values) {
    const asset = assetRecord(value);
    if (selected.has(asset.id) || selectedPaths.has(asset.path.toLowerCase()))
      fail('Duplicate selected origin asset.');
    selected.add(asset.id);
    selectedPaths.add(asset.path.toLowerCase());
    register(asset);
    const refs = metadataRefs(asset),
      extras = extraMetadata.get(asset.id) ?? [];
    if (
      new Set(extras.map((path) => path.toLowerCase())).size !== extras.length
    )
      fail('Duplicate explicit metadata.');
    for (const path of extras) {
      metadataPath(path);
      if (refs.has(path)) fail('Extra metadata duplicates a direct reference.');
      refs.set(path, { provenance: false });
    }
    if (refs.size > MODEL_INPUT_ORIGIN_LIMITS.metadataFiles)
      fail('Origin metadata file budget exceeded.');
    const metadata = [...refs.keys()].sort().map((path) => {
      const bytes = read(path, MODEL_INPUT_ORIGIN_LIMITS.fileBytes);
      if (!bytes) fail('Origin metadata is missing.');
      return { path, sha256: hash(bytes), bytes: bytes.length };
    });
    readMetadata(asset, metadata, read);
    let receipt = receipts.get(asset.sha256);
    if (!receipt) {
      receipt = {
        version: 'model-input-origin/1',
        contentHash: asset.sha256,
        contentBytes: asset.bytes,
        assets: [],
      };
      receipts.set(asset.sha256, receipt);
    }
    if (receipt.contentBytes !== asset.bytes)
      fail('Origin content length conflict.');
    const prior = receipt.assets.find((row) => row.asset.id === asset.id);
    if (prior) {
      if (!isDeepStrictEqual(prior, { asset, metadata }))
        fail('Existing origin asset metadata changed.');
    } else {
      receipt.assets.push({ asset, metadata });
      if (receipt.assets.length > MODEL_INPUT_ORIGIN_LIMITS.assets)
        fail('Origin asset budget exceeded.');
      changed.add(asset.sha256);
    }
  }
  for (const id of extraMetadata.keys())
    if (!selected.has(id)) fail('Extra metadata names an unselected asset.');
  if (receipts.size > MODEL_INPUT_ORIGIN_LIMITS.entries)
    fail('Origin index budget exceeded.');
  const writes = [...changed].sort().map((contentHash) => {
    const path = receiptPath(contentHash),
      before = read(path, MODEL_INPUT_ORIGIN_LIMITS.fileBytes);
    const old = index.entries.find((pin) => pin.contentHash === contentHash);
    if (!old && before !== null)
      fail('Unindexed origin receipt already exists.');
    const after = json(receipts.get(contentHash));
    const pin = { contentHash, path, sha256: hash(after), bytes: after.length };
    if (old) index.entries[index.entries.indexOf(old)] = pin;
    else index.entries.push(pin);
    return { path, before, after };
  });
  return { inputOrigins: index, writes, receipts: [...receipts.values()] };
}
