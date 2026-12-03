import { RESOURCE_BUDGET_PATH } from "../../contracts/resource-budget.ts";
import { resolveProjectResourceBudget } from "../../resource-validation/resource-budget.ts";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  writeSync,
  type Stats,
} from "node:fs";
import { open } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ProjectError } from "../../contracts/project.ts";
import { AUTHORING_DATA_SNAPSHOT_BUDGET, animationSnapshotDescriptor, registerAnimationSnapshotData, registerPublishedModelData, type AuthoringDataFile } from './authoring-data-snapshot.ts';
import {
  NATIVE_RESOURCE_LIMITS,
  isNativeResourceProjectVersion,
  readNativeResourceCatalog,
} from "../../compiler/native-resource-catalog.ts";
import {
  validateNativeSceneCatalog,
  type NativeSceneCatalog,
} from "../../compiler/native-scene-catalog.ts";
import {
  CHANGESET_SOURCE_BUDGET,
  captureInventoriedChangeSetSource,
  fingerprintInventoriedChangeSetSource,
  fingerprintInventoriedChangeSetSourceAsync,
  inventorySync,
  inventoryAsync,
  type SourceEntry,
} from "./source-snapshot.ts";

// Optional Studio authoring profile. The packaged native catalogue keeps its own limit.
const assetProfilePath = "settings/asset-authoring.json";

/** A project can accumulate imports before its next ChangeSet. Only the isolated
 * profile upgrade may inspect that larger baseline, pinned to its original bytes. */
export type AssetHistoryUpgrade = string | { target: "studio-asset-authoring/25" | "studio-asset-authoring/26" | "studio-asset-authoring/27" | "studio-asset-authoring/28" | "studio-asset-authoring/29" | "studio-asset-authoring/30" | "studio-asset-authoring/31"; baseHash: string };
const previousByteProfile = new Map<string, string>([
  ["studio-asset-authoring/27", "studio-asset-authoring/26"],
  ["studio-asset-authoring/29", "studio-asset-authoring/28"],
  ["studio-asset-authoring/30", "studio-asset-authoring/29"],
  ["studio-asset-authoring/31", "studio-asset-authoring/30"],
]);
export function isHistoryByteUpgrade(upgrade: AssetHistoryUpgrade): boolean {
  return typeof upgrade === "object" && previousByteProfile.has(upgrade.target);
}
export function assetHistoryUpgradeBase(operations: ReadonlyArray<{ command: string; input?: Record<string, unknown> }>): AssetHistoryUpgrade | undefined {
  const op = operations[0];
  if (operations.length !== 1 || op?.command !== "project.file.write") return;
  const input = op.input;
  if (input?.path !== assetProfilePath || typeof input.content !== "string" || input.content.length > 256
    || typeof input.baseHash !== "string" || !/^[a-f0-9]{64}$/u.test(input.baseHash)) return;
  try {
    const requested = JSON.parse(input.content);
    if (!requested || Object.keys(requested).length !== 1) return;
    if (requested.version === "studio-asset-authoring/24") return input.baseHash;
    if (requested.version === "studio-asset-authoring/25" || requested.version === "studio-asset-authoring/26" || requested.version === "studio-asset-authoring/28" || previousByteProfile.has(requested.version))
      return {target: requested.version, baseHash: input.baseHash};
  } catch { /* Normal project validation reports malformed content. */ }
}
const authoringSnapshotMiB = new Map<string, number>([
  ["studio-asset-authoring/2", 320],
  ["studio-asset-authoring/3", 384],
  ["studio-asset-authoring/4", 448],
  ["studio-asset-authoring/5", 512],
  ["studio-asset-authoring/6", 576],
  ["studio-asset-authoring/7", 640],
  ["studio-asset-authoring/8", 640],
  ["studio-asset-authoring/9", 704],
  ["studio-asset-authoring/10", 768],
  ["studio-asset-authoring/11", 832],
  ["studio-asset-authoring/12", 832],
  ["studio-asset-authoring/13", 864],
  ["studio-asset-authoring/14", 864],
  ["studio-asset-authoring/15", 872],
  ["studio-asset-authoring/16", 872],
  ["studio-asset-authoring/17", 896],
  ["studio-asset-authoring/18", 896],
  ["studio-asset-authoring/19", 912],
  ["studio-asset-authoring/20", 924],
  ["studio-asset-authoring/21", 932],
  ["studio-asset-authoring/22", 940],
  ["studio-asset-authoring/23", 1536],
  ["studio-asset-authoring/24", 1536],
  ["studio-asset-authoring/25", 1536],
  ["studio-asset-authoring/26", 1536],
  ["studio-asset-authoring/27", 1792],
  ["studio-asset-authoring/28", 1792],
  ["studio-asset-authoring/29", 1920],
  ["studio-asset-authoring/30", 2048],
  ["studio-asset-authoring/31", 2304],
]);
const CHUNK = 64 * 1024,
  METADATA = 1024 * 1024;
const ownedImportDescriptor =
  /^models\/imports\/[a-f0-9]{64}\/model\.import\.json$/u;
// Match ModelImportService's existing descriptor bound; other metadata stays 1 MiB.
const metadataLimit = (path: string) =>
  animationSnapshotDescriptor.test(path) ? 4 * METADATA : ownedImportDescriptor.test(path) ? 2 * METADATA : METADATA;
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const fail = (code: string, path: string, sourceLimit: number = CHANGESET_SOURCE_BUDGET.bytes): never => {
  throw new ProjectError(code, "ChangeSet 资产与源码快照无法准入。", {
    path,
    sourceBudget: sourceLimit === CHANGESET_SOURCE_BUDGET.bytes
      ? CHANGESET_SOURCE_BUDGET : {...CHANGESET_SOURCE_BUDGET, bytes: sourceLimit},
    assetBudget: NATIVE_RESOURCE_LIMITS,
  });
};
const inside = (root: string, path: string) => {
  const p = relative(root, path);
  return !isAbsolute(p) && p !== ".." && !p.startsWith(`..${sep}`);
};
const total = (files: SourceEntry[]) =>
  files.reduce((n, e) => n + e.stats.size, 0);
// Keep the former small-snapshot path's threshold independent of admission
// capacity. Increasing editable-source capacity must not skip the asset
// classification/hash checks already required for projects above32 MiB.
const INLINE_SNAPSHOT_BYTES = 32 * 1024 * 1024;
const inlineSnapshot = (files: SourceEntry[]) =>
  total(files) <=
  (files.some((entry) => entry.relativePath === "scripts/runtime.json")
    ? INLINE_SNAPSHOT_BYTES
    : CHANGESET_SOURCE_BUDGET.bytes);
function versionedMetadataPaths(files: Map<string, SourceEntry>) {
  return [...files.keys()].filter(path => path === 'assets/asset-manifest.json' || animationSnapshotDescriptor.test(path));
}
function declaresVersionedData(path: string, bytes: Buffer): boolean {
  const value = metadataJson(bytes, path) as Record<string, unknown> | null;
  if (animationSnapshotDescriptor.test(path)) return value?.schemaVersion === '2.0.0';
  return Array.isArray(value?.assets) && value.assets.some((asset: { source?: { type?: unknown; schemaVersion?: unknown } } | null) =>
    asset?.source?.type === 'model-recipe' && asset.source.schemaVersion === '1.2.0');
}
function hasVersionedData(files: Map<string, SourceEntry>) {
  return files.has(assetProfilePath) || versionedMetadataPaths(files).some(path => declaresVersionedData(path, bytesSync(metadataEntry(files, path), metadataLimit(path))));
}
async function hasVersionedDataAsync(files: Map<string, SourceEntry>, signal?: AbortSignal) {
  if (files.has(assetProfilePath)) return true;
  for (const path of versionedMetadataPaths(files)) {
    signal?.throwIfAborted();
    if (declaresVersionedData(path, await metadataAsync(metadataEntry(files, path), signal))) return true;
  }
  return false;
}
function descriptor(entry: SourceEntry, actual: Stats, limit: number) {
  if (
    !actual.isFile() ||
    actual.dev !== entry.stats.dev ||
    actual.ino !== entry.stats.ino ||
    actual.size !== entry.stats.size ||
    actual.mtimeMs !== entry.stats.mtimeMs ||
    actual.ctimeMs !== entry.stats.ctimeMs
  )
    fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
  if (actual.size > limit)
    fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", entry.relativePath);
}
function metadataEntry(files: Map<string, SourceEntry>, path: string, limit = metadataLimit(path)) {
  const entry = files.get(path);
  if (!entry || entry.stats.size > limit)
    fail("CHANGESET_ASSET_METADATA_INVALID", path);
  return entry!;
}
function bytesSync(entry: SourceEntry, limit: number): Buffer {
  const fd = openSync(entry.path, "r"),
    scratch = Buffer.allocUnsafe(CHUNK),
    chunks: Buffer[] = [];
  let count = 0;
  try {
    descriptor(entry, fstatSync(fd), limit);
    for (;;) {
      const n = readSync(
        fd,
        scratch,
        0,
        Math.min(CHUNK, limit - count + 1),
        null,
      );
      if (!n) break;
      count += n;
      if (count > limit)
        fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", entry.relativePath);
      chunks.push(Buffer.from(scratch.subarray(0, n)));
    }
    descriptor(entry, fstatSync(fd), limit);
    if (count !== entry.stats.size)
      fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
    return Buffer.concat(chunks, count);
  } finally {
    closeSync(fd);
  }
}
async function metadataAsync(entry: SourceEntry, signal?: AbortSignal, limit = metadataLimit(entry.relativePath)) {
  const file = await open(entry.path, "r"),
    scratch = Buffer.allocUnsafe(CHUNK),
    chunks: Buffer[] = [];
  let count = 0;
  try {
    descriptor(entry, await file.stat(), limit);
    for (;;) {
      signal?.throwIfAborted();
      const { bytesRead: n } = await file.read(
        scratch,
        0,
        Math.min(CHUNK, limit - count + 1),
        null,
      );
      if (!n) break;
      count += n;
      if (count > limit)
        fail("CHANGESET_ASSET_METADATA_INVALID", entry.relativePath);
      chunks.push(Buffer.from(scratch.subarray(0, n)));
    }
    descriptor(entry, await file.stat(), limit);
    if (count !== entry.stats.size)
      fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
    return Buffer.concat(chunks, count);
  } finally {
    await file.close();
  }
}
function metadataJson(bytes: Buffer, path: string): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return fail("CHANGESET_ASSET_METADATA_INVALID", path);
  }
}
type MetadataRequest = string | { path: "assets/asset-manifest.json"; limit: number };
function metadataRead(files: Map<string, SourceEntry>, request: MetadataRequest) {
  const path = typeof request === 'string' ? request : request.path;
  const limit = typeof request === 'string' ? metadataLimit(path) : request.limit;
  return { entry: metadataEntry(files, path, limit), limit };
}
/** The generator shares exact catalog semantics between sync candidate and async parent. */
function* selection(
  root: string,
  files: Map<string, SourceEntry>,
  authoring: Map<string, AuthoringDataFile>,
  upgradeBase?: AssetHistoryUpgrade,
): Generator<MetadataRequest, { assets: Map<string, string>; snapshotLimit: number; sourceLimit: number }, Buffer> {
  let snapshotLimit: number = NATIVE_RESOURCE_LIMITS.totalBytes;
  let sourceLimit: number = CHANGESET_SOURCE_BUDGET.bytes;
  let expandedCatalog = false;
  let expandedHistoryManifest = false;
  let authoringEntries: number = NATIVE_RESOURCE_LIMITS.entries;
  if (files.has(assetProfilePath)) {
    const profileBytes = yield assetProfilePath;
    const profile = metadataJson(profileBytes, assetProfilePath) as {version?: unknown} | null;
    const mib = typeof profile?.version === "string" ? authoringSnapshotMiB.get(profile.version) : undefined;
    if (!profile || mib === undefined || Object.keys(profile).length !== 1)
      return fail("CHANGESET_ASSET_METADATA_INVALID", assetProfilePath);
    const upgradeHistoryBytes = typeof upgradeBase === "object" &&
      previousByteProfile.get(upgradeBase.target) === profile.version &&
      upgradeBase.baseHash === hash(profileBytes);
    snapshotLimit = (upgradeHistoryBytes ? authoringSnapshotMiB.get(upgradeBase.target)! : mib) * 1024 * 1024;
    const expandedHistoryEntries = profile.version === "studio-asset-authoring/31" || profile.version === "studio-asset-authoring/30" || profile.version === "studio-asset-authoring/29" || profile.version === "studio-asset-authoring/28" ||
      (profile.version === "studio-asset-authoring/27" && typeof upgradeBase === "object" &&
       upgradeBase.target === "studio-asset-authoring/28" && upgradeBase.baseHash === hash(profileBytes));
    expandedHistoryManifest = expandedHistoryEntries || profile.version === "studio-asset-authoring/27" || profile.version === "studio-asset-authoring/26" ||
      (profile.version === "studio-asset-authoring/25" && typeof upgradeBase === "object" &&
       upgradeBase.target === "studio-asset-authoring/26" && upgradeBase.baseHash === hash(profileBytes));
    expandedCatalog = expandedHistoryManifest || ["studio-asset-authoring/23", "studio-asset-authoring/24", "studio-asset-authoring/25"].includes(String(profile.version));
    // This profile widens aggregate editable-source history; individual reads retain their existing bounds.
    const currentEntryAllowance = expandedCatalog || ["studio-asset-authoring/18", "studio-asset-authoring/19", "studio-asset-authoring/20", "studio-asset-authoring/21", "studio-asset-authoring/22"].includes(String(profile.version));
    const expandedSource = currentEntryAllowance || profile.version === "studio-asset-authoring/16" || profile.version === "studio-asset-authoring/17";
    if (expandedSource) sourceLimit = 80 * 1024 * 1024;
    if (expandedHistoryEntries) authoringEntries = 3072;
    else if (expandedHistoryManifest || profile.version === "studio-asset-authoring/25" ||
      (profile.version === "studio-asset-authoring/24" && typeof upgradeBase === "object" &&
       upgradeBase.target === "studio-asset-authoring/25" && upgradeBase.baseHash === hash(profileBytes))) authoringEntries = 2304;
    else if (profile.version === "studio-asset-authoring/24" ||
      (profile.version === "studio-asset-authoring/23" && upgradeBase === hash(profileBytes))) authoringEntries = 2048;
    else if (currentEntryAllowance) authoringEntries = 1792;
    else if (expandedSource || profile.version === "studio-asset-authoring/14" || profile.version === "studio-asset-authoring/15") authoringEntries = 1664;
    else if (profile.version === "studio-asset-authoring/12" || profile.version === "studio-asset-authoring/13") authoringEntries = 1536;
    else if (["studio-asset-authoring/8", "studio-asset-authoring/9", "studio-asset-authoring/10", "studio-asset-authoring/11"].includes(String(profile.version))) authoringEntries = 1280;
  }
  const manifests = new Set(["scripts/runtime.json"]),
    assets = new Map<string, string>();
  if (files.has("scripts/scenes.json")) {
    const sceneCatalog = metadataJson(
      yield "scripts/scenes.json",
      "scripts/scenes.json",
    ) as NativeSceneCatalog;
    for (const path of validateNativeSceneCatalog(root, sceneCatalog).values())
      manifests.add(path);
  }
  for (const path of manifests) {
    const manifest = metadataJson(yield path, path) as {
      version?: unknown;
      resource_catalog?: unknown;
    };
    if (!isNativeResourceProjectVersion(manifest?.version))
      fail("CHANGESET_ASSET_METADATA_INVALID", path);
    if (manifest.resource_catalog === undefined) continue;
    if (typeof manifest.resource_catalog !== "string")
      fail("CHANGESET_ASSET_METADATA_INVALID", path);
    const catalogPath = manifest.resource_catalog as string;
    const catalogBytes = yield catalogPath;
    metadataJson(catalogBytes, catalogPath);
    const catalog = catalogBytes.toString("utf8");
    for (const asset of readNativeResourceCatalog(
      catalogPath,
      manifest.version,
      () => catalog,
    )) {
      const expected = asset.derivedHash ?? asset.sourceHash;
      if (
        !files.has(asset.projectPath) ||
        (assets.has(asset.projectPath) &&
          assets.get(asset.projectPath) !== expected)
      )
        fail("NATIVE_RESOURCE_HASH_MISMATCH", asset.projectPath);
      assets.set(asset.projectPath, expected);
    }
  }
  // The separate allowance can only be consumed by authoring inputs. Each
  // admitted runtime path has its exact inventoried size checked again on read.
  if (snapshotLimit !== NATIVE_RESOURCE_LIMITS.totalBytes) {
    if (authoringEntries > NATIVE_RESOURCE_LIMITS.entries && assets.size > NATIVE_RESOURCE_LIMITS.entries)
      fail("CHANGESET_ASSET_METADATA_INVALID", "scripts/runtime.json");
    const catalogLimit = expandedCatalog && files.has(RESOURCE_BUDGET_PATH)
      ? resolveProjectResourceBudget(metadataJson(yield RESOURCE_BUDGET_PATH, RESOURCE_BUDGET_PATH)).limits.catalogSourceBytes
      : undefined;
    let publishedBytes = 0;
    for (const path of assets.keys()) {
      publishedBytes += files.get(path)!.stats.size;
      if (publishedBytes > (catalogLimit ?? NATIVE_RESOURCE_LIMITS.totalBytes)) fail("CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED", path);
    }
  }
  // Authoring imports and model texture inputs are assets even before a runtime
  // catalog references them. Text/IR never receives a binary budget exemption.
  const assetManifest = "assets/asset-manifest.json";
  if (files.has(assetManifest)) {
    const manifestRequest: MetadataRequest = expandedHistoryManifest ? {path: assetManifest, limit: 2 * METADATA} : assetManifest;
    const manifest = metadataJson(yield manifestRequest, assetManifest) as {
      schemaVersion?: unknown;
      assets?: unknown;
    };
    if (
      manifest?.schemaVersion !== "1.0.0" ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.length > 50000
    )
      fail("CHANGESET_ASSET_METADATA_INVALID", assetManifest);
    for (const value of manifest.assets as unknown[]) {
      if (!value || typeof value !== "object" || Array.isArray(value))
        fail("CHANGESET_ASSET_METADATA_INVALID", assetManifest);
      const entry = value as Record<string, unknown>,
        path = entry.path;
      registerPublishedModelData(files, authoring, entry);
      if (entry.status !== "ready" || typeof path !== "string") continue;
      const binary =
        (entry.kind === "image" && /\.(png|jpe?g|webp)$/u.test(path)) ||
        (entry.kind === "audio" && /\.(wav|ogg|mp3|flac)$/u.test(path)) ||
        (["mesh", "binary"].includes(String(entry.kind)) &&
          path.endsWith(".glb"));
      if (!binary) continue;
      if (
        !path.startsWith("assets/") ||
        !files.has(path) ||
        typeof entry.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/u.test(entry.sha256) ||
        entry.bytes !== files.get(path)!.stats.size ||
        (assets.has(path) && assets.get(path) !== entry.sha256)
      )
        fail("CHANGESET_ASSET_METADATA_INVALID", path);
      assets.set(path, entry.sha256 as string);
      if (assets.size > authoringEntries)
        fail("CHANGESET_ASSET_METADATA_INVALID", assetManifest);
    }
  }
  // Editable imports own immutable copies outside assets/. Charge their
  // descriptor-declared binaries to the same asset limits, not the IR budget.
  // This only classifies transport; model admission still validates the import.
  for (const descriptorPath of files.keys()) {
    if (animationSnapshotDescriptor.test(descriptorPath)) {
      registerAnimationSnapshotData(files, authoring, descriptorPath, metadataJson(yield descriptorPath, descriptorPath));
      continue;
    }
    if (!ownedImportDescriptor.test(descriptorPath)) continue;
    const value = metadataJson(yield descriptorPath, descriptorPath) as Record<
      string,
      unknown
    >;
    const base = descriptorPath.slice(0, -"/model.import.json".length);
    if (
      !value ||
      value.schemaVersion !== "1.0.0" ||
      value.kind !== "imported-mesh" ||
      !["forgepilot-gltf/1", "forgepilot-gltf/2", "forgepilot-obj/1"].includes(
        String(value.importerVersion),
      ) ||
      typeof value.importId !== "string" ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value.importId) ||
      base !== `models/imports/${hash(Buffer.from(value.importId))}` ||
      value.units !== "meters" ||
      value.coordinateSystem !== "right-handed-y-up" ||
      value.mappingPath !== `${base}/identities.json` ||
      value.overridesPath !== `${base}/overrides.json` ||
      !Array.isArray(value.sources) ||
      !value.sources.length ||
      value.sources.length > 256
    )
      fail("CHANGESET_ASSET_METADATA_INVALID", descriptorPath);
    const seen = new Set<string>();
    for (const source of value.sources as Record<string, unknown>[]) {
      if (
        !source ||
        typeof source !== "object" ||
        Array.isArray(source) ||
        typeof source.path !== "string" ||
        /[\\:]/u.test(source.path) ||
        source.path.split("/").some((p) => !p || p === "." || p === "..") ||
        source.projectPath !== `${base}/source/${source.path}` ||
        seen.has(source.projectPath as string)
      )
        fail("CHANGESET_ASSET_METADATA_INVALID", descriptorPath);
      const path = source.projectPath as string;
      seen.add(path);
      if (
        !files.has(path) ||
        source.bytes !== files.get(path)!.stats.size ||
        typeof source.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/u.test(source.sha256)
      )
        fail("CHANGESET_ASSET_METADATA_INVALID", path);
      // glTF JSON, OBJ/MTL text and other authoring sources keep source limits.
      if (!/\.(glb|bin|png|jpe?g|webp)$/iu.test(source.path as string))
        continue;
      if (assets.has(path) && assets.get(path) !== source.sha256)
        fail("CHANGESET_ASSET_METADATA_INVALID", path);
      assets.set(path, source.sha256 as string);
      if (assets.size > authoringEntries)
        fail("CHANGESET_ASSET_METADATA_INVALID", descriptorPath);
    }
  }
  return { assets, snapshotLimit, sourceLimit };
}
function budgets(files: SourceEntry[], assets: Map<string, string>, authoring: Map<string, AuthoringDataFile> = new Map(), snapshotLimit: number = NATIVE_RESOURCE_LIMITS.totalBytes, sourceLimit: number = CHANGESET_SOURCE_BUDGET.bytes) {
  let source = 0,
    binary = 0,
    data = 0;
  for (const e of files) {
    const typed = authoring.get(e.relativePath);
    if (typed) {
      data += e.stats.size;
      if (e.stats.size > typed.limit || data > AUTHORING_DATA_SNAPSHOT_BUDGET.bytes)
        fail('CHANGESET_AUTHORING_DATA_BUDGET_EXCEEDED', e.relativePath);
    }
    if (assets.has(e.relativePath)) {
      binary += e.stats.size;
      if (
        e.stats.size > NATIVE_RESOURCE_LIMITS.fileBytes ||
        binary > snapshotLimit
      )
        fail("CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED", e.relativePath);
    } else if (!typed) {
      source += e.stats.size;
      if (source > sourceLimit)
        fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", e.relativePath, sourceLimit);
    }
  }
  let actualSource = 0,
    actualAsset = 0,
    actualData = 0;
  return {
    limit: (e: SourceEntry) => {
      const typed = authoring.get(e.relativePath);
      return assets.has(e.relativePath) ? Math.min(NATIVE_RESOURCE_LIMITS.fileBytes, typed?.limit ?? Infinity)
        : typed?.limit ?? CHANGESET_SOURCE_BUDGET.bytes;
    },
    charge(e: SourceEntry, count: number, fileCount: number) {
      const typed = authoring.get(e.relativePath);
      if (typed) {
        actualData += count;
        if (fileCount > typed.limit || actualData > AUTHORING_DATA_SNAPSHOT_BUDGET.bytes)
          fail('CHANGESET_AUTHORING_DATA_BUDGET_EXCEEDED', e.relativePath);
      }
      if (assets.has(e.relativePath)) {
        actualAsset += count;
        if (
          fileCount > NATIVE_RESOURCE_LIMITS.fileBytes ||
          actualAsset > snapshotLimit
        )
          fail("CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED", e.relativePath);
      } else if (!typed) {
        actualSource += count;
        if (actualSource > sourceLimit)
          fail("CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED", e.relativePath, sourceLimit);
      }
    },
  };
}
export type AssetSourceSnapshot = {
  hashes: Map<string, string>;
  fingerprint: string;
  resourcePaths: ReadonlySet<string>;
  readSelected(paths: string[]): Map<string, Buffer>;
};
function result(
  files: Map<string, SourceEntry>,
  buffers: Map<string, Buffer>,
  hashes: Map<string, string>,
  authoring: Map<string, AuthoringDataFile>,
  assets: Map<string, string>,
): AssetSourceSnapshot {
  return {
    hashes,
    resourcePaths: new Set([...authoring.keys(), ...assets.keys()]),
    fingerprint: createHash("sha256")
      .update(JSON.stringify([...hashes]))
      .digest("hex"),
    readSelected(paths) {
      const selected = new Map<string, Buffer>();
      let bytes = 0, ordinaryBytes = 0;
      for (const p of paths) {
        const entry = files.get(p);
        if (!entry) continue;
        bytes += entry.stats.size;
        if (!authoring.has(p)) ordinaryBytes += entry.stats.size;
        if (ordinaryBytes > CHANGESET_SOURCE_BUDGET.bytes || bytes > AUTHORING_DATA_SNAPSHOT_BUDGET.bytes)
          fail("CHANGESET_SELECTED_BYTE_BUDGET_EXCEEDED", p);
        const content =
          buffers.get(p) ?? bytesSync(entry, authoring.get(p)?.limit ?? CHANGESET_SOURCE_BUDGET.bytes);
        if (
          content.length !== entry.stats.size ||
          hash(content) !== hashes.get(p)
        )
          fail("CHANGESET_SOURCE_CHANGED", p);
        selected.set(p, content);
      }
      return selected;
    },
  };
}
/** Snapshot complete content identities, retaining only source bytes. */
function snapshot(
  root: string,
  destination?: string,
  retain = true,
  upgradeBase?: AssetHistoryUpgrade,
): AssetSourceSnapshot {
  const inventory = inventorySync(root, true),
    files = new Map(inventory.files.map((e) => [e.relativePath, e]));
  if (inlineSnapshot(inventory.files) && !hasVersionedData(files)) {
    if (!retain)
      return {
        hashes: new Map(),
        resourcePaths: new Set(),
        fingerprint: fingerprintInventoriedChangeSetSource(root, inventory),
        readSelected() {
          throw Error("Fingerprint-only snapshot has no selected-byte reader");
        },
      };
    const old = captureInventoriedChangeSetSource(root, inventory, destination);
    // v1 performs its own descriptor checks; retain its bytes and exact fingerprint.
    const hashes = new Map([...old.files].map(([p, b]) => [p, hash(b)]));
    return {
      hashes,
      resourcePaths: new Set(),
      fingerprint: old.fingerprint,
      readSelected(paths) {
        const selected = new Map<string, Buffer>();
        let bytes = 0;
        for (const p of paths) {
          const content = old.files.get(p);
          if (!content) continue;
          bytes += content.length;
          if (bytes > CHANGESET_SOURCE_BUDGET.bytes)
            fail("CHANGESET_SELECTED_BYTE_BUDGET_EXCEEDED", p);
          selected.set(p, content);
        }
        return selected;
      },
    };
  }
  if (!files.has("scripts/runtime.json")) budgets(inventory.files, new Map());
  const metadata = new Map<string, string>(),
    authoring = new Map<string, AuthoringDataFile>(),
    pick = selection(root, files, authoring, upgradeBase);
  let step = pick.next();
  while (!step.done) {
    const {entry, limit} = metadataRead(files, step.value);
    const b = bytesSync(entry, limit);
    metadata.set(entry.relativePath, hash(b));
    step = pick.next(b);
  }
  const {assets, snapshotLimit, sourceLimit} = step.value,
    budget = budgets(inventory.files, assets, authoring, snapshotLimit, sourceLimit),
    scratch = Buffer.allocUnsafe(CHUNK);
  const buffers = new Map<string, Buffer>(),
    hashes = new Map<string, string>();
  if (destination) {
    const target = resolve(
      realpathSync(dirname(destination)),
      destination.split(/[\\/]/).at(-1)!,
    );
    if (existsSync(destination) || inside(realpathSync(root), target))
      fail("CHANGESET_PREVIEW_ROOT_INVALID", destination);
    for (const d of inventory.directories)
      mkdirSync(join(destination, d.relativePath), { mode: d.stats.mode });
  }
  for (const entry of inventory.files) {
    const fd = openSync(entry.path, "r"),
      digest = createHash("sha256"),
      chunks: Buffer[] = [];
    let written: number | undefined,
      count = 0;
    try {
      descriptor(entry, fstatSync(fd), budget.limit(entry));
      if (destination)
        written = openSync(
          join(destination, entry.relativePath),
          "wx",
          entry.stats.mode,
        );
      for (;;) {
        const n = readSync(
          fd,
          scratch,
          0,
          Math.min(CHUNK, budget.limit(entry) - count + 1),
          null,
        );
        if (!n) break;
        count += n;
        budget.charge(entry, n, count);
        const bytes = scratch.subarray(0, n);
        digest.update(bytes);
        if (retain && !assets.has(entry.relativePath) && !authoring.has(entry.relativePath))
          chunks.push(Buffer.from(bytes));
        if (written !== undefined)
          for (let offset = 0; offset < n;) {
            const w = writeSync(written, bytes, offset, n - offset);
            if (!w) fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
            offset += w;
          }
      }
      descriptor(entry, fstatSync(fd), budget.limit(entry));
      if (count !== entry.stats.size)
        fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
    } finally {
      try {
        if (written !== undefined) closeSync(written);
      } finally {
        closeSync(fd);
      }
    }
    const value = digest.digest("hex");
    if (
      (assets.has(entry.relativePath) &&
        value !== assets.get(entry.relativePath)) ||
      (metadata.has(entry.relativePath) &&
        value !== metadata.get(entry.relativePath)) ||
      (authoring.get(entry.relativePath)?.sha256 !== undefined && value !== authoring.get(entry.relativePath)!.sha256)
    )
      fail("NATIVE_RESOURCE_HASH_MISMATCH", entry.relativePath);
    hashes.set(entry.relativePath, value);
    if (retain && !assets.has(entry.relativePath) && !authoring.has(entry.relativePath))
      buffers.set(entry.relativePath, Buffer.concat(chunks, count));
  }
  return result(files, buffers, hashes, authoring, assets);
}
export function captureChangeSetAssetSource(
  root: string,
  destination?: string,
  upgradeBase?: AssetHistoryUpgrade,
) {
  return snapshot(root, destination, true, upgradeBase);
}
export function fingerprintChangeSetAssetSource(root: string, upgradeBase?: AssetHistoryUpgrade) {
  // The async path below is used by parent revalidation. Sync callers operate in the preview Worker.
  return snapshot(root, undefined, false, upgradeBase).fingerprint;
}
export async function fingerprintChangeSetAssetSourceAsync(
  root: string,
  signal?: AbortSignal,
  upgradeBase?: AssetHistoryUpgrade,
): Promise<string> {
  return (await inspectChangeSetAssetSourceAsync(root, signal, upgradeBase)).fingerprint;
}

/** Verified transport inventory for host capacity admission. Does not parse or
 * retain model/animation bodies, and grants no semantic or device admission. */
export async function inspectChangeSetAssetSourceAsync(root: string, signal?: AbortSignal, upgradeBase?: AssetHistoryUpgrade) {
  const inventory = await inventoryAsync(root, signal, true);
  const files = new Map(inventory.files.map((e) => [e.relativePath, e]));
  if (inlineSnapshot(inventory.files) && !(await hasVersionedDataAsync(files, signal)))
    return { fingerprint: await fingerprintInventoriedChangeSetSourceAsync(inventory, signal), authoringBytes: 0, authoringHashes: new Map<string, string>() };
  if (!files.has("scripts/runtime.json")) budgets(inventory.files, new Map());
  const metadata = new Map<string, string>(),
    authoring = new Map<string, AuthoringDataFile>(),
    pick = selection(root, files, authoring, upgradeBase);
  let step = pick.next();
  while (!step.done) {
    signal?.throwIfAborted();
    const {entry, limit} = metadataRead(files, step.value);
    const b = await metadataAsync(entry, signal, limit);
    metadata.set(entry.relativePath, hash(b));
    step = pick.next(b);
  }
  const {assets, snapshotLimit, sourceLimit} = step.value,
    budget = budgets(inventory.files, assets, authoring, snapshotLimit, sourceLimit),
    scratch = Buffer.allocUnsafe(CHUNK),
    hashes: Array<[string, string]> = [];
  for (const entry of inventory.files) {
    signal?.throwIfAborted();
    const file = await open(entry.path, "r"),
      digest = createHash("sha256");
    let count = 0;
    try {
      descriptor(entry, await file.stat(), budget.limit(entry));
      for (;;) {
        signal?.throwIfAborted();
        const { bytesRead: n } = await file.read(
          scratch,
          0,
          Math.min(CHUNK, budget.limit(entry) - count + 1),
          null,
        );
        if (!n) break;
        count += n;
        budget.charge(entry, n, count);
        digest.update(scratch.subarray(0, n));
      }
      descriptor(entry, await file.stat(), budget.limit(entry));
      if (count !== entry.stats.size)
        fail("CHANGESET_SOURCE_CHANGED", entry.relativePath);
    } finally {
      await file.close();
    }
    const value = digest.digest("hex");
    if (
      (assets.has(entry.relativePath) &&
        value !== assets.get(entry.relativePath)) ||
      (metadata.has(entry.relativePath) &&
        value !== metadata.get(entry.relativePath)) ||
      (authoring.get(entry.relativePath)?.sha256 !== undefined && value !== authoring.get(entry.relativePath)!.sha256)
    )
      fail("NATIVE_RESOURCE_HASH_MISMATCH", entry.relativePath);
    hashes.push([entry.relativePath, value]);
  }
  signal?.throwIfAborted();
  return { fingerprint: createHash("sha256").update(JSON.stringify(hashes)).digest("hex"),
    authoringBytes: inventory.files.reduce((bytes, entry) => bytes + (authoring.has(entry.relativePath) ? entry.stats.size : 0), 0),
    authoringHashes: new Map(hashes.filter(([path]) => authoring.has(path))) };
}
