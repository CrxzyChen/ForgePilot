import { randomUUID } from 'node:crypto';
import {
  appendFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import type { LibraryStatus } from '../contracts/library-catalog.ts';
import type { SharedAssetSummary } from '../contracts/shared-assets.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { catalogAsset, libraryCatalog } from './catalog.ts';
import { fail, hash, LIBRARY_LIMITS, safeRead } from './files.ts';
import { latestSharedAssets, SharedAssetStore } from './store.ts';

type RecordEntry = { stamp: string; summary: SharedAssetSummary };
type Snapshot = Map<string, RecordEntry>;
type LibraryIndex = {
  root: string;
  records?: Snapshot;
  diskOps: number;
  status?: LibraryStatus;
  queue: Promise<void>;
};
const snapshotVersion = 'shared-library-search/1';

type Delta = { put: [string, RecordEntry][]; remove: string[] };
const emptyDisk = () => ({ records: new Map<string, RecordEntry>(), ops: 0 });

async function restore(file: string) {
  // The profile cache is disposable. A truncated or obsolete snapshot is rebuilt
  // from releases. Nothing in it admits an import, a preview or a publication.
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > 32 * 1024 * 1024) return emptyDisk();
    const lines = (await readFile(file, 'utf8')).split('\n');
    if (lines.pop() !== '') return emptyDisk();
    const disk = emptyDisk();
    for (const line of lines) {
      const body = line.slice(65);
      if (line[64] !== ' ' || hash(body) !== line.slice(0, 64))
        return emptyDisk();
      const delta: Delta = JSON.parse(body);
      for (const key of delta.remove) disk.records.delete(key);
      for (const [key, record] of delta.put) disk.records.set(key, record);
      disk.ops += delta.remove.length + delta.put.length;
    }
    return disk;
  } catch {
    return emptyDisk();
  }
}

async function save(
  file: string,
  directory: string,
  records: Snapshot,
  delta: Delta,
  diskOps: number,
) {
  const operations = diskOps + delta.put.length + delta.remove.length;
  const compact = !diskOps || operations > 2 * records.size;
  const temporary = compact ? file + '.pending-' + randomUUID() : null;
  try {
    await mkdir(directory, { recursive: true });
    const body = JSON.stringify(
      compact ? { put: [...records], remove: [] } : delta,
    );
    const frame = hash(body) + ' ' + body + '\n';
    if (temporary) {
      await writeFile(temporary, frame, { flag: 'wx' });
      await rename(temporary, file);
    } else {
      await appendFile(file, frame);
    }
    return compact ? records.size : operations;
  } catch {
    // A read-only/full profile can still search using its in-memory index.
    return 0;
  } finally {
    if (temporary) await unlink(temporary).catch(() => {});
  }
}

async function scan(
  store: SharedAssetStore,
  before: Snapshot,
  signal: AbortSignal,
) {
  const directory = join(store.root, 'releases');
  assertModelTransactionPaths(store.root, ['releases']);
  const folders = await readdir(directory, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    },
  );
  const next: Snapshot = new Map();
  const delta: Delta = { put: [], remove: [] };
  let count = 0,
    bytes = 0;
  // Separate metadata I/O from loading/validating changed releases. Bound queued
  // directory reads for libraries on slow or networked filesystems.
  for (let offset = 0; offset < folders.length; offset += 24) {
    signal.throwIfAborted();
    await Promise.all(
      folders.slice(offset, offset + 24).map(async (folder) => {
        if (!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name))
          fail('素材版本目录无效。');
        const relative = 'releases/' + folder.name + '/';
        for (const entry of await readdir(join(directory, folder.name), {
          withFileTypes: true,
        })) {
          if (entry.name.includes('.pending-')) continue;
          if (
            !entry.isFile() ||
            !/^r[0-9]{6}\.json$/.test(entry.name) ||
            ++count > LIBRARY_LIMITS.releases
          )
            fail('素材版本索引无效或超过预算。');
          const path = relative + entry.name;
          const absolute = join(store.root, path);
          const stat = await lstat(absolute, { bigint: true });
          const length = Number(stat.size);
          if (
            !stat.isFile() ||
            length > LIBRARY_LIMITS.metadata ||
            (bytes += length) > 64 * 1024 * 1024
          )
            fail('素材索引元数据超过预算。');
          const stamp = [
            stat.dev,
            stat.ino,
            stat.size,
            stat.ctimeNs,
            stat.mtimeNs,
          ].join('/');
          let record = before.get(path);
          if (!record || record.stamp !== stamp) {
            signal.throwIfAborted();
            record = {
              stamp,
              summary: store.releaseSummary(path, safeRead(store.root, path)),
            };
            delta.put.push([path, record]);
          }
          next.set(path, record);
        }
      }),
    );
  }
  for (const key of before.keys()) if (!next.has(key)) delta.remove.push(key);
  return { records: next, delta };
}

/** One projection per connected library. Re-stat immutable releases on access so
 * changes made by another Studio or while Studio was closed are visible too. */
export class LibrarySearchIndex {
  private readonly libraries = new Map<string, LibraryIndex>();
  private readonly directory: string;
  constructor(directory: string) {
    this.directory = directory;
  }

  forget(libraryId: string) {
    this.libraries.delete(libraryId);
  }
  clear() {
    this.libraries.clear();
  }

  read(
    root: string,
    libraryId: string,
    signal: AbortSignal,
  ): Promise<LibraryStatus> {
    let index = this.libraries.get(libraryId);
    if (!index || index.root !== root) {
      index = { root, queue: Promise.resolve(), diskOps: 0 };
      this.libraries.set(libraryId, index);
    }
    const read = index.queue.then(() => this.update(index, libraryId, signal));
    index.queue = read.then(
      () => {},
      () => {},
    );
    return read;
  }

  private async update(
    index: LibraryIndex,
    libraryId: string,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted();
    const store = new SharedAssetStore(index.root);
    if (store.libraryId !== libraryId)
      fail(
        '连接目录中的库身份已变化，请重新连接。',
        'ASSET_LIBRARY_IDENTITY_CHANGED',
      );
    const file = join(
      this.directory,
      hash([snapshotVersion, store.root, libraryId].join('\n')) + '.idx',
    );
    if (!index.records) {
      const disk = await restore(file);
      index.records = disk.records;
      index.diskOps = disk.ops;
    }
    const { records, delta } = await scan(store, index.records, signal);
    const changed = delta.put.length > 0 || delta.remove.length > 0;
    signal.throwIfAborted();
    const catalog = libraryCatalog(store);
    if (!changed && index.status && index.status.catalog.hash === catalog.hash)
      return index.status;
    const previousAssets = new Map(
      index.status?.assets.map((asset) => [asset.assetId, asset]),
    );
    const assets = latestSharedAssets(
      [...records.values()].map((r) => r.summary),
    ).map((asset) => {
      const overlay = catalog.value.assets[asset.assetId];
      const old = previousAssets.get(asset.assetId);
      const tags = overlay?.tags ?? asset.tags;
      if (
        old?.releaseHash === asset.releaseHash &&
        old.name === (overlay?.name ?? asset.name) &&
        old.archived === (overlay?.archived ?? false) &&
        old.tags.length === tags.length &&
        old.tags.every((tag, i) => tag === tags[i])
      )
        return old;
      return catalogAsset(asset, overlay);
    });
    if (changed)
      index.diskOps = await save(
        file,
        this.directory,
        records,
        delta,
        index.diskOps,
      );
    signal.throwIfAborted();
    index.records = records;
    return (index.status = { root: store.root, libraryId, catalog, assets });
  }
}
