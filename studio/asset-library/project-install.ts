import type { FileState } from '../contracts/project-transaction.ts';
import type { MaterialTextureSlots } from '../contracts/material-source.ts';
import type { SharedAssetInstallPlan } from '../contracts/library-operations.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import {
  isNativeResourceProjectVersion,
  NATIVE_RESOURCE_LIMITS,
  readNativeResourceCatalog,
} from '../compiler/native-resource-catalog.ts';
import { readProjectManifest } from '../project/project-schema.ts';
import { planImportDuplicate } from '../model/model-import-duplicate.ts';
import { guardModelCopyIdentity } from '../model/model-copy-identity.ts';
import { ModelResourceService } from '../model/model-resource-service.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS } from '../model/material-textures.ts';
import { inspectModelImage } from '../model/model-image-inspection.ts';
import { nativeAudioSelection } from '../compiler/native-audio.ts';
import { nativeAudioWaveMetadata } from '../compiler/native-audio-wave.ts';
import {
  assertAnimationInstallSelection,
  assertInstalledAnimation,
  prepareInstalledAnimation,
  removedAnimationReferences,
} from './animation-install.ts';
import { validateSharedAnimation } from './animation.ts';
import { validateSharedEffect } from './effect.ts';
import {
  assertEffectInstallSelection,
  assertInstalledEffect,
  prepareInstalledEffect,
  removedEffectReferences,
} from './effect-install.ts';

import type {
  SharedAssetInstallation,
  SharedAssetInstallInput,
  SharedAssetLock,
  SharedAssetRecord,
  SharedAssetRelease,
} from '../contracts/shared-assets.ts';
import {
  LIBRARY_LIMITS,
  digest,
  fail,
  hash,
  json,
  optionalRead,
  parseJson,
  safeRead,
  semantic,
} from './files.ts';
import { validateRelease } from './store.ts';
import { guardRemovedAssetReferences } from './references.ts';
import {
  planVersionBindings,
  validateVersionChange,
} from './project-version-change.ts';
import { planEnvironmentInstall } from './environment-install.ts';
import {
  SHARED_AUDIO_FILE_LIMIT,
  sharedAudioMetadata,
  validateSharedAudio,
} from './audio.ts';

export const SHARED_ASSET_LOCK_PATH = 'assets/library-lock.json';
const slotFor = (libraryId: string, assetId: string) =>
  hash(libraryId + '/' + assetId).slice(0, 24);
const state = (path: string, bytes: Buffer | null): FileState => ({
  path,
  content: bytes?.toString('base64') ?? null,
  encoding: 'base64',
});
function ownsPath(item: SharedAssetInstallation, path: string) {
  const slot = slotFor(item.libraryId, item.assetId);
  if (item.kind === 'effect' && path === item.effect?.sourcePath &&
      path.startsWith('effects/library/' + slot + '/') && path.endsWith('.effect.json'))
    return true;
  if (item.kind === 'animation' && path === item.animation?.sourcePath &&
      path.startsWith('animations/library/' + slot + '/') && path.endsWith('.animation.json'))
    return true;
  if (
    path.startsWith('assets/library/' + slot + '/') ||
    path.startsWith('models/library/' + slot + '/') ||
    path.startsWith('assets/materials/library-' + slot + '-') ||
    path === 'assets/provenance/library-' + slot + '.json'
  )
    return true;
  return Object.values(item.identities).some((id) => {
    const key = hash(id);
    return (
      path.startsWith('models/imports/' + key + '/') ||
      path === 'assets/models/' + key + '.glb' ||
      path === 'assets/import-settings/model-' + key + '.json' ||
      path === 'assets/provenance/model-' + key + '.json'
    );
  });
}
export function readSharedAssetLock(root: string): SharedAssetLock {
  const bytes = optionalRead(root, SHARED_ASSET_LOCK_PATH);
  if (!bytes) return { version: 'shared-asset-lock/1', installations: [] };
  const lock = parseJson<SharedAssetLock>(bytes);
  if (
    ![
      'shared-asset-lock/1',
      'shared-asset-lock/2',
      'shared-asset-lock/3',
      'shared-asset-lock/4',
      'shared-asset-lock/5',
    ].includes(lock.version) ||
    !Array.isArray(lock.installations) ||
    lock.installations.length > 256
  )
    fail('素材版本锁无效。');
  const owners = new Set<string>(),
    paths = new Set<string>(),
    ids = new Set<string>();
  for (const item of lock.installations) {
    if (
      !['model', 'material', 'texture', 'environment', 'audio', 'animation', 'effect'].includes(
        item.kind,
      )
    )
      fail('素材安装记录类型无效。');
    if (item.kind === 'environment' && lock.version === 'shared-asset-lock/1')
      fail('环境预设需要版本化项目锁 /2。');
    if (item.kind === 'audio' && !['shared-asset-lock/3', 'shared-asset-lock/4', 'shared-asset-lock/5'].includes(lock.version))
      fail('音频素材需要版本化项目锁 /3。');
    if (item.kind === 'animation' && !['shared-asset-lock/4', 'shared-asset-lock/5'].includes(lock.version))
      fail('动画素材需要版本化项目锁 /4。');
    if (item.kind !== 'animation' && item.animation !== undefined)
      fail('非动画安装不能声明动画源所有权。');
    if (item.kind === 'effect' && lock.version !== 'shared-asset-lock/5')
      fail('复合效果需要版本化项目锁 /5。');
    if (item.kind !== 'effect' && item.effect !== undefined)
      fail('非效果安装不能声明效果源所有权。');
    semantic(item.libraryId);
    semantic(item.assetId);
    semantic(item.resourceId);
    digest(item.releaseHash);
    const owner = item.libraryId + '/' + item.assetId;
    if (
      owners.has(owner) ||
      !Number.isSafeInteger(item.revision) ||
      item.revision < 1 ||
      !item.identities ||
      typeof item.identities !== 'object' ||
      !item.assets ||
      !item.runtime ||
      !Array.isArray(item.files) ||
      item.files.length > LIBRARY_LIMITS.files
    )
      fail('素材安装记录无效或重复。');
    owners.add(owner);
    if (item.kind === 'animation') {
      assertInstalledAnimation(item, slotFor(item.libraryId, item.assetId));
      if (ids.has(item.resourceId)) fail('素材版本锁中有重复动画所有者。');
      ids.add(item.resourceId);
    }
    if (item.kind === 'effect') {
      assertInstalledEffect(item, slotFor(item.libraryId, item.assetId));
      if (ids.has(item.resourceId)) fail('素材版本锁中有重复效果所有者。');
      ids.add(item.resourceId);
    }
    for (const [source, id] of Object.entries(item.identities)) {
      semantic(source);
      semantic(id);
    }
    for (const [id, sha] of Object.entries(item.assets)) {
      semantic(id);
      digest(sha);
      if (ids.has(id)) fail('素材版本锁中有重复资源所有者。');
      ids.add(id);
    }
    for (const [id, sha] of Object.entries(item.runtime)) {
      semantic(id);
      digest(sha);
    }
    for (const file of item.files) {
      digest(file.sha256);
      if (
        !ownsPath(item, file.path) ||
        paths.has(file.path.toLowerCase()) ||
        !Number.isSafeInteger(file.bytes) ||
        file.bytes < 0 ||
        file.bytes > LIBRARY_LIMITS.bytes
      )
        fail('素材安装文件所有权无效。');
      assertModelTransactionPaths(root, [file.path]);
      paths.add(file.path.toLowerCase());
    }
  }
  return lock;
}
function remapTextures(
  material: MaterialTextureSlots,
  mapId: (id: string) => string,
) {
  for (const key of ALL_MATERIAL_TEXTURE_CHANNELS)
    if (material[key])
      material[key]!.resourceId = mapId(material[key]!.resourceId);
  if (material.water)
    material.water.skyTexture.resourceId = mapId(
      material.water.skyTexture.resourceId,
    );
  if (material.graph?.layerTexture)
    material.graph.layerTexture.resourceId = mapId(
      material.graph.layerTexture.resourceId,
    );
}

/** Plans one atomic project transaction. Preparation is disposable and executed by the existing ChangeSet worker. */
export function planSharedAssetInstall(
  root: string,
  inputRoot: string,
  input: SharedAssetInstallInput,
  inspectorExecutable: string,
  host: { recipePath?: string } = {},
): SharedAssetInstallPlan {
  if (
    !input ||
    Object.keys(input).some(
      (k) => !['sourceRef', 'expectedInstalledHash', 'versionChange'].includes(k),
    )
  )
    fail('素材引入参数无效。');
  digest(input.sourceRef);
  if (input.expectedInstalledHash !== null) digest(input.expectedInstalledHash);
  if (input.versionChange !== undefined) validateVersionChange(input.versionChange);
  const base = '.aigame/local/shared-asset-inputs/' + input.sourceRef;
  const releaseBytes = safeRead(inputRoot, base + '/release.json');
  if (hash(releaseBytes) !== input.sourceRef) fail('素材暂存摘要不符。');
  const release = validateRelease(parseJson<SharedAssetRelease>(releaseBytes));
  const sourceFiles = new Map<string, Buffer>();
  for (const file of release.content.files) {
    const bytes = safeRead(
      inputRoot,
      base + '/blobs/' + file.sha256,
      file.bytes,
    );
    if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      fail('暂存素材损坏：' + file.path);
    sourceFiles.set(file.path, bytes);
  }
  const sourceRead = (path: string, maximum = LIBRARY_LIMITS.metadata) => {
    const bytes = sourceFiles.get(path);
    if (!bytes || bytes.length > maximum)
      return fail('缺少素材依赖或超过预算：' + path);
    return bytes;
  };
  const lock = readSharedAssetLock(root);
  const prior = lock.installations.find(
    (i) => i.libraryId === release.libraryId && i.assetId === release.assetId,
  );
  if ((prior?.releaseHash ?? null) !== input.expectedInstalledHash)
    fail(
      '项目安装版本已变化，请刷新后重新预览。',
      'ASSET_LIBRARY_INSTALL_CONFLICT',
    );
  if (prior?.releaseHash === input.sourceRef) fail('项目已经安装该版本。');
  if (prior && prior.kind !== release.content.kind)
    fail('升级不能改变素材类型。');
  if (input.versionChange !== undefined &&
      (!prior || !['animation', 'effect'].includes(prior.kind)))
    fail('实例迁移只用于已安装的动画或复合效果。');
  if (release.content.kind === 'environment')
    return planEnvironmentInstall(
      root,
      release,
      input.sourceRef,
      sourceFiles,
      lock,
      prior,
    );
  const manifestPath = 'assets/asset-manifest.json',
    runtimePath = 'scripts/runtime.json';
  const runtime = parseJson<{
    version: string;
    resource_catalog?: string;
    audio?: unknown;
    animation?: unknown;
    rendering?: unknown;
  }>(safeRead(root, runtimePath));
  if (!isNativeResourceProjectVersion(runtime.version))
    fail('当前工程契约不支持资源清单，请先迁移工程。');
  let admittedAnimation: ReturnType<typeof validateSharedAnimation> | undefined;
  let admittedEffect: ReturnType<typeof validateSharedEffect> | undefined;
  const hasAudio = release.content.assets.some(asset => asset.kind === 'audio');
  if (release.content.kind === 'effect') {
    assertEffectInstallSelection(runtime, hasAudio);
    admittedEffect = validateSharedEffect(release.content, sourceFiles);
  }
  if (release.content.kind === 'animation') {
    if (release.version !== 'shared-asset-release/5') fail('动画素材需要共享发布 /5。');
    assertAnimationInstallSelection(runtime);
    admittedAnimation = validateSharedAnimation(release.content, sourceFiles);
  }
  if (
    runtime.resource_catalog !== undefined &&
    typeof runtime.resource_catalog !== 'string'
  )
    fail('运行资源清单路径无效。');
  const catalogPath = runtime.resource_catalog ?? 'assets/runtime-catalog.json';
  const manifestBytes = safeRead(root, manifestPath),
    catalogBytes = optionalRead(root, catalogPath);
  const manifest = parseJson<{
    schemaVersion: string;
    assets: SharedAssetRecord[];
  }>(manifestBytes);
  const catalog = catalogBytes
    ? parseJson<{ version: string; resources: Record<string, unknown>[] }>(
        catalogBytes,
      )
    : { version: 'native-resource-catalog/1', resources: [] };
  const audioSelection =
    hasAudio
      ? nativeAudioSelection(runtime.audio, runtime.version)
      : undefined;
  if (hasAudio) {
    if (!(release.content.kind === 'audio' && release.version === 'shared-asset-release/4') &&
        !(release.content.kind === 'effect' && release.version === 'shared-asset-release/6'))
      fail('音频素材需要共享发布 /4。');
    if (!audioSelection) fail('当前工程尚未选择音频契约，请先显式配置音频。');
    if (
      ![
        'native-resource-catalog/2',
        'native-resource-catalog/3',
        'native-resource-catalog/4',
        'native-resource-catalog/5',
      ].includes(catalog.version)
    )
      fail('音频素材需要已选择的资源清单 /2–/5，请先显式迁移。');
  }
  if (
    manifest.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    !Array.isArray(catalog.resources) ||
    new Set(manifest.assets.map((a) => a.id)).size !== manifest.assets.length ||
    new Set(catalog.resources.map((r) => r.id)).size !==
      catalog.resources.length
  )
    fail('项目资源清单无效或有重复身份。');
  const before = new Map<string, FileState>();
  const guard = (path: string) => {
    const bytes = optionalRead(root, path, LIBRARY_LIMITS.bytes);
    const previous = before.get(path), current = state(path, bytes);
    if (previous && previous.content !== current.content)
      fail('准备期间项目文件已变化：' + path, 'ASSET_LIBRARY_PROJECT_CHANGED');
    before.set(path, current);
    return bytes;
  };
  for (const path of [
    manifestPath,
    catalogPath,
    runtimePath,
    SHARED_ASSET_LOCK_PATH,
    'project.aigame.json',
  ])
    guard(path);
  if (prior) {
    const conflicts: string[] = [];
    for (const file of prior.files) {
      const bytes = guard(file.path);
      if (!bytes || bytes.length !== file.bytes || hash(bytes) !== file.sha256)
        conflicts.push(file.path);
    }
    for (const [id, expected] of Object.entries(prior.assets)) {
      const current = manifest.assets.find((a) => a.id === id);
      if (!current || hash(json(current)) !== expected)
        conflicts.push('资源记录：' + id);
    }
    for (const [id, expected] of Object.entries(prior.runtime)) {
      const current = catalog.resources.find((a) => a.id === id);
      if (!current || hash(json(current)) !== expected)
        conflicts.push('运行记录：' + id);
    }
    if (conflicts.length)
      fail(
        '项目有本地修改或缺失，未覆盖：\n' + conflicts.join('\n'),
        'ASSET_LIBRARY_LOCAL_CONFLICT',
      );
  }
  const project = readProjectManifest(join(root, 'project.aigame.json'));
  const namespace = 'lib-' + hash(project.id).slice(0, 16);
  const slot = slotFor(release.libraryId, release.assetId),
    identities: Record<string, string> = { ...prior?.identities };
  // A library owns its revision identity; a different authoring source must not
  // rename the primary resource already referenced by the destination game.
  if (prior) identities[release.content.resourceId] = prior.resourceId;
  const mapId = (id: string) => {
    semantic(id);
    return (identities[id] ??=
      namespace + ':' + slot + '/' + hash(id).slice(0, 24));
  };
  for (const asset of release.content.assets) {
    const target = mapId(asset.id);
    if (manifest.assets.some((a) => a.id === target) && !prior?.assets[target])
      fail('目标资源身份已经被占用：' + target);
  }
  const cache = '.aigame/local/shared-asset-preparation';
  assertModelTransactionPaths(root, [cache]);
  mkdirSync(join(root, cache), { recursive: true });
  const scratch = mkdtempSync(join(root, cache, 'prepare-'));
  try {
    const prepared = new Map<string, Buffer>();
    const put = (path: string, bytes: Buffer) => {
      assertModelTransactionPaths(scratch, [path]);
      const old = prepared.get(path);
      if (old && !old.equals(bytes)) fail('准备资源路径冲突：' + path);
      prepared.set(path, bytes);
      mkdirSync(dirname(join(scratch, path)), { recursive: true });
      writeFileSync(join(scratch, path), bytes);
    };
    const assets: SharedAssetRecord[] = [],
      models: { path: string; resourceId: string }[] = [];
    const sourceMetadata: {
      sourcePath: string;
      path: string;
      sha256: string;
    }[] = [];
    for (const asset of release.content.assets.filter(
      (a) => a.kind !== 'mesh',
    )) {
      const targetId = mapId(asset.id),
        key = hash(asset.id).slice(0, 24);
      let bytes = sourceRead(
          asset.path,
          asset.kind === 'audio' ? SHARED_AUDIO_FILE_LIMIT : 128 * 1024 * 1024,
        ),
        path: string;
      if (asset.kind === 'image') {
        inspectModelImage(bytes, asset.mime, inspectorExecutable);
        path =
          'assets/library/' +
          slot +
          '/textures/' +
          key +
          (asset.mime === 'image/png' ? '.png' : '.jpg');
      } else if (asset.kind === 'audio') {
        if (
          !(release.content.kind === 'audio' && release.version === 'shared-asset-release/4') &&
          !(release.content.kind === 'effect' && release.version === 'shared-asset-release/6')
        )
          fail('音频素材不能隐藏在其他类型的发布中。');
        validateSharedAudio(bytes);
        path = 'assets/library/' + slot + '/audio/' + key + '.wav';
      } else if (asset.kind === 'material') {
        const material = parseMaterialSource(bytes.toString('utf8'));
        if (material.materialId !== asset.id) fail('材质源身份不符。');
        material.materialId = targetId;
        for (const channel of ALL_MATERIAL_TEXTURE_CHANNELS)
          if (
            material[channel] &&
            !release.content.assets.some(
              (a) => a.id === material[channel]!.resourceId,
            )
          )
            fail('材质贴图闭包不完整。');
        remapTextures(material, mapId);
        bytes = json(material);
        parseMaterialSource(bytes.toString('utf8'));
        path =
          'assets/materials/library-' + slot + '-' + key + '.material.json';
      } else fail('不支持的素材资源类型。');
      put(path, bytes);
      const next: SharedAssetRecord = {
        ...asset,
        id: targetId,
        path,
        bytes: bytes.length,
        sha256: hash(bytes),
      };
      // Preserve the original source as provenance; do not leave live paths to another project.
      delete next.provenance;
      delete next.provenancePath;
      delete next.provenanceSha256;
      delete next.importSettingsSha256;
      if (typeof next.importSettings === 'string') delete next.importSettings;
      if (asset.kind === 'audio') {
        const metadataBytes = new Map<string, Buffer>();
        const readMetadata = (path: string) => {
          const bytes = sourceRead(path);
          metadataBytes.set(path, bytes);
          return bytes;
        };
        const metadataReferences = release.content.kind === 'effect'
          ? sharedAudioMetadata(asset, readMetadata) : sharedAudioMetadata(asset);
        for (const [sourcePath, expected] of metadataReferences) {
          const metadata = metadataBytes.get(sourcePath) ?? readMetadata(sourcePath);
          if (release.content.kind !== 'effect') {
            parseJson(metadata);
            if (expected !== undefined && hash(metadata) !== expected)
              fail('音频来源元数据摘要不符。');
          }
          const path =
            'assets/library/' +
            slot +
            '/metadata/' +
            hash(sourcePath).slice(0, 24) +
            '.json';
          put(path, metadata);
          if (!sourceMetadata.some(row => row.path === path))
            sourceMetadata.push({ sourcePath, path, sha256: hash(metadata) });
          if (asset.provenance === sourcePath) {
            next.provenance = path;
            next.provenanceSha256 = hash(metadata);
          }
          if (asset.importSettings === sourcePath) {
            next.importSettings = path;
            next.importSettingsSha256 = hash(metadata);
          }
        }
      }
      next.provenancePath = 'assets/provenance/library-' + slot + '.json';
      assets.push(next);
    }
    for (const asset of release.content.assets.filter(
      (a) => a.kind === 'mesh',
    )) {
      const sourcePath = asset.source?.path;
      if (typeof sourcePath !== 'string') fail('模型缺少编辑源。');
      const bytes = sourceRead(sourcePath, 16_000_000);
      if (asset.source?.type === 'imported-mesh') {
        const descriptor = parseJson<{
          importId: string;
          modelId: string;
          resourceId: string;
        }>(bytes);
        if (descriptor.resourceId !== asset.id) fail('导入模型源身份不符。');
        const ids = {
          importId: mapId(descriptor.importId),
          modelId: mapId(descriptor.modelId),
          resourceId: mapId(asset.id),
        };
        for (const item of guardModelCopyIdentity(
          root,
          ids,
          (path, maximum) => safeRead(root, path, maximum),
          prior
            ? {
                paths: new Set(prior.files.map((f) => f.path)),
                resourceIds: new Set(Object.keys(prior.assets)),
              }
            : undefined,
        ))
          before.set(item.path, item);
        const copied = planImportDuplicate(
          {
            sourceImportId: descriptor.importId,
            expectedDescriptorHash: hash(bytes),
            ...ids,
          },
          sourceRead,
        );
        const destination = 'models/imports/' + hash(ids.importId) + '/';
        for (const item of copied.after)
          if (item.path.startsWith(destination) && item.content !== null)
            put(item.path, Buffer.from(item.content, item.encoding));
        models.push({
          path: copied.data.descriptorPath,
          resourceId: ids.resourceId,
        });
      } else if (asset.source?.type === 'model-recipe') {
        const recipe = parseModelRecipe(bytes.toString('utf8')),
          oldId = recipe.modelId;
        recipe.modelId = mapId(oldId);
        recipe.origin = {
          kind: 'independent-copy',
          modelId: oldId,
          path: sourcePath,
          sourceHash: hash(bytes),
        };
        for (const material of recipe.materials) {
          if (material.sourceMaterialId)
            material.sourceMaterialId = mapId(material.sourceMaterialId);
          remapTextures(material, mapId);
        }
        const path =
          'models/library/' +
          slot +
          '/' +
          hash(oldId).slice(0, 24) +
          '.model.json';
        const encoded = Buffer.from(JSON.stringify(recipe) + '\n');
        parseModelRecipe(encoded.toString('utf8'));
        put(path, encoded);
        models.push({ path, resourceId: mapId(asset.id) });
      } else fail('不支持的模型源类型。');
    }
    put(
      'assets/provenance/library-' + slot + '.json',
      json({
        version: 'shared-asset-origin/1',
        libraryId: release.libraryId,
        assetId: release.assetId,
        revision: release.revision,
        releaseHash: input.sourceRef,
        sourceProject: release.content.sourceProject,
        provenance: release.content.provenance,
        ...(sourceMetadata.length ? { sourceMetadata } : {}),
      }),
    );
    mkdirSync(join(scratch, 'assets'), { recursive: true });
    writeFileSync(
      join(scratch, manifestPath),
      json({ schemaVersion: '1.0.0', assets }),
    );
    for (const model of models) {
      const service = new ModelResourceService(scratch, inspectorExecutable),
        current = service.query(model);
      const publication = service.publish({
        ...model,
        expectedSourceHash: current.sourceHash,
        expectedManifestHash: current.manifestHash,
        expectedArtifactHash: current.artifactHash,
      });
      for (const file of publication.after) {
        if (file.content === null) continue;
        const bytes = Buffer.from(file.content, file.encoding ?? 'utf8');
        if (file.path === manifestPath)
          writeFileSync(join(scratch, manifestPath), bytes);
        else put(file.path, bytes);
      }
      if (service.query(model).status !== 'ready')
        fail('导入后的模型未通过普通发布校验。');
    }
    const published = parseJson<{ assets: SharedAssetRecord[] }>(
      safeRead(scratch, manifestPath),
    ).assets;
    if (release.content.kind === 'model' || release.content.kind === 'animation' || release.content.kind === 'effect')
      for (const asset of published)
        // Keep the library origin in the explicit closure alongside the model
        // publisher's own source/provenance records.
        asset.provenancePath = 'assets/provenance/library-' + slot + '.json';
    const installedAnimation = release.content.kind === 'animation'
      ? prepareInstalledAnimation(release.content, admittedAnimation!, published, prepared, slot, mapId)
      : undefined;
    if (installedAnimation) put(installedAnimation.path, installedAnimation.bytes);
    const installedEffect = release.content.kind === 'effect'
      ? prepareInstalledEffect(release.content, admittedEffect!, published, prepared, slot, mapId)
      : undefined;
    if (installedEffect) put(installedEffect.path, installedEffect.bytes);
    const owned: SharedAssetInstallation = {
      libraryId: release.libraryId,
      assetId: release.assetId,
      revision: release.revision,
      releaseHash: input.sourceRef,
      name: release.name,
      kind: release.content.kind,
      resourceId: mapId(release.content.resourceId),
      identities,
      files: [...prepared].map(([path, bytes]) => ({
        path,
        bytes: bytes.length,
        sha256: hash(bytes),
      })),
      assets: Object.fromEntries(published.map((a) => [a.id, hash(json(a))])),
      runtime: {},
      ...(installedAnimation ? { animation: installedAnimation.animation } : {}),
      ...(installedEffect ? { effect: installedEffect.effect } : {}),
    };
    if (
      owned.files.length > LIBRARY_LIMITS.files ||
      owned.files.reduce((n, f) => n + f.bytes, 0) > LIBRARY_LIMITS.bytes
    )
      fail('项目素材安装超过文件数或字节预算。');
    for (const path of prepared.keys()) {
      if (!ownsPath(owned, path)) fail('准备结果越过素材所有权：' + path);
      const current = guard(path);
      if (current && !prior?.files.some((f) => f.path === path))
        fail('目标文件已存在，未覆盖：' + path);
    }
    const removedIds = Object.keys(prior?.assets ?? {}).filter(
      (id) => !owned.assets[id],
    );
    const removedPaths = (prior?.files ?? [])
      .filter((file) => !prepared.has(file.path))
      .map((file) => file.path);
    const removed = [...removedIds, ...removedPaths];
    if (prior?.animation && installedAnimation) {
      const source = before.get(prior.animation.sourcePath);
      if (!source?.content) fail('旧动画源读守卫缺失。');
      removed.push(...removedAnimationReferences(Buffer.from(source.content, source.encoding ?? 'utf8'), installedAnimation));
    }
    if (prior?.effect && installedEffect) {
      const source = before.get(prior.effect.sourcePath);
      if (!source?.content) fail('旧效果源读守卫缺失。');
      removed.push(...removedEffectReferences(Buffer.from(source.content, source.encoding ?? 'utf8'), installedEffect));
    }
    for (const asset of manifest.assets.filter((a) => !prior?.assets[a.id]))
      if (removed.some((value) => JSON.stringify(asset).includes(value)))
        fail(
          '被移除的依赖仍被其他资源引用：' + asset.id,
          'ASSET_LIBRARY_REFERENCE_CONFLICT',
        );
    manifest.assets = manifest.assets.filter((a) => !prior?.assets[a.id]);
    manifest.assets.push(...published);
    catalog.resources = catalog.resources.filter(
      (r) => typeof r.id !== 'string' || !prior?.runtime[r.id],
    );
    for (const asset of published.filter(
      (a) => a.kind === 'mesh' || a.kind === 'audio',
    )) {
      if (catalog.resources.some((r) => r.id === asset.id))
        fail('运行资源身份已被其他内容占用。');
      const row = {
        id: asset.id,
        kind: asset.kind,
        projectPath: asset.path,
        sourceHash: asset.sha256,
      };
      catalog.resources.push(row);
      owned.runtime[asset.id] = hash(json(row));
    }
    lock.installations = lock.installations.filter((i) => i !== prior);
    lock.installations.push(owned);
    if (owned.kind === 'effect') lock.version = 'shared-asset-lock/5';
    else if (owned.kind === 'animation' && lock.version !== 'shared-asset-lock/5') lock.version = 'shared-asset-lock/4';
    else if (owned.kind === 'audio' && !['shared-asset-lock/4', 'shared-asset-lock/5'].includes(lock.version)) lock.version = 'shared-asset-lock/3';
    if (lock.installations.length > 256) fail('项目素材锁超过安装数量预算。');
    const after = new Map<string, FileState>(before);
    for (const old of prior?.files ?? [])
      if (!prepared.has(old.path)) after.set(old.path, state(old.path, null));
    for (const [path, bytes] of prepared) after.set(path, state(path, bytes));
    for (const [path, value] of [
      [manifestPath, manifest],
      [SHARED_ASSET_LOCK_PATH, lock],
    ] as const) {
      const bytes = json(value);
      if (bytes.length > LIBRARY_LIMITS.metadata)
        fail('项目素材元数据超过预算。');
      after.set(path, state(path, bytes));
    }
    if (
      Object.keys(owned.runtime).length ||
      (prior && Object.keys(prior.runtime).length)
    ) {
      const catalogOutput = json(catalog);
      if (catalogOutput.length > NATIVE_RESOURCE_LIMITS.catalogBytes)
        fail('运行资源清单超过已有预算。');
      const resources = readNativeResourceCatalog(
        catalogPath,
        runtime.version,
        () => catalogOutput.toString('utf8'),
      );
      if (audioSelection) {
        const paths = new Map<string, string>(),
          charged = new Set<string>();
        let decodedBytes = 0;
        for (const resource of resources.filter((r) => r.kind === 'audio')) {
          const expected = resource.derivedHash ?? resource.sourceHash;
          const previous = paths.get(resource.projectPath);
          if (previous !== undefined) {
            if (previous !== expected) fail('同一音频路径存在冲突摘要。');
            continue;
          }
          // This is cold project admission. Existing clips need container/hash
          // validation for exact accounting; only the selected clip is decoded
          // here. Preserve each distinct path as a transaction read dependency.
          const bytes =
            prepared.get(resource.projectPath) ??
            safeRead(root, resource.projectPath, SHARED_AUDIO_FILE_LIMIT);
          if (hash(bytes) !== expected)
            fail('项目音频摘要不符：' + resource.id);
          const metadata = nativeAudioWaveMetadata(bytes);
          if (!prepared.has(resource.projectPath)) {
            const current = state(resource.projectPath, bytes);
            before.set(resource.projectPath, current);
            after.set(resource.projectPath, current);
          }
          paths.set(resource.projectPath, expected);
          // Match the selected compiler contract: audio1 counts path/hash
          // identities; audio2 shares decoded PCM across identical content.
          const key =
            (audioSelection.version === 'native-scene-audio/2' || (audioSelection.version === 'native-scene-audio/3' || audioSelection.version === 'native-scene-audio/4'))
              ? expected
              : JSON.stringify([resource.projectPath, expected]);
          if (!charged.has(key)) {
            charged.add(key);
            decodedBytes += metadata.decodedBytes;
            if (decodedBytes > 256 * 1024 * 1024)
              fail('项目音频解码总量超过已有 256 MiB 预算。');
          }
        }
      }
      after.set(catalogPath, state(catalogPath, catalogOutput));
      if (!runtime.resource_catalog) {
        runtime.resource_catalog = catalogPath;
        after.set(runtimePath, state(runtimePath, json(runtime)));
      }
    }
    const versionChangeReview = input.versionChange === undefined ? undefined :
      planVersionBindings(prior!, owned, input.versionChange, before, after, guard, host);
    const candidateBytes = new Map([...after].map(([path, file]) =>
      [path, file.content === null ? null : Buffer.from(file.content, file.encoding ?? 'utf8')] as const));
    guardRemovedAssetReferences(root, removed,
      new Set(prior?.files.map((f) => f.path) ?? []), guard, candidateBytes);
    for (const [path, file] of before) if (!after.has(path)) after.set(path, file);
    return {
      before: [...before.values()],
      after: [...after.values()],
      label: '引入素材版本 ' + release.name + ' r' + release.revision,
      message: '已安装完整项目副本并锁定版本；运行不依赖共享素材库。',
      data: owned,
      versionChangeReview,
    };
  } finally {
    const path = relative(root, scratch).replaceAll('\\', '/');
    if (!path.startsWith(cache + '/prepare-')) fail('准备目录回收路径不符。');
    assertModelTransactionPaths(root, [path]);
    rmSync(scratch, { recursive: true, force: true });
  }
}
