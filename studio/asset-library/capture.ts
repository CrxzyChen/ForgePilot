import { readStaticModelOrigin, resolveSharedMetadata } from './metadata.ts';
import { isDeepStrictEqual } from 'node:util';
import {
  parseModelInputOrigins,
  readModelInputOrigin,
  type ModelInputOrigin,
} from '../model/model-input-origins.ts';
import { ModelResourceService } from '../model/model-resource-service.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { materialTextureIds } from '../model/material-textures.ts';
import { inspectModelImage } from '../model/model-image-inspection.ts';
import { effectResourceDependencies } from '../resource-validation/effect-source.ts';
import {
  parseSharedEffectSource,
  SHARED_EFFECT_SOURCE_LIMIT,
  validateSharedEffect,
  validateSharedEffectSelection,
} from './effect.ts';
import {
  parseSharedAnimationSource,
  SHARED_ANIMATION_SOURCE_LIMIT,
  validateSharedAnimation,
  validateSharedAnimationSelection,
} from './animation.ts';
import {
  sharedAudioMetadata,
  SHARED_AUDIO_FILE_LIMIT,
  validateSharedAudio,
} from './audio.ts';
import type {
  SharedAssetContent,
  SharedAssetRecord,
  SharedAssetFile,
  SharedAnimationSelection,
  SharedAnimationPackage,
  SharedEffectSelection,
  SharedEffectPackage,
} from '../contracts/shared-assets.ts';
import {
  LIBRARY_LIMITS,
  digest,
  fail,
  hash,
  parseJson,
  optionalRead,
  safeRead,
  semantic,
} from './files.ts';

/** Capture existing authoring formats, never renderer state or a project's entire folder. */
export function captureSharedAsset(
  root: string,
  resourceId: string,
  inspectorExecutable: string,
  sourceProject: SharedAssetContent['sourceProject'],
  animationSelection?: SharedAnimationSelection,
  effectSelection?: SharedEffectSelection,
) {
  semantic(resourceId);
  if (animationSelection !== undefined && effectSelection !== undefined)
    fail('一次只能选择一种素材源。');
  const files = new Map<string, Buffer>(),
    guards = new Map<string, SharedAssetFile>();
  const record = (path: string, bytes: Buffer, include: boolean) => {
    const sha256 = hash(bytes);
    if (guards.has(path) && guards.get(path)!.sha256 !== sha256)
      fail('素材捕获期间源文件变化。');
    guards.set(path, { path, bytes: bytes.length, sha256 });
    if (include) files.set(path, bytes);
    if (
      files.size > LIBRARY_LIMITS.files ||
      [...files.values()].reduce((n, b) => n + b.length, 0) >
        LIBRARY_LIMITS.bytes
    )
      fail('素材闭包超过文件数或磁盘字节预算。');
    return bytes;
  };
  const read = (
    path: string,
    limit = LIBRARY_LIMITS.metadata,
    include = true,
  ) => record(path, safeRead(root, path, limit), include);
  let modelLock: Buffer | null | undefined;
  const readModelLock = () => {
    if (modelLock === undefined) {
      modelLock = optionalRead(root, 'assets/library-lock.json');
      if (modelLock !== null)
        record('assets/library-lock.json', modelLock, false);
    }
    return modelLock;
  };
  const manifest = parseJson<{
    schemaVersion: string;
    assets: SharedAssetRecord[];
    inputOrigins?: unknown;
  }>(read('assets/asset-manifest.json', LIBRARY_LIMITS.metadata, false));
  if (
    manifest.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    new Set(manifest.assets.map((a) => a.id)).size !== manifest.assets.length
  )
    fail('项目资源清单无效或身份重复。');
  const inputOrigins = parseModelInputOrigins(manifest.inputOrigins);
  const capturedOrigins = new Map<string, ModelInputOrigin | undefined>();
  const selected = new Map<string, SharedAssetRecord>(),
    provenance: Record<string, unknown>[] = [];
  let effect: SharedEffectPackage | undefined;
  let inheritedModelOrigin = false;
  const effectRoots = new Map<string, 'mesh' | 'audio'>();
  if (effectSelection !== undefined) {
    const selection = validateSharedEffectSelection(effectSelection);
    const bytes = read(selection.sourcePath, SHARED_EFFECT_SOURCE_LIMIT);
    if (hash(bytes) !== selection.sourceHash)
      fail('效果源已变化，请重新选择。');
    const source = parseSharedEffectSource(bytes);
    if (source.effectId !== resourceId) fail('效果选择身份与源不符。');
    for (const dependency of effectResourceDependencies(source))
      effectRoots.set(dependency.id, dependency.kind);
    effect = { version: 'shared-effect-package/1', ...selection };
  }
  const includeMetadata = (asset: SharedAssetRecord) => {
    const metadata = new Map<string, Buffer>();
    const readMetadata = (path: string) => {
      if (!metadata.has(path)) metadata.set(path, read(path));
      return metadata.get(path)!;
    };
    resolveSharedMetadata(asset, readMetadata, effect !== undefined);
    if (asset.source) provenance.push(structuredClone(asset.source));
    if (!effect && animationSelection === undefined) {
      const inherited = readStaticModelOrigin(
        asset,
        readMetadata,
        readModelLock,
      );
      if (inherited !== undefined) {
        inheritedModelOrigin = true;
        provenance.push(...inherited);
      }
    }
  };
  const include = (id: string) => {
    semantic(id);
    if (selected.has(id)) return;
    const asset = manifest.assets.find((a) => a.id === id);
    if (
      !asset ||
      asset.status !== 'ready' ||
      !['mesh', 'material', 'image', 'audio'].includes(asset.kind) ||
      (asset.kind === 'audio' &&
        (effect ? effectRoots.get(id) !== 'audio' : id !== resourceId))
    )
      fail('仅支持已就绪的静态模型、材质、贴图或单个 WAV 音频：' + id);
    digest(asset.sha256);
    if (!asset.path.startsWith('assets/'))
      fail('素材必须由项目 assets 目录拥有。');
    const bytes = read(
      asset.path,
      asset.kind === 'audio' ? SHARED_AUDIO_FILE_LIMIT : 128 * 1024 * 1024,
    );
    if (hash(bytes) !== asset.sha256 || bytes.length !== asset.bytes)
      fail('资源长度或摘要不符：' + asset.path);
    selected.set(id, structuredClone(asset));
    if (asset.kind === 'audio') {
      if (
        !asset.path.toLowerCase().endsWith('.wav') ||
        !['audio/wav', 'audio/x-wav'].includes(asset.mime)
      )
        fail('音频素材仅支持 PCM RIFF/WAVE。');
      validateSharedAudio(bytes);
      if (effect) sharedAudioMetadata(asset, read);
      else
        for (const [path, expected] of sharedAudioMetadata(asset)) {
          const metadata = read(path);
          parseJson(metadata);
          if (expected !== undefined && hash(metadata) !== expected)
            fail('音频来源或导入元数据摘要不符。');
        }
      if (asset.source) provenance.push(structuredClone(asset.source));
      return;
    }
    includeMetadata(asset);
    if (asset.kind === 'image') {
      inspectModelImage(bytes, asset.mime, inspectorExecutable);
    } else if (asset.kind === 'material') {
      const material = parseMaterialSource(bytes.toString('utf8'));
      if (material.materialId !== id) fail('材质身份不符。');
      for (const texture of materialTextureIds(material)) include(texture);
      if (material.graph) {
        // Graph dependencies use explicit texture resource fields, not arbitrary strings.
        for (const node of material.graph.nodes) {
          if ('resourceId' in node && typeof node.resourceId === 'string')
            include(node.resourceId);
        }
      }
    } else {
      const path = asset.source?.path;
      if (typeof path !== 'string' || !path.startsWith('models/'))
        fail('模型缺少可编辑的项目源。');
      const state = new ModelResourceService(root, inspectorExecutable).query({
        path,
        resourceId: id,
      });
      if (state.status !== 'ready')
        fail(
          '模型须先通过现有资源发布：' + id,
          'ASSET_LIBRARY_MODEL_NOT_READY',
        );
      const source = read(path, 16_000_000);
      if (asset.source?.type === 'imported-mesh') {
        const descriptor = parseJson<{
          importId: string;
          modelId: string;
          mappingPath: string;
          mappingHash: string;
          overridesPath: string;
          overridesHash: string;
          sources: { projectPath: string; bytes: number; sha256: string }[];
        }>(source);
        const base = 'models/imports/' + hash(descriptor.importId) + '/';
        if (path !== base + 'model.import.json') fail('导入源目录与身份不符。');
        for (const [owned, expected] of [
          [descriptor.mappingPath, descriptor.mappingHash],
          [descriptor.overridesPath, descriptor.overridesHash],
        ]) {
          if (!owned.startsWith(base) || hash(read(owned)) !== expected)
            fail('模型编辑源摘要不符。');
        }
        const overlay = parseJson<{
          images?: { projectPath: string; bytes: number; sha256: string }[];
        }>(read(descriptor.overridesPath));
        for (const item of [...descriptor.sources, ...(overlay.images ?? [])]) {
          if (!item.projectPath.startsWith(base)) fail('导入模型依赖越界。');
          const owned = read(item.projectPath, 128 * 1024 * 1024);
          if (owned.length !== item.bytes || hash(owned) !== item.sha256)
            fail('模型源快照摘要不符。');
          const origins = manifest.assets.filter(
            (a) => a.sha256 === item.sha256 && a.source?.type === 'generated',
          );
          for (const origin of inputOrigins ? origins : origins.slice(0, 1))
            if (origin.source) provenance.push(structuredClone(origin.source));
          if (inputOrigins) {
            if (!capturedOrigins.has(item.sha256))
              capturedOrigins.set(
                item.sha256,
                readModelInputOrigin(
                  inputOrigins,
                  item.sha256,
                  item.bytes,
                  read,
                ),
              );
            const receipt = capturedOrigins.get(item.sha256);
            if (receipt && receipt.contentBytes !== item.bytes)
              fail('已退休输入与 owned 快照长度冲突。');
            for (const retained of receipt?.assets ?? []) {
              const live = manifest.assets.find(
                (a) =>
                  a.id === retained.asset.id ||
                  a.path.toLowerCase() === retained.asset.path.toLowerCase(),
              );
              if (live && !isDeepStrictEqual(live, retained.asset))
                fail('已退休输入来源与现有资产身份冲突。');
              provenance.push(structuredClone(retained.asset.source));
            }
          }
        }
      } else if (asset.source?.type === 'model-recipe') {
        const recipe = parseModelRecipe(source.toString('utf8'));
        for (const material of recipe.materials) {
          if (material.sourceMaterialId) include(material.sourceMaterialId);
          for (const texture of materialTextureIds(material)) include(texture);
        }
      } else fail('不支持的模型源类型。');
    }
  };
  let animation: SharedAnimationPackage | undefined;
  if (animationSelection !== undefined) {
    const selection = validateSharedAnimationSelection(animationSelection);
    const bytes = read(selection.sourcePath, SHARED_ANIMATION_SOURCE_LIMIT);
    if (hash(bytes) !== selection.sourceHash)
      fail('动画源已变化，请重新选择。');
    const source = parseSharedAnimationSource(bytes),
      skin = source.skins[0];
    if (
      source.animationId !== resourceId ||
      skin.id !== selection.skinId ||
      !source.clips.some((clip) => clip.id === selection.previewClipId)
    )
      fail('动画选择身份与源不符。');
    const mesh = manifest.assets.find(
      (asset) => asset.id === skin.meshResourceId,
    );
    if (mesh?.kind !== 'mesh' || mesh.source?.type !== 'model-recipe')
      fail('动画共享只支持关联的已发布 model-recipe。');
    include(skin.meshResourceId);
    animation = {
      version: 'shared-animation-package/1',
      ...selection,
      meshResourceId: skin.meshResourceId,
    };
  } else if (effect) {
    for (const [id, kind] of effectRoots) {
      const asset = manifest.assets.find((asset) => asset.id === id);
      if (
        asset?.kind !== kind ||
        (kind === 'mesh' && asset.source?.type !== 'model-recipe')
      )
        fail('效果根依赖类型不符或不是 model-recipe：' + id);
      include(id);
    }
  } else include(resourceId);
  // The selected bytes are authoritative; prove no file changed across inspection.
  for (const item of guards.values())
    if (
      hash(
        safeRead(
          root,
          item.path,
          Math.max(item.bytes, LIBRARY_LIMITS.metadata),
        ),
      ) !== item.sha256
    )
      fail('素材捕获期间项目已变化。');
  if (
    modelLock === null &&
    optionalRead(root, 'assets/library-lock.json') !== null
  )
    fail('素材捕获期间模型安装锁已变化。');
  const primary = selected.get(animation?.meshResourceId ?? resourceId);
  const content: SharedAssetContent = {
    kind: effect
      ? 'effect'
      : animation
        ? 'animation'
        : primary!.kind === 'mesh'
          ? 'model'
          : primary!.kind === 'image'
            ? 'texture'
            : primary!.kind === 'audio'
              ? 'audio'
              : 'material',
    resourceId,
    ...(animation ? { animation } : {}),
    ...(effect ? { effect } : {}),
    assets: [...selected.values()],
    files: [...files].map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: hash(bytes),
    })),
    sourceProject,
    // The new optional receipt index may describe an origin still present in a
    // live row. Remove exact duplicate data only; never merge distinct approvals.
    // Projects without a receipt index or explicit installed-model origin keep
    // their old provenance list semantics.
    provenance:
      inputOrigins || inheritedModelOrigin
        ? provenance.filter(
            (value, index) =>
              !provenance
                .slice(0, index)
                .some((previous) => isDeepStrictEqual(previous, value)),
          )
        : provenance,
    sourceGuards: [...guards.values()],
    payloadBytes: [...files.values()].reduce((n, b) => n + b.length, 0),
  };
  if (animation) validateSharedAnimation(content, files);
  if (effect) validateSharedEffect(content, files);
  return { content, files };
}
