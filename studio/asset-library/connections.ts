import type {
  LibraryConnection,
  LibraryConnections,
} from '../contracts/library-catalog.ts';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { replaceFileAtomically } from '../workspace/atomic-rename.ts';
import {
  fail,
  hash,
  json,
  optionalRead,
  parseJson,
  semantic,
} from './files.ts';
import { SharedAssetStore } from './store.ts';

const path = 'shared-asset-connections.json';

/** User preference only. No library assets and no project versions are owned here. */
export class LibraryConnectionRegistry {
  readonly root: string;
  private migrationFailure: string | undefined;
  constructor(root: string, defaultRoot?: string) {
    mkdirSync(root, { recursive: true });
    this.root = root;
    try {
      this.migrate(defaultRoot);
    } catch (error) {
      // Bad legacy preferences must not prevent Studio itself from starting.
      // Keep the original file intact and expose the failure in the manager.
      this.migrationFailure = String(error);
    }
  }
  private migrate(defaultRoot?: string) {
    const root = this.root;
    if (existsSync(join(root, path))) return;
    const legacy = optionalRead(root, 'shared-asset-location.json', 4096);
    let initialRoot = defaultRoot;
    if (!initialRoot && legacy) {
      const previous = parseJson<{ version: number; root: string }>(legacy);
      if (
        previous.version !== 1 ||
        typeof previous.root !== 'string' ||
        !isAbsolute(previous.root)
      )
        fail('旧素材库位置无效，未迁移。');
      initialRoot = previous.root;
    }
    if (!initialRoot && existsSync(join(root, 'shared-assets/library.json')))
      initialRoot = join(root, 'shared-assets');
    if (initialRoot && existsSync(join(initialRoot, 'library.json'))) {
      const store = new SharedAssetStore(initialRoot);
      this.save(null, [
        {
          libraryId: store.libraryId,
          root: store.root,
          name: store.root.split(/[\\/]/).at(-1)!,
        },
      ]);
    }
  }
  snapshot() {
    const bytes = optionalRead(this.root, path, 128 * 1024);
    if (!bytes && this.migrationFailure)
      fail(
        `旧素材库连接迁移失败，原文件未修改。请修复 ${join(this.root, 'shared-asset-location.json')} 后重新启动 Studio：${this.migrationFailure}`,
        'ASSET_LIBRARY_MIGRATION_FAILED',
      );
    const value: LibraryConnections = bytes
      ? parseJson(bytes)
      : { version: 'shared-asset-connections/1', connections: [] };
    if (
      value.version !== 'shared-asset-connections/1' ||
      !Array.isArray(value.connections) ||
      value.connections.length > 64
    )
      fail('素材库连接配置无效。');
    const identities = new Set<string>(),
      paths = new Set<string>();
    for (const item of value.connections) {
      semantic(item.libraryId);
      if (
        typeof item.root !== 'string' ||
        !isAbsolute(item.root) ||
        typeof item.name !== 'string' ||
        !item.name.trim() ||
        item.name.length > 256 ||
        identities.has(item.libraryId) ||
        paths.has(resolve(item.root).toLowerCase())
      )
        fail('素材库连接配置重复或无效。');
      identities.add(item.libraryId);
      paths.add(resolve(item.root).toLowerCase());
    }
    return { hash: bytes ? hash(bytes) : null, connections: value.connections };
  }
  get(libraryId: string) {
    const entry = this.snapshot().connections.find(
      (c) => c.libraryId === libraryId,
    );
    if (!entry) fail('素材库未连接。', 'ASSET_LIBRARY_NOT_CONNECTED');
    return entry;
  }
  private save(expectedHash: string | null, connections: LibraryConnection[]) {
    if (this.snapshot().hash !== expectedHash)
      fail('连接列表已变化，请刷新。', 'ASSET_LIBRARY_CONNECTION_CONFLICT');
    if (connections.length > 64) fail('最多连接 64 个素材库。');
    const temporary = join(this.root, path + '.pending-' + randomUUID());
    try {
      writeFileSync(
        temporary,
        json({ version: 'shared-asset-connections/1', connections }),
        { flag: 'wx' },
      );
      replaceFileAtomically(temporary, join(this.root, path));
    } finally {
      rmSync(temporary, { force: true });
    }
    return this.snapshot();
  }
  connect(
    entry: LibraryConnection,
    expectedHash: string | null,
    relocate?: string,
  ) {
    const current = this.snapshot();
    if (expectedHash !== current.hash)
      fail('连接列表已变化，请刷新。', 'ASSET_LIBRARY_CONNECTION_CONFLICT');
    semantic(entry.libraryId);
    if (!isAbsolute(entry.root)) fail('素材库必须使用绝对路径。');
    const same = current.connections.find(
      (c) => c.libraryId === entry.libraryId,
    );
    if (relocate && (!same || relocate !== entry.libraryId))
      fail('重新定位的库身份不符。');
    if (same && !relocate)
      fail(
        '该身份的库已连接；移动库请使用重新定位。',
        'ASSET_LIBRARY_DUPLICATE',
      );
    if (
      current.connections.some(
        (c) =>
          c.libraryId !== entry.libraryId &&
          resolve(c.root).toLowerCase() === resolve(entry.root).toLowerCase(),
      )
    )
      fail('同一目录已经连接。');
    return this.save(expectedHash, [
      ...current.connections.filter((c) => c !== same),
      entry,
    ]);
  }
  disconnect(libraryId: string, expectedHash: string | null) {
    const current = this.snapshot();
    if (!current.connections.some((c) => c.libraryId === libraryId))
      fail('素材库未连接。');
    return this.save(
      expectedHash,
      current.connections.filter((c) => c.libraryId !== libraryId),
    );
  }
}
