import type { SharedAssetSummary } from '../contracts/shared-assets.ts';
import type {
  LibraryCatalog,
  LibraryCatalogEdit,
  LibraryStatus,
  LibraryDeletionInventory,
} from '../contracts/library-catalog.ts';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { basename, join, parse } from 'node:path';
import type { SharedAssetStore } from './store.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import {
  fail,
  hash,
  json,
  LIBRARY_LIMITS,
  parseJson,
  putImmutable,
  safeRead,
  semantic,
} from './files.ts';

const catalogPath = (revision: number) =>
  `catalog/r${String(revision).padStart(6, '0')}.json`;
function name(value: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 256)
    fail('名称应为 1–256 个字符。');
  return value.trim();
}
function validateCatalog(
  value: LibraryCatalog,
  libraryId: string,
  revision: number,
) {
  if (
    !value ||
    value.version !== 'shared-asset-catalog/1' ||
    value.libraryId !== libraryId ||
    value.revision !== revision ||
    typeof value.description !== 'string' ||
    value.description.length > 2048 ||
    !value.assets ||
    typeof value.assets !== 'object' ||
    Array.isArray(value.assets)
  )
    fail('素材库目录元数据无效。');
  name(value.name);
  for (const [id, asset] of Object.entries(value.assets)) {
    semantic(id);
    name(asset.name);
    if (
      !Array.isArray(asset.tags) ||
      asset.tags.length > 16 ||
      asset.tags.some((t) => typeof t !== 'string' || t.length > 64) ||
      typeof asset.archived !== 'boolean'
    )
      fail('素材目录记录无效。');
  }
  return value;
}

/** Immutable catalog revisions provide CAS, history and crash-safe publication without a mutable project index. */
export function libraryCatalog(store: SharedAssetStore) {
  assertModelTransactionPaths(store.root, ['catalog']);
  const names = existsSync(join(store.root, 'catalog'))
    ? readdirSync(join(store.root, 'catalog'))
        .filter((n) => !n.includes('.pending-'))
        .sort()
    : [];
  if (
    names.length > LIBRARY_LIMITS.releases ||
    names.some((n, i) => n !== `r${String(i + 1).padStart(6, '0')}.json`)
  )
    fail('素材库目录历史损坏或超过预算。');
  if (!names.length)
    return {
      hash: null,
      value: {
        version: 'shared-asset-catalog/1',
        libraryId: store.libraryId,
        revision: 0,
        previousHash: null,
        name: basename(store.root),
        description: '',
        assets: {},
        event: null,
      } as LibraryCatalog,
    };
  const bytes = safeRead(store.root, catalogPath(names.length));
  const value = validateCatalog(
    parseJson<LibraryCatalog>(bytes),
    store.libraryId,
    names.length,
  );
  const previousHash =
    names.length > 1
      ? hash(safeRead(store.root, catalogPath(names.length - 1)))
      : null;
  if (value.previousHash !== previousHash) fail('素材库目录历史链不符。');
  return { hash: hash(bytes), value };
}

export function editLibraryCatalog(
  store: SharedAssetStore,
  input: LibraryCatalogEdit,
) {
  const current = libraryCatalog(store);
  if (input.expectedHash !== current.hash)
    fail('素材库目录已变化，请刷新后重试。', 'ASSET_LIBRARY_CATALOG_CONFLICT');
  const next = structuredClone(current.value);
  if (input.operation === 'library.edit') {
    next.name = name(input.name);
    if (
      typeof input.description !== 'string' ||
      input.description.length > 2048
    )
      fail('库说明超过预算。');
    next.description = input.description;
  } else {
    semantic(input.assetId);
    const asset = store.revisions(input.assetId)[0];
    if (!asset) fail('素材不存在。');
    const record = next.assets[input.assetId] ?? {
      name: asset.name,
      tags: asset.tags,
      archived: false,
    };
    if (input.operation === 'asset.edit') {
      record.name = name(input.name);
      if (
        !Array.isArray(input.tags) ||
        input.tags.length > 16 ||
        input.tags.some((t) => typeof t !== 'string' || t.length > 64)
      )
        fail('素材标签无效。');
      record.tags = input.tags;
    } else if (input.operation === 'asset.archive') record.archived = true;
    else if (input.operation === 'asset.restore') record.archived = false;
    else fail('未知的目录操作。');
    next.assets[input.assetId] = record;
  }
  next.revision++;
  next.previousHash = current.hash;
  next.event = {
    operation: input.operation,
    ...('assetId' in input ? { assetId: input.assetId } : {}),
    at: new Date().toISOString(),
  };
  const bytes = json(next);
  if (
    bytes.length > LIBRARY_LIMITS.metadata ||
    next.revision > LIBRARY_LIMITS.releases
  )
    fail('库目录或版本历史超过预算。');
  putImmutable(store.root, catalogPath(next.revision), bytes);
  return { hash: hash(bytes), value: next };
}

export function catalogAsset(asset: SharedAssetSummary, record?: LibraryCatalog['assets'][string]) {
  const entry = { ...asset, ...record, archived: record?.archived ?? false };
  return { ...entry, searchText: `${entry.name} ${entry.tags.join(' ')} ${entry.assetId}`.toLowerCase() };
}
export function libraryStatus(store: SharedAssetStore): LibraryStatus {
  const catalog = libraryCatalog(store);
  return {
    root: store.root,
    libraryId: store.libraryId,
    catalog,
    assets: store
      .list()
      .map((asset) => catalogAsset(asset, catalog.value.assets[asset.assetId])),
  };
}

/** Recycle only this library's owned tree, never an arbitrary selected folder. No links or in-flight writes. */
export function libraryDeletionInventory(store: SharedAssetStore): LibraryDeletionInventory {
  if (
    parse(store.root).root === store.root ||
    lstatSync(store.root).isSymbolicLink()
  )
    fail('不能删除根目录或链接。');
  const files: Array<{
    path: string;
    bytes: number;
    mtimeMs: number;
    ctimeMs: number;
    ino: number;
  }> = [];
  const directories = new Set([
    'blobs',
    'blobs/sha256',
    'releases',
    'drafts',
    'catalog',
  ]);
  function visit(path = '') {
    assertModelTransactionPaths(store.root, path ? [path] : ['library.json']);
    for (const entry of readdirSync(join(store.root, path), {
      withFileTypes: true,
    })) {
      const relative = path ? path + '/' + entry.name : entry.name;
      assertModelTransactionPaths(store.root, [relative]);
      if (entry.isSymbolicLink()) fail('库中包含链接，无法安全删除。');
      if (entry.isDirectory()) {
        if (
          !directories.has(relative) &&
          !/^releases\/[a-f0-9]{64}$/.test(relative)
        )
          fail('库中包含非库目录，拒绝删除：' + relative);
        visit(relative);
      } else {
        if (
          !entry.isFile() ||
          !/^(library\.json|blobs\/sha256\/[a-f0-9]{64}|releases\/[a-f0-9]{64}\/r[0-9]{6}\.json|drafts\/[a-f0-9]{64}\.json|catalog\/r[0-9]{6}\.json)$/.test(
            relative,
          )
        )
          fail('库中包含外部文件或未完成写入，拒绝删除：' + relative);
        if (files.length >= 16384) fail('删除清单超过预算。');
        const stat = lstatSync(join(store.root, relative));
        files.push({
          path: relative,
          bytes: stat.size,
          mtimeMs: stat.mtimeMs,
          ctimeMs: stat.ctimeMs,
          ino: stat.ino,
        });
      }
    }
  }
  visit();
  files.sort((a, b) => a.path.localeCompare(b.path));
  const catalog = libraryCatalog(store);
  return {
    libraryId: store.libraryId,
    root: store.root,
    name: catalog.value.name,
    files: files.length,
    bytes: files.reduce((n, f) => n + f.bytes, 0),
    inventoryHash: hash(
      json({
        libraryId: store.libraryId,
        root: store.root,
        catalogHash: catalog.hash,
        files,
      }),
    ),
  };
}
