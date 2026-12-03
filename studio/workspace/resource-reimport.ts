import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import {
  readSharedAssetLock,
  SHARED_ASSET_LOCK_PATH,
} from '../asset-library/project-install.ts';
import { nativeAudioWaveMetadata } from '../compiler/native-audio-wave.ts';
import { readNativeResourceCatalog } from '../compiler/native-resource-catalog.ts';
import { inspectNativeSpriteImage } from '../compiler/native-sprite-image-inspection.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import type { ProjectAsset } from '../contracts/commands/asset-jobs.ts';
import { ProjectError } from '../contracts/project.ts';
import { SCENE_RESOURCE_CONTEXT_LIMITS } from '../contracts/scene-resource-context.ts';
import { formatAuthoringJson } from './authoring-json.ts';
import type {
  AuthoringFileState,
  AuthoringMutation,
} from './scene-authoring-service.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { sameRuntimeSource, SceneRuntimeSources } from './scene-runtime-sources.ts';

export function reimportProjectResource(
  root: string,
  path: string,
  inspector?: string,
): AuthoringMutation {
  const { before, after, asset } = planResourceRegistrations(
    root,
    path,
    path,
    inspector,
  );
  return {
    label: `重新导入资源 ${path}`,
    message: `已重新导入 ${path}`,
    before,
    after,
    data: asset,
  };
}

/** Reimport and missing-file repair check replacement bytes. A file-tree move
 * retains the original physical bytes, stable IDs, pins and provenance. */
export function planResourceRegistrations(
  root: string,
  path: string,
  replacement: string,
  inspector?: string,
  operation?: 'move',
) {
  const manifestPath = 'assets/asset-manifest.json';
  const relocating = path !== replacement;
  const moving = operation === 'move';
  const matches = (candidate: unknown, expected: string) =>
    candidate === expected || (moving && sameRuntimeSource(root, expected, candidate));
  assertModelTransactionPaths(root, [manifestPath, replacement]);
  const missingManifest = moving && !existsSync(join(root, manifestPath));
  const source = missingManifest ? '' : readFileSync(join(root, manifestPath), 'utf8');
  const manifest: {assets: ProjectAsset[]} = missingManifest ? {assets: []} : JSON.parse(source);
  const assets = manifest.assets.filter((asset) => matches(asset.path, path));
  if (!relocating && !assets.length)
    throw new ProjectError(
      'RESOURCE_NOT_REGISTERED',
      `资源清单中不存在：${path}`,
    );
  const ownerRequired = () =>
    new ProjectError(
      'RESOURCE_REIMPORT_OWNER_REQUIRED',
      `请使用此资源所属的导入或发布流程更新：${path}`,
    );
  const installations = readSharedAssetLock(root).installations;
  // Published model products and installed libraries have provenance and an
  // independent release identity. A generic file import cannot replace them.
  const lockedPaths = new Set(
    installations.flatMap((item) => item.files.map((file) => file.path)),
  );
  const libraryOwned = [...lockedPaths].some(p => matches(p, path) || (moving && matches(p, replacement)));
  const producerOwned =
    libraryOwned ||
    assets.some((asset) => {
      const origin = asset.source as { type?: string } | undefined;
      return (
        origin?.type === 'model-recipe' || origin?.type === 'imported-mesh'
      );
    });
  if (relocating && producerOwned) throw ownerRequired();
  if (moving && [manifestPath, SHARED_ASSET_LOCK_PATH].some(p => matches(p, path) || matches(p, replacement)))
    throw ownerRequired();
  const sources = new SceneRuntimeSources(
    root,
    undefined,
    SCENE_RESOURCE_CONTEXT_LIMITS.metadataBytes,
  );
  const before: AuthoringFileState[] = [],
    after: AuthoringFileState[] = [];
  const registrationPaths = new Set([manifestPath, SHARED_ASSET_LOCK_PATH]);
  const catalogs = new Map<
    string,
    { rows: RuntimeAssetReference[]; affected: Set<string> }
  >();
  const destinationPins = new Set<string>();
  const destinationConflict = () => new ProjectError(
    'RESOURCE_MOVE_DESTINATION_REGISTERED',
    `目标路径已有资源登记：${replacement}`,
  );
  if (relocating)
    for (const asset of manifest.assets) {
      if (moving) lockedPaths.add(asset.path);
      if (!matches(asset.path, replacement)) continue;
      if (moving) throw destinationConflict();
      if (asset.sha256) destinationPins.add(asset.sha256);
    }
  for (const { value } of sources.manifests.values()) {
    const catalogPath = value.resource_catalog;
    if (catalogPath === undefined) continue;
    if (moving && (matches(catalogPath, path) || matches(catalogPath, replacement))) throw ownerRequired();
    // Ordinary text files cannot be binary runtime catalog entries. They stay
    // movable even while an unrelated selected catalog needs repair.
    if (moving && !assets.length && [path, replacement].every(p => /\.(?:md|txt|ts|toml)$/iu.test(p))) continue;
    const affected = new Set<string>();
    const resources = readNativeResourceCatalog(
      catalogPath,
      value.version,
      (p) => {
        const doc = sources.read(p);
        registrationPaths.add(p);
        if (!Array.isArray(doc.value.resources)) return doc.source;
        const rows = doc.value.resources.map((row) => {
          if (moving && typeof row?.projectPath === 'string') lockedPaths.add(row.projectPath);
          if (!matches(row?.projectPath, path)) return row;
          affected.add(row.id);
          return relocating ? { ...row, projectPath: replacement } : row;
        });
        return relocating && affected.size
          ? JSON.stringify({ ...doc.value, resources: rows })
          : doc.source;
      },
    );
    if (typeof catalogPath === 'string' && affected.size)
      catalogs.set(catalogPath, { rows: resources, affected });
    if (relocating)
      for (const row of resources)
        if (matches(row.projectPath, replacement) && !affected.has(row.id)) {
          if (moving) throw destinationConflict();
          destinationPins.add(row.derivedHash ?? row.sourceHash);
        }
  }
  const result = {
    before,
    after,
    asset: assets[0],
    registrationPaths,
    lockedPaths,
  };
  if (!assets.length && !catalogs.size) return result;
  if (moving) {
    // The original bytes are already guarded by the file transaction. Move
    // existing pins and provenance, including stale markers, without reimporting.
    const extension = (name: string) => extname(name).toLowerCase().replace(/^\.jpeg$/u, '.jpg');
    if (extension(path) !== extension(replacement))
      throw new ProjectError('RESOURCE_REPLACEMENT_FORMAT', `移动已登记资源时请保持文件类型：${path}`);
    for (const [catalogPath, {rows, affected}] of catalogs) {
      if (rows.some(row => affected.has(row.id) &&
        (row.derivedHash !== undefined || (row.kind !== 'audio' && row.kind !== 'image'))))
        throw ownerRequired();
      const doc = sources.read(catalogPath);
      before.push({path: catalogPath, content: doc.source});
      after.push({path: catalogPath, content: formatAuthoringJson({...doc.value, resources: rows}, doc.source)});
    }
    if (assets.length) {
      for (const asset of assets) asset.path = replacement;
      before.push({path: manifestPath, content: source});
      after.push({path: manifestPath, content: formatAuthoringJson(manifest, source)});
    }
    return result;
  }
  const target = join(root, replacement);
  const prior = statSync(target, { bigint: true });
  const bytes = readFileSync(target);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if ([...destinationPins].some((pin) => pin !== hash))
    throw new ProjectError(
      'RESOURCE_REPLACEMENT_STALE',
      `请先重新导入已登记的替换资源：${replacement}`,
    );
  if (
    producerOwned &&
    assets.some(
      (asset) =>
        asset.sha256 !== hash ||
        asset.bytes !== bytes.length ||
        asset.status !== 'ready',
    )
  )
    throw ownerRequired();
  let checkedMedia = false;
  for (const [catalogPath, { rows: resources, affected }] of catalogs) {
    const rows = resources.filter((row) => affected.has(row.id));
    if (
      rows.some(
        (row) =>
          row.derivedHash !== undefined &&
          (relocating || row.derivedHash !== hash),
      )
    )
      throw ownerRequired();
    const stale = rows.filter(
      (row) => row.derivedHash === undefined && row.sourceHash !== hash,
    );
    if (!relocating && !stale.length) continue;
    // The model, controller and baked probe publishers can own additional
    // bindings to the old bytes. Only ordinary source media have a single pin.
    if (
      producerOwned ||
      (relocating ? rows : stale).some(
        (row) => row.kind !== 'image' && row.kind !== 'audio',
      )
    )
      throw ownerRequired();
    if (!checkedMedia) {
      if (rows[0]!.kind === 'image')
        inspectNativeSpriteImage(bytes, replacement, inspector);
      else nativeAudioWaveMetadata(bytes);
      checkedMedia = true;
    }
    const doc = sources.read(catalogPath);
    const updated = resources.map((row) =>
      affected.has(row.id) && row.derivedHash === undefined
        ? { ...row, sourceHash: hash }
        : row,
    );
    before.push({ path: catalogPath, content: doc.source });
    after.push({
      path: catalogPath,
      content: formatAuthoringJson(
        { ...doc.value, resources: updated },
        doc.source,
      ),
    });
  }
  for (const asset of assets) {
    if (relocating && asset.mime) {
      if (asset.mime === 'image/png' || asset.mime === 'image/jpeg') {
        const mime = /\.png$/iu.test(replacement)
          ? 'image/png'
          : /\.jpe?g$/iu.test(replacement)
            ? 'image/jpeg'
            : undefined;
        if (!mime)
          throw new ProjectError(
            'RESOURCE_REPLACEMENT_FORMAT',
            `请选择 PNG 或 JPEG 资源：${replacement}`,
          );
        if (!checkedMedia)
          inspectNativeSpriteImage(bytes, replacement, inspector);
        checkedMedia = true;
        asset.mime = mime;
      } else if (asset.mime === 'audio/wav') {
        if (!/\.wav$/iu.test(replacement))
          throw new ProjectError(
            'RESOURCE_REPLACEMENT_FORMAT',
            `请选择 WAV 资源：${replacement}`,
          );
        if (!checkedMedia) nativeAudioWaveMetadata(bytes);
        checkedMedia = true;
      } else if (
        extname(path).toLowerCase() !== extname(replacement).toLowerCase() &&
        !path.endsWith('/')
      ) {
        throw new ProjectError(
          'RESOURCE_REPLACEMENT_FORMAT',
          `请选择相同文件类型的替换资源：${replacement}`,
        );
      }
    }
    Object.assign(asset, {
      path: replacement,
      bytes: bytes.length,
      sha256: hash,
      status: 'ready',
    });
  }
  const current = statSync(target, { bigint: true });
  if (
    prior.dev !== current.dev ||
    prior.ino !== current.ino ||
    prior.ctimeNs !== current.ctimeNs ||
    prior.mtimeNs !== current.mtimeNs ||
    current.size !== BigInt(bytes.length)
  )
    throw new ProjectError(
      'RESOURCE_REIMPORT_SOURCE_CHANGED',
      `重新导入期间资源已改变：${path}`,
    );
  if (!assets.length) return result;
  before.push({ path: manifestPath, content: source });
  after.push({
    path: manifestPath,
    content: formatAuthoringJson(manifest, source),
  });
  return result;
}
