import { createHash } from "node:crypto";
import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ProjectError } from "../../contracts/project.ts";
import { WORKSPACE_FINGERPRINT_EXCLUDED as EXCLUDED } from "../workspace-fingerprint.ts";

export const CHANGESET_SOURCE_BUDGET = Object.freeze({
  bytes: 64 * 1024 * 1024,
  files: 4096,
  directories: 8192,
  depth: 128,
});
export type SourceEntry = {
  path: string;
  name: string;
  relativePath: string;
  stats: Stats;
};
export type Inventory = { files: SourceEntry[]; directories: SourceEntry[] };
const fail = (code: string, path: string) =>
  new ProjectError(
    code,
    "ChangeSet 源码快照无法准入，请检查源码预算、文件类型或外部修改。",
    { path, budget: CHANGESET_SOURCE_BUDGET },
  );
const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`);
};
const order = (entries: SourceEntry[]) => {
  // libuv's Windows scandir preserves native order. POSIX scandir uses strcmp.
  if (process.platform !== "win32")
    entries.sort((a, b) =>
      Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)),
    );
  return entries;
};
function admission(deferBytes = false) {
  let files = 0,
    directories = 0,
    declaredBytes = 0;
  return (entry: SourceEntry, depth: number) => {
    const { stats, relativePath: path } = entry;
    if (stats.isSymbolicLink() || (!stats.isFile() && !stats.isDirectory()))
      throw fail("CHANGESET_SOURCE_KIND_UNSUPPORTED", path);
    if (stats.isDirectory()) {
      if (
        ++directories > CHANGESET_SOURCE_BUDGET.directories ||
        depth > CHANGESET_SOURCE_BUDGET.depth
      )
        throw fail("CHANGESET_SOURCE_TRAVERSAL_BUDGET_EXCEEDED", path);
    } else {
      if (++files > CHANGESET_SOURCE_BUDGET.files)
        throw fail("CHANGESET_SOURCE_FILE_BUDGET_EXCEEDED", path);
      declaredBytes += stats.size;
      if (
        !Number.isSafeInteger(declaredBytes) ||
        (!deferBytes && declaredBytes > CHANGESET_SOURCE_BUDGET.bytes)
      )
        throw fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", path);
    }
  };
}
export function inventorySync(root: string, deferBytes = false): Inventory {
  const result: Inventory = { files: [], directories: [] },
    admit = admission(deferBytes);
  const canonical = realpathSync(root);
  const entry = (path: string): SourceEntry => {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink())
      throw fail("CHANGESET_SOURCE_KIND_UNSUPPORTED", relative(root, path));
    if (!inside(canonical, realpathSync(path)))
      throw fail("CHANGESET_SOURCE_KIND_UNSUPPORTED", relative(root, path));
    return {
      path,
      name: relative(root, path).split(sep).at(-1) ?? "",
      relativePath: relative(root, path).replaceAll("\\", "/"),
      stats,
    };
  };
  const walk = (directory: SourceEntry, depth: number) => {
    result.directories.push(directory);
    const handle = opendirSync(directory.path),
      entries: SourceEntry[] = [];
    try {
      for (let next = handle.readSync(); next; next = handle.readSync()) {
        if (next.isDirectory() && EXCLUDED.has(next.name)) continue;
        const item = entry(join(directory.path, next.name));
        admit(item, depth + 1);
        entries.push(item);
      }
    } finally {
      handle.closeSync();
    }
    for (const item of order(entries))
      if (item.stats.isDirectory()) walk(item, depth + 1);
      else result.files.push(item);
  };
  const initial = entry(root);
  admit(initial, 0);
  walk(initial, 0);
  return result;
}
export async function inventoryAsync(
  root: string,
  signal?: AbortSignal,
  deferBytes = false,
): Promise<Inventory> {
  const result: Inventory = { files: [], directories: [] },
    admit = admission(deferBytes);
  signal?.throwIfAborted();
  const canonical = await realpath(root);
  const entry = async (path: string): Promise<SourceEntry> => {
    signal?.throwIfAborted();
    const stats = await lstat(path);
    if (stats.isSymbolicLink())
      throw fail("CHANGESET_SOURCE_KIND_UNSUPPORTED", relative(root, path));
    if (!inside(canonical, await realpath(path)))
      throw fail("CHANGESET_SOURCE_KIND_UNSUPPORTED", relative(root, path));
    return {
      path,
      name: relative(root, path).split(sep).at(-1) ?? "",
      relativePath: relative(root, path).replaceAll("\\", "/"),
      stats,
    };
  };
  const walk = async (directory: SourceEntry, depth: number): Promise<void> => {
    signal?.throwIfAborted();
    result.directories.push(directory);
    const handle = await opendir(directory.path),
      entries: SourceEntry[] = [];
    try {
      for (let next = await handle.read(); next; next = await handle.read()) {
        signal?.throwIfAborted();
        if (next.isDirectory() && EXCLUDED.has(next.name)) continue;
        const item = await entry(join(directory.path, next.name));
        admit(item, depth + 1);
        entries.push(item);
      }
    } finally {
      await handle.close();
    }
    for (const item of order(entries))
      if (item.stats.isDirectory()) await walk(item, depth + 1);
      else result.files.push(item);
  };
  const initial = await entry(root);
  admit(initial, 0);
  await walk(initial, 0);
  return result;
}
function assertDescriptor(entry: SourceEntry, actual: Stats): void {
  if (
    !actual.isFile() ||
    actual.dev !== entry.stats.dev ||
    actual.ino !== entry.stats.ino
  )
    throw fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
  if (actual.size > CHANGESET_SOURCE_BUDGET.bytes)
    throw fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", entry.relativePath);
  if (
    actual.size !== entry.stats.size ||
    actual.mtimeMs !== entry.stats.mtimeMs ||
    actual.ctimeMs !== entry.stats.ctimeMs
  )
    throw fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
}
function actualBudget() {
  let bytes = 0;
  return {
    nextRead: () =>
      Math.min(64 * 1024, CHANGESET_SOURCE_BUDGET.bytes - bytes + 1),
    charge(count: number, path: string) {
      bytes += count;
      if (bytes > CHANGESET_SOURCE_BUDGET.bytes)
        throw fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", path);
    },
  };
}
const fingerprint = (entries: Array<[string, string]>) =>
  createHash("sha256").update(JSON.stringify(entries)).digest("hex");
function readSource(
  root: string,
  retain: boolean,
  destination?: string,
  admitted?: Inventory,
) {
  const inventory = admitted ?? inventorySync(root),
    files = new Map<string, Buffer>(),
    hashes: Array<[string, string]> = [];
  const scratch = Buffer.allocUnsafe(64 * 1024),
    budget = actualBudget();
  if (destination) {
    if (inside(resolve(root), resolve(destination)))
      throw new ProjectError(
        "CHANGESET_PREVIEW_ROOT_INVALID",
        "Preview requires an isolated project copy.",
      );
    for (const directory of inventory.directories)
      mkdirSync(join(destination, directory.relativePath), {
        recursive: true,
        mode: directory.stats.mode,
      });
  }
  for (const entry of inventory.files) {
    const fd = openSync(entry.path, "r"),
      hash = createHash("sha256"),
      chunks: Buffer[] = [];
    let fileBytes = 0;
    try {
      assertDescriptor(entry, fstatSync(fd));
      for (;;) {
        const count = readSync(fd, scratch, 0, budget.nextRead(), null);
        if (!count) break;
        budget.charge(count, entry.relativePath);
        fileBytes += count;
        const bytes = scratch.subarray(0, count);
        hash.update(bytes);
        if (retain) chunks.push(Buffer.from(bytes));
      }
      assertDescriptor(entry, fstatSync(fd));
      if (fileBytes !== entry.stats.size)
        throw fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
    } finally {
      closeSync(fd);
    }
    hashes.push([entry.relativePath, hash.digest("hex")]);
    if (retain) {
      const bytes = Buffer.concat(chunks, fileBytes);
      files.set(entry.relativePath, bytes);
      if (destination)
        writeFileSync(join(destination, entry.relativePath), bytes, {
          mode: entry.stats.mode,
        });
    }
  }
  return { files, fingerprint: fingerprint(hashes) };
}
/** Invocation-owned before image, also the exact bytes copied into the candidate. */
export function captureChangeSetSource(root: string, destination?: string) {
  return readSource(root, true, destination);
}
export function fingerprintChangeSetSource(root: string): string {
  return readSource(root, false).fingerprint;
}
/** Internal v2 reuse after the same inventory limits and total source bytes were admitted. */
export function captureInventoriedChangeSetSource(
  root: string,
  inventory: Inventory,
  destination?: string,
) {
  return readSource(root, true, destination, inventory);
}
export function fingerprintInventoriedChangeSetSource(
  root: string,
  inventory: Inventory,
) {
  return readSource(root, false, undefined, inventory).fingerprint;
}
/** Parent verification stays asynchronous and retains no whole-source buffers. */
export async function fingerprintChangeSetSourceAsync(
  root: string,
  signal?: AbortSignal,
): Promise<string> {
  return fingerprintInventoriedChangeSetSourceAsync(
    await inventoryAsync(root, signal),
    signal,
  );
}
export async function fingerprintInventoriedChangeSetSourceAsync(
  inventory: Inventory,
  signal?: AbortSignal,
): Promise<string> {
  const hashes: Array<[string, string]> = [];
  const scratch = Buffer.allocUnsafe(64 * 1024),
    budget = actualBudget();
  for (const entry of inventory.files) {
    signal?.throwIfAborted();
    const file = await open(entry.path, "r"),
      hash = createHash("sha256");
    let fileBytes = 0;
    try {
      assertDescriptor(entry, await file.stat());
      for (;;) {
        signal?.throwIfAborted();
        const { bytesRead } = await file.read(
          scratch,
          0,
          budget.nextRead(),
          null,
        );
        if (!bytesRead) break;
        budget.charge(bytesRead, entry.relativePath);
        fileBytes += bytesRead;
        hash.update(scratch.subarray(0, bytesRead));
      }
      assertDescriptor(entry, await file.stat());
      if (fileBytes !== entry.stats.size)
        throw fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
    } finally {
      await file.close();
    }
    hashes.push([entry.relativePath, hash.digest("hex")]);
  }
  signal?.throwIfAborted();
  return fingerprint(hashes);
}
