import { createHash } from 'node:crypto';
import * as nodeModule from 'node:module';
import {
  lstat,
  mkdir,
  opendir,
  readFile,
  realpath,
  rename,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

export const NATIVE_COMPILE_CACHE_LIMITS = Object.freeze({
  bytes: 8 * 1024 * 1024,
  files: 1024,
  traversalEntries: 4096,
  traversalDepth: 2,
});
export type NativeCompileCacheLease = {
  directory: string;
  release(): Promise<void>;
};
/** Trusted host port. This is never part of a project, SDK or task payload. */
export type NativeCompileCachePort = {
  lease(): NativeCompileCacheLease | undefined;
};
type File = { path: string; parent: string; bytes: number; writtenAt: number };
type Receipt = {
  identity: 'managed-native-compile-cache/1';
  available: boolean;
  reason: string | null;
  activeProducers: number;
  maintenance: boolean;
  retention: 'UNAVAILABLE' | 'UNSETTLED' | 'WITHIN_BUDGET';
  observedAfterCloseBytes: number | null;
  observedAfterCloseFiles: number | null;
  retainedBytes: number | null;
  retainedFiles: number | null;
  removedFiles: number;
  limits: typeof NATIVE_COMPILE_CACHE_LIMITS;
  hits: 'NOT_INSTRUMENTED';
  transientWrites: 'NOT_ENFORCED';
};
const within = (base: string, target: string) => {
  const child = relative(base, target);
  return child !== '' && !child.startsWith('..') && !isAbsolute(child);
};

/** Created only by the endpoint winner after Windows process guard installation. */
export class NativeCompileCacheOwner implements NativeCompileCachePort {
  readonly directory: string;
  readonly #root: string;
  readonly #ownership: string;
  #available = false;
  #reason: string | null = 'NOT_INITIALIZED';
  #active = 0;
  #maintenance: Promise<void> | undefined;
  #observedBytes: number | null = null;
  #observedFiles: number | null = null;
  #retainedBytes: number | null = null;
  #retainedFiles: number | null = null;
  #removed = 0;
  private constructor(root: string, ownership: string) {
    this.#root = root;
    this.#ownership = ownership;
    this.directory = join(root, 'data');
  }

  static async open(endpoint: string, storageDirectory: string) {
    const identity = createHash('sha256').update(endpoint).digest('hex');
    const expected = JSON.stringify({ version: 1, endpointHash: identity });
    let base: string;
    try {
      base = await realpath(storageDirectory);
    } catch (error) {
      const unavailable = new NativeCompileCacheOwner(
        resolve(storageDirectory, `fp-node-code-${identity.slice(0, 24)}`),
        expected,
      );
      unavailable.#disable(error);
      return unavailable;
    }
    const root = resolve(base, `fp-node-code-${identity.slice(0, 24)}`);
    const owner = new NativeCompileCacheOwner(root, expected);
    if (
      process.platform !== 'win32' ||
      typeof nodeModule.getCompileCacheDir !== 'function'
    ) {
      owner.#reason = 'RUNTIME_OWNERSHIP_UNAVAILABLE';
      return owner;
    }
    try {
      if (!within(base, root)) throw Error('Cache boundary');
      await mkdir(root, { recursive: true, mode: 0o700 });
      await owner.#assertDirectory(root);
      const marker = join(root, '.owner.json'),
        pending = join(root, '.owner.pending');
      try {
        const stat = await lstat(marker);
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          stat.nlink !== 1 ||
          stat.size > 256 ||
          (await readFile(marker, 'utf8')) !== expected
        )
          throw Error('Cache ownership');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        const entries: string[] = [];
        for await (const entry of await opendir(root)) {
          entries.push(entry.name);
          if (entries.length > 1) throw Error('Non-empty unowned cache');
        }
        if (entries.length) {
          if (entries[0] !== '.owner.pending')
            throw Error('Non-empty unowned cache');
          const stat = await lstat(pending);
          if (
            !stat.isFile() ||
            stat.isSymbolicLink() ||
            stat.nlink !== 1 ||
            stat.size > 256 ||
            !expected.startsWith(await readFile(pending, 'utf8'))
          )
            throw Error('Cache ownership interruption');
        }
        await writeFile(pending, expected, {
          flag: entries.length ? 'w' : 'wx',
          mode: 0o600,
        });
        await rename(pending, marker);
      }
      for await (const entry of await opendir(root)) {
        if (
          !['.owner.json', '.status.json', '.status.pending', 'data'].includes(
            entry.name,
          ) ||
          entry.isSymbolicLink()
        )
          throw Error('Unknown cache root content');
        if (entry.name !== 'data') {
          const stat = await lstat(join(root, entry.name));
          if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384)
            throw Error('Cache metadata');
        }
      }
      await mkdir(owner.directory, { mode: 0o700 }).catch(
        (e: NodeJS.ErrnoException) => {
          if (e.code !== 'EEXIST') throw e;
        },
      );
      await owner.#assertDirectory(owner.directory);
      owner.#available = true;
      owner.#reason = null;
      await owner.#trim();
    } catch (error) {
      owner.#disable(error);
    }
    return owner;
  }

  snapshot(): Receipt {
    return {
      identity: 'managed-native-compile-cache/1',
      available: this.#available,
      reason: this.#reason,
      activeProducers: this.#active,
      maintenance: this.#maintenance !== undefined,
      retention: !this.#available
        ? 'UNAVAILABLE'
        : this.#active || this.#maintenance
          ? 'UNSETTLED'
          : 'WITHIN_BUDGET',
      observedAfterCloseBytes: this.#observedBytes,
      observedAfterCloseFiles: this.#observedFiles,
      retainedBytes: this.#retainedBytes,
      retainedFiles: this.#retainedFiles,
      removedFiles: this.#removed,
      limits: NATIVE_COMPILE_CACHE_LIMITS,
      hits: 'NOT_INSTRUMENTED',
      transientWrites: 'NOT_ENFORCED',
    };
  }

  lease(): NativeCompileCacheLease | undefined {
    if (!this.#available || this.#maintenance) return undefined;
    this.#active++;
    let released: Promise<void> | undefined;
    return {
      directory: this.directory,
      release: () => {
        if (released) return released;
        this.#active--;
        if (this.#active) return (released = Promise.resolve());
        this.#maintenance = this.#trim()
          .catch((error) => {
            this.#disable(error);
          })
          .finally(() => {
            this.#maintenance = undefined;
          });
        return (released = this.#maintenance);
      },
    };
  }

  #disable(error: unknown) {
    this.#available = false;
    this.#reason =
      error instanceof Error
        ? error.message.slice(0, 512)
        : 'CACHE_UNAVAILABLE';
  }
  async #assertDirectory(path: string) {
    const stat = await lstat(path);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (await realpath(path)) !== path
    )
      throw Error('Cache directory changed or linked');
  }
  async #assertOwnership() {
    await this.#assertDirectory(this.#root);
    const marker = join(this.#root, '.owner.json'),
      stat = await lstat(marker);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size > 256 ||
      (await readFile(marker, 'utf8')) !== this.#ownership
    )
      throw Error('Cache ownership changed');
    for await (const entry of await opendir(this.#root)) {
      if (
        !['.owner.json', '.status.json', '.status.pending', 'data'].includes(
          entry.name,
        ) ||
        entry.isSymbolicLink()
      )
        throw Error('Unknown cache root content');
      if (entry.name !== 'data') {
        const metadata = await lstat(join(this.#root, entry.name));
        if (!metadata.isFile() || metadata.nlink !== 1 || metadata.size > 16384)
          throw Error('Cache metadata changed');
      }
    }
  }
  async #trim() {
    await this.#assertOwnership();
    await this.#assertDirectory(this.directory);
    const files: File[] = [],
      parents: string[] = [];
    let entries = 0;
    const admitEntry = () => {
      if (++entries > NATIVE_COMPILE_CACHE_LIMITS.traversalEntries)
        throw Error('Cache traversal limit');
    };
    for await (const version of await opendir(this.directory)) {
      admitEntry();
      if (
        !version.isDirectory() ||
        version.isSymbolicLink() ||
        !/^v\d+\.\d+\.\d+-[a-z0-9_]+-[a-f0-9]{8}$/u.test(version.name)
      )
        throw Error('Unknown native cache generation');
      const parent = join(this.directory, version.name);
      await this.#assertDirectory(parent);
      parents.push(parent);
      for await (const entry of await opendir(parent)) {
        admitEntry();
        if (
          !entry.isFile() ||
          entry.isSymbolicLink() ||
          !/^[a-f0-9]{8}$/u.test(entry.name)
        )
          throw Error('Unknown native cache file');
        const path = join(parent, entry.name),
          stat = await lstat(path);
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          stat.nlink !== 1 ||
          !within(this.directory, path)
        )
          throw Error('Cache file changed or linked');
        files.push({ path, parent, bytes: stat.size, writtenAt: stat.mtimeMs });
      }
    }
    let bytes = files.reduce((sum, f) => sum + f.bytes, 0),
      count = files.length,
      removed = 0;
    this.#observedBytes = bytes;
    this.#observedFiles = count;
    files.sort(
      (a, b) => a.writtenAt - b.writtenAt || a.path.localeCompare(b.path),
    );
    for (const file of files) {
      if (
        bytes <= NATIVE_COMPILE_CACHE_LIMITS.bytes &&
        count <= NATIVE_COMPILE_CACHE_LIMITS.files
      )
        break;
      await this.#assertOwnership();
      await this.#assertDirectory(this.directory);
      await this.#assertDirectory(file.parent);
      await unlink(file.path);
      bytes -= file.bytes;
      count--;
      removed++;
    }
    for (const parent of parents)
      await rmdir(parent).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOTEMPTY' && e.code !== 'EEXIST') throw e;
      });
    this.#retainedBytes = bytes;
    this.#retainedFiles = count;
    this.#removed = removed;
    const receipt = {
      ...this.snapshot(),
      maintenance: false,
      retention: 'WITHIN_BUDGET',
      scope: 'LAST_SETTLED_RETENTION_ONLY_NOT_LIVE_WRITER_STATE',
    };
    const pending = join(this.#root, '.status.pending'),
      target = join(this.#root, '.status.json');
    for (const path of [pending, target]) {
      try {
        const stat = await lstat(path);
        if (
          !stat.isFile() ||
          stat.isSymbolicLink() ||
          stat.nlink !== 1 ||
          stat.size > 16384
        )
          throw Error('Cache status path changed');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
    await writeFile(pending, JSON.stringify(receipt), { mode: 0o600 });
    await rename(pending, target);
  }
}
