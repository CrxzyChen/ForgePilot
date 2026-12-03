import type { SharedAssetRecord } from '../contracts/shared-assets.ts';
import {
  digest,
  fail,
  hash,
  LIBRARY_LIMITS,
  parseJson,
  semantic,
} from './files.ts';

function metadataPath(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('assets/') ||
    !value.endsWith('.json') ||
    /[\\:]/.test(value) ||
    Array.from(value).some((c) => c.charCodeAt(0) < 32) ||
    value
      .split('/')
      .some(
        (part) => !part || part === '.' || part === '..' || /[. ]$/.test(part),
      )
  )
    fail('来源元数据必须是明确的项目 assets JSON 路径。');
}
function add(
  paths: Map<string, string | undefined>,
  path: unknown,
  expected: unknown,
) {
  metadataPath(path);
  if (expected !== undefined) digest(expected);
  const previous = paths.get(path);
  if (previous !== undefined && expected !== undefined && previous !== expected)
    fail('来源元数据摘要冲突。');
  if (
    !paths.has(path) &&
    [...paths.keys()].some((key) => key.toLowerCase() === path.toLowerCase())
  )
    fail('来源元数据路径大小写冲突。');
  paths.set(path, expected ?? previous);
  if (paths.size > LIBRARY_LIMITS.files) fail('来源元数据超过文件数预算。');
}

/** Original direct fields retain their meaning. Inline source descriptions and
 * historical sourcePath strings are never filesystem dependencies. */
export function sharedMetadataReferences(asset: SharedAssetRecord) {
  const paths = new Map<string, string | undefined>();
  for (const [path, expected] of [
    [asset.provenance, asset.provenanceSha256],
    [asset.provenancePath, undefined],
    [
      typeof asset.importSettings === 'string'
        ? asset.importSettings
        : undefined,
      asset.importSettingsSha256,
    ],
  ]) {
    if (expected !== undefined) digest(expected);
    if (path === undefined) {
      if (expected !== undefined) fail('来源元数据摘要缺少路径。');
      continue;
    }
    add(paths, path, expected);
  }
  return paths;
}

/** Resolve one explicit current origin, not a generic JSON graph.
 * Only asset.provenancePath may introduce shared-asset-origin/1.sourceMetadata.
 * Its rows name the current copied file and its exact digest. sourcePath is
 * historical text only. Children (including old origin files) remain opaque
 * original JSON bytes, so repeated installation flattens the current closure
 * without rewriting or following historical paths. No provenance authenticity
 * beyond byte/hash consistency is claimed.
 * The caller owns bounded reads, project guards and whole-package accounting.
 * Expansion is explicitly selected by effect/release6. Historical audio/release4
 * and animation/release5 keep their original direct-file package contract. */
export function resolveSharedMetadata(
  asset: SharedAssetRecord,
  read: (path: string) => Buffer,
  expandCurrentOrigin = false,
) {
  const paths = sharedMetadataReferences(asset);
  const loaded = new Map<string, { bytes: Buffer; value: unknown }>();
  let total = 0;
  const inspect = (path: string, expected: string | undefined) => {
    let item = loaded.get(path);
    if (!item) {
      const bytes = read(path);
      if (!Buffer.isBuffer(bytes) || bytes.length > LIBRARY_LIMITS.metadata)
        fail('来源元数据缺失或超过预算：' + path);
      total += bytes.length;
      if (total > LIBRARY_LIMITS.bytes) fail('来源元数据超过总字节预算。');
      item = { bytes, value: parseJson(bytes) };
      loaded.set(path, item);
    }
    const actual = hash(item.bytes);
    if (expected !== undefined && actual !== expected)
      fail('来源元数据摘要不符：' + path);
    add(paths, path, actual);
    return item.value;
  };
  // Freeze the original roots: discovered rows must not recursively become roots.
  const roots = Array.from(paths);
  for (const [path, expected] of roots) inspect(path, expected);
  const currentPath = asset.provenancePath;
  const current =
    typeof currentPath === 'string'
      ? loaded.get(currentPath)?.value
      : undefined;
  if (
    expandCurrentOrigin &&
    current &&
    typeof current === 'object' &&
    !Array.isArray(current) &&
    (current as Record<string, unknown>).version === 'shared-asset-origin/1' &&
    Object.hasOwn(current, 'sourceMetadata')
  ) {
    const rows = (current as Record<string, unknown>).sourceMetadata;
    if (!Array.isArray(rows) || rows.length > LIBRARY_LIMITS.files)
      fail('当前来源元数据清单无效或超过预算。');
    // Validate the complete declared list before reading any discovered child.
    for (const value of rows) {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).length !== 3 ||
        !['sourcePath', 'path', 'sha256'].every((key) =>
          Object.hasOwn(value, key),
        )
      )
        fail('当前来源元数据清单字段无效。');
      const row = value as Record<string, unknown>;
      metadataPath(row.sourcePath);
      metadataPath(row.path);
      digest(row.sha256);
      if (row.path.toLowerCase() === currentPath!.toLowerCase())
        fail('当前来源元数据不能引用自身。');
      add(paths, row.path, row.sha256);
    }
    for (const [path, expected] of paths) inspect(path, expected);
  }
  return paths;
}

/** Static model recapture inherits data from its explicit current library
 * origin, not from arbitrary historical paths. This does NOT enable the
 * effect/release6 sourceMetadata dependency expansion for older releases.
 * The caller guards the origin and optional lock bytes. Missing locks permit
 * detached provenance, not a claim of verified installation ownership. */
export function readStaticModelOrigin(
  asset: SharedAssetRecord,
  read: (path: string) => Buffer,
  readLock: () => Buffer | null,
): Record<string, unknown>[] | undefined {
  if (asset.kind !== 'mesh' || typeof asset.provenancePath !== 'string')
    return undefined;
  const path = asset.provenancePath;
  if (!/^assets\/provenance\/library-[a-f0-9]{24}\.json$/.test(path))
    return undefined;
  const bytes = read(path);
  if (bytes.length > LIBRARY_LIMITS.metadata) fail('模型来源超过元数据预算。');
  const row = parseJson<Record<string, unknown>>(bytes);
  const required = [
    'version',
    'libraryId',
    'assetId',
    'revision',
    'releaseHash',
    'sourceProject',
    'provenance',
  ];
  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    row.version !== 'shared-asset-origin/1' ||
    required.some((key) => !Object.hasOwn(row, key)) ||
    Object.keys(row).some(
      (key) => !required.includes(key) && key !== 'sourceMetadata',
    )
  )
    fail('当前模型库来源版本或字段无效。');
  semantic(row.libraryId);
  semantic(row.assetId);
  digest(row.releaseHash);
  if (
    !Number.isSafeInteger(row.revision) ||
    (row.revision as number) < 1 ||
    (row.revision as number) > 999999 ||
    path !==
      `assets/provenance/library-${hash(row.libraryId + '/' + row.assetId).slice(0, 24)}.json`
  )
    fail('模型库来源身份与拥有路径不符。');
  if (row.sourceProject !== null) {
    const project = row.sourceProject as Record<string, unknown>;
    if (
      !project ||
      typeof project !== 'object' ||
      Array.isArray(project) ||
      Object.keys(project).length !== 2 ||
      typeof project.id !== 'string' ||
      !project.id ||
      project.id.length > 4096 ||
      typeof project.name !== 'string' ||
      !project.name ||
      project.name.length > 4096
    )
      fail('模型库来源工程信息无效。');
  }
  if (
    !Array.isArray(row.provenance) ||
    row.provenance.length > LIBRARY_LIMITS.files ||
    row.provenance.some(
      (value) => !value || typeof value !== 'object' || Array.isArray(value),
    )
  )
    fail('模型库来源记录无效或超过预算。');
  if (row.sourceMetadata !== undefined) {
    if (
      !Array.isArray(row.sourceMetadata) ||
      row.sourceMetadata.length > LIBRARY_LIMITS.files
    )
      fail('模型库来源 metadata 清单无效。');
    const paths = new Set<string>();
    for (const value of row.sourceMetadata) {
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).length !== 3 ||
        !['sourcePath', 'path', 'sha256'].every((key) =>
          Object.hasOwn(value, key),
        )
      )
        fail('模型库来源 metadata 字段无效。');
      const metadata = value as Record<string, unknown>;
      metadataPath(metadata.sourcePath);
      metadataPath(metadata.path);
      digest(metadata.sha256);
      if (
        paths.has(metadata.path.toLowerCase()) ||
        metadata.path.toLowerCase() === path.toLowerCase()
      )
        fail('模型库来源 metadata 身份重复或递归。');
      paths.add(metadata.path.toLowerCase());
      // Shape-only historical data here: never read either path in this mode.
    }
  }
  const lockBytes = readLock();
  if (lockBytes !== null) {
    if (lockBytes.length > LIBRARY_LIMITS.metadata)
      fail('模型安装锁超过预算。');
    const lock = parseJson<{
      version: string;
      installations: Record<string, unknown>[];
    }>(lockBytes);
    if (
      !lock ||
      ![
        'shared-asset-lock/1',
        'shared-asset-lock/2',
        'shared-asset-lock/3',
        'shared-asset-lock/4',
        'shared-asset-lock/5',
      ].includes(lock.version) ||
      !Array.isArray(lock.installations) ||
      lock.installations.length > LIBRARY_LIMITS.files ||
      lock.installations.some(
        (value) => !value || typeof value !== 'object' || Array.isArray(value),
      )
    )
      fail('模型安装锁版本或结构无效。');
    const owners = lock.installations.filter(
      (value) =>
        value.libraryId === row.libraryId && value.assetId === row.assetId,
    );
    const claims = lock.installations.filter(
      (value) =>
        value.assets &&
        typeof value.assets === 'object' &&
        Object.hasOwn(value.assets, asset.id),
    );
    const owner = owners[0];
    if (
      owners.length !== 1 ||
      claims.length !== 1 ||
      claims[0] !== owner ||
      !owner ||
      !['model', 'animation', 'effect'].includes(String(owner.kind)) ||
      owner.revision !== row.revision ||
      owner.releaseHash !== row.releaseHash ||
      !Array.isArray(owner.files) ||
      owner.files.length > LIBRARY_LIMITS.files
    )
      fail('当前模型来源与安装锁所有者不符。');
    digest((owner.assets as Record<string, unknown>)[asset.id]);
    const pins = owner.files.filter(
      (value) => value && typeof value === 'object' && value.path === path,
    );
    if (
      pins.length !== 1 ||
      pins[0].bytes !== bytes.length ||
      pins[0].sha256 !== hash(bytes)
    )
      fail('当前模型来源与安装锁摘要不符。');
  }
  return structuredClone(row.provenance) as Record<string, unknown>[];
}
