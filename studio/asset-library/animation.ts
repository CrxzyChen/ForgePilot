import { sharedDependencyClosure } from './dependency-closure.ts';
import type {
  SharedAnimationInspection,
  SharedAnimationPackage,
  SharedAnimationSelection,
  SharedAssetContent,
} from '../contracts/shared-assets.ts';
import { assertAnimationSourcePath } from '../animation/animation-source-path.ts';
import { animationProjectDependencies } from '../animation/animation-project-dependencies.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { digest, fail, hash, json, safeRead, semantic } from './files.ts';

export const SHARED_ANIMATION_SOURCE_LIMIT = 4 * 1024 * 1024;
const MODEL_SOURCE_LIMIT = 16_000_000;

function sourcePath(path: unknown): asserts path is string {
  if (typeof path !== 'string') fail('动画源路径无效。');
  assertAnimationSourcePath(path);
  if (
    path.length > 240 ||
    !/^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/.test(path)
  )
    fail('动画源路径必须符合原生 ASCII 240 字符契约。');
}

export function validateSharedAnimationSelection(
  selection: SharedAnimationSelection,
) {
  const keys = ['sourcePath', 'sourceHash', 'skinId', 'previewClipId'];
  if (
    !selection ||
    typeof selection !== 'object' ||
    Array.isArray(selection) ||
    Object.keys(selection).length !== keys.length ||
    Object.keys(selection).some((key) => !keys.includes(key))
  )
    fail('动画选择字段无效。');
  sourcePath(selection.sourcePath);
  digest(selection.sourceHash);
  semantic(selection.skinId);
  semantic(selection.previewClipId);
  return selection;
}

export function parseSharedAnimationSource(bytes: Buffer) {
  if (bytes.length > SHARED_ANIMATION_SOURCE_LIMIT)
    fail('动画源超过 4 MiB 交付预算。');
  const source = parseAnimationSource(bytes.toString('utf8'));
  if (
    source.skins.length !== 1 ||
    (source.meshes?.length ?? 0) !== 0 ||
    source.clips.length === 0 ||
    source.clips.some((clip) =>
      clip.tracks.some((track) => track.target.kind !== 'bone'),
    )
  )
    fail(
      '动画共享首版只支持单个 skin、全部骨骼动作与一个关联模型；不支持节点动作或独立网格。',
    );
  return source;
}

/** Read only the selected bounded source, never enumerate a project. */
export function inspectProjectAnimationSource(
  root: string,
  path: string,
): SharedAnimationInspection {
  sourcePath(path);
  const bytes = safeRead(root, path, SHARED_ANIMATION_SOURCE_LIMIT);
  const source = parseSharedAnimationSource(bytes),
    skin = source.skins[0];
  return {
    sourcePath: path,
    sourceHash: hash(bytes),
    resourceId: source.animationId,
    skinId: skin.id,
    meshResourceId: skin.meshResourceId,
    previewClipId: source.clips[0].id,
    ticksPerSecond: source.ticksPerSecond,
    clips: source.clips.map((clip) => ({
      id: clip.id,
      durationTicks: clip.durationTicks,
    })),
  };
}

/** Structural admission also runs when listing a release, without reading blobs. */
export function sharedAnimationPackage(
  content: SharedAssetContent,
): SharedAnimationPackage {
  const value = content.animation;
  const keys = [
    'version',
    'sourcePath',
    'sourceHash',
    'skinId',
    'meshResourceId',
    'previewClipId',
  ];
  if (
    content.kind !== 'animation' ||
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    value.version !== 'shared-animation-package/1' ||
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    fail('动画包描述无效。');
  const { version: _version, meshResourceId, ...selection } = value;
  validateSharedAnimationSelection(selection);
  semantic(meshResourceId);
  semantic(content.resourceId);
  if (
    !Array.isArray(content.files) ||
    !Array.isArray(content.sourceGuards) ||
    !Array.isArray(content.assets)
  )
    fail('动画闭包无效。');
  const source = content.files.find((file) => file.path === value.sourcePath);
  if (
    !source ||
    source.sha256 !== value.sourceHash ||
    !Number.isSafeInteger(source.bytes) ||
    source.bytes < 1 ||
    source.bytes > SHARED_ANIMATION_SOURCE_LIMIT ||
    [...content.files, ...content.sourceGuards].some(
      (file) =>
        typeof file.path !== 'string' ||
        (file.path.startsWith('animations/') && file.path !== value.sourcePath),
    )
  )
    fail('动画包只允许明确选择的一个有界源文件。');
  const meshes = content.assets.filter((asset) => asset.kind === 'mesh');
  if (
    meshes.length !== 1 ||
    meshes[0].id !== meshResourceId ||
    meshes[0].source?.type !== 'model-recipe' ||
    content.assets.some(
      (asset) => !['mesh', 'material', 'image'].includes(asset.kind),
    )
  )
    fail('动画包必须关联一个已发布 model-recipe 及其 PBR 闭包。');
  return value;
}

/** Revalidate original bytes and the same editable mesh link on every cold delivery. */
export function validateSharedAnimation(
  content: SharedAssetContent,
  files: ReadonlyMap<string, Buffer>,
) {
  const descriptor = sharedAnimationPackage(content);
  const closure = sharedDependencyClosure(
    content,
    files,
    descriptor.sourcePath,
  );
  const { read, registered, textures } = closure;
  const source = parseSharedAnimationSource(
    read(descriptor.sourcePath, SHARED_ANIMATION_SOURCE_LIMIT),
  );
  const skin = source.skins[0],
    previewClip = source.clips.find(
      (clip) => clip.id === descriptor.previewClipId,
    );
  if (
    source.animationId !== content.resourceId ||
    skin.id !== descriptor.skinId ||
    skin.meshResourceId !== descriptor.meshResourceId ||
    !previewClip
  )
    fail('动画源、skin、模型或预览动作与包身份不符。');
  const mesh = registered(descriptor.meshResourceId, 'mesh');
  const path = mesh.source?.path;
  if (typeof path !== 'string' || !/^models\/.+\.model\.json$/.test(path))
    fail('动画模型缺少可编辑源。');
  const model = parseModelRecipe(
    read(path, MODEL_SOURCE_LIMIT).toString('utf8'),
  );
  const manifest = json({ schemaVersion: '1.0.0', assets: content.assets });
  animationProjectDependencies(source, (dependency) => {
    const bytes =
      dependency === 'assets/asset-manifest.json'
        ? manifest
        : read(dependency, MODEL_SOURCE_LIMIT);
    return {
      path: dependency,
      source: bytes.toString('utf8'),
      hash: hash(bytes),
    };
  });
  for (const material of model.materials) {
    textures(material);
    if (material.sourceMaterialId) {
      const asset = registered(material.sourceMaterialId, 'material');
      const sourceMaterial = parseMaterialSource(
        read(asset.path).toString('utf8'),
      );
      if (sourceMaterial.materialId !== asset.id) fail('动画材质身份不符。');
      textures(sourceMaterial);
    }
  }
  closure.finish();
  return { source, skin, model, previewClip };
}
