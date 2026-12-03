import type {
  SharedAssetContent,
  SharedEffectInspection,
  SharedEffectPackage,
  SharedEffectSelection,
} from '../contracts/shared-assets.ts';
import {
  parseEffectSource,
  effectResourceDependencies,
  validateEffectAudioDurations,
} from '../resource-validation/effect-source.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { sharedDependencyClosure } from './dependency-closure.ts';
import {
  sharedAudioMetadata,
  validateSharedAudio,
  SHARED_AUDIO_FILE_LIMIT,
} from './audio.ts';
import { digest, fail, hash, parseJson, safeRead, semantic } from './files.ts';

export const SHARED_EFFECT_SOURCE_LIMIT = 256 * 1024;

function sourcePath(path: unknown): asserts path is string {
  if (
    typeof path !== 'string' ||
    path.length > 240 ||
    !/^effects\/[a-zA-Z0-9_./-]+\.effect\.json$/.test(path) ||
    path
      .split('/')
      .some(
        (part) => !part || part === '.' || part === '..' || /[. ]$/.test(part),
      )
  )
    fail('效果源必须是 effects 下 240 字符内的明确 ASCII .effect.json 路径。');
}

export function validateSharedEffectSelection(
  selection: SharedEffectSelection,
) {
  if (
    !selection ||
    typeof selection !== 'object' ||
    Array.isArray(selection) ||
    Object.keys(selection).length !== 2 ||
    !Object.hasOwn(selection, 'sourcePath') ||
    !Object.hasOwn(selection, 'sourceHash')
  )
    fail('效果选择字段无效。');
  sourcePath(selection.sourcePath);
  digest(selection.sourceHash);
  return selection;
}

export function parseSharedEffectSource(bytes: Buffer) {
  if (bytes.length > SHARED_EFFECT_SOURCE_LIMIT)
    fail('效果源超过 256 KiB 预算。');
  return parseEffectSource(bytes.toString('utf8'));
}

export function inspectProjectEffectSource(
  root: string,
  path: string,
): SharedEffectInspection {
  sourcePath(path);
  const bytes = safeRead(root, path, SHARED_EFFECT_SOURCE_LIMIT),
    source = parseSharedEffectSource(bytes);
  return {
    sourcePath: path,
    sourceHash: hash(bytes),
    resourceId: source.effectId,
    durationTicks: source.durationTicks,
    layers: source.layers.map(({ id, delayTicks, meshResourceId }) => ({
      id,
      delayTicks,
      meshResourceId,
    })),
    audio: source.audio.map(({ id, delayTicks, clipResourceId }) => ({
      id,
      delayTicks,
      clipResourceId,
    })),
    lights: source.lights.map(({ id, delayTicks, durationTicks }) => ({
      id,
      delayTicks,
      durationTicks,
    })),
  };
}

/** Listing validates shape and the sole effect source without loading blobs. */
export function sharedEffectPackage(
  content: SharedAssetContent,
): SharedEffectPackage {
  const value = content.effect;
  if (
    content.kind !== 'effect' ||
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    value.version !== 'shared-effect-package/1' ||
    Object.keys(value).length !== 3
  )
    fail('效果包描述无效。');
  const { version: _version, ...selection } = value;
  validateSharedEffectSelection(selection);
  semantic(content.resourceId);
  if (
    !Array.isArray(content.files) ||
    !Array.isArray(content.sourceGuards) ||
    !Array.isArray(content.assets)
  )
    fail('效果闭包无效。');
  const source = content.files.find((file) => file.path === value.sourcePath);
  if (
    !source ||
    source.sha256 !== value.sourceHash ||
    !Number.isSafeInteger(source.bytes) ||
    source.bytes < 1 ||
    source.bytes > SHARED_EFFECT_SOURCE_LIMIT ||
    [...content.files, ...content.sourceGuards].some(
      (file) =>
        typeof file.path !== 'string' ||
        (!/^(assets|models)\//.test(file.path) &&
          file.path !== value.sourcePath),
    )
  )
    fail('效果包只允许明确选择的一个有界效果源。');
  if (
    content.assets.some(
      (asset) =>
        !['mesh', 'material', 'image', 'audio'].includes(asset.kind) ||
        (asset.kind === 'mesh' && asset.source?.type !== 'model-recipe'),
    )
  )
    fail('效果包只支持 model-recipe/PBR 与明确音频依赖。');
  return value;
}

/** Cold validation reuses common file/PBR closure; only typed mesh/audio roots enter it. */
export function validateSharedEffect(
  content: SharedAssetContent,
  files: ReadonlyMap<string, Buffer>,
) {
  const descriptor = sharedEffectPackage(content);
  const closure = sharedDependencyClosure(
    content,
    files,
    descriptor.sourcePath,
  );
  const source = parseSharedEffectSource(
    closure.read(descriptor.sourcePath, SHARED_EFFECT_SOURCE_LIMIT),
  );
  if (source.effectId !== content.resourceId) fail('效果源身份与包不符。');
  if (content.assets.some((asset) => asset.id === source.effectId))
    fail('效果源身份不能与依赖资源身份重名。');
  const dependencies = effectResourceDependencies(source);
  const audio = new Map<string, ReturnType<typeof validateSharedAudio>>();
  for (const dependency of dependencies) {
    const asset = closure.registered(dependency.id, dependency.kind);
    if (dependency.kind === 'audio') {
      if (
        !asset.path.toLowerCase().endsWith('.wav') ||
        !['audio/wav', 'audio/x-wav'].includes(asset.mime)
      )
        fail('效果音频只支持 PCM RIFF/WAVE。');
      const metadata = validateSharedAudio(
        closure.read(asset.path, SHARED_AUDIO_FILE_LIMIT),
      );
      for (const [path, expected] of sharedAudioMetadata(asset)) {
        const bytes = closure.read(path);
        parseJson(bytes);
        if (expected !== undefined && hash(bytes) !== expected)
          fail('效果音频元数据摘要不符。');
      }
      audio.set(asset.id, metadata);
      continue;
    }
    const path = asset.source?.path;
    if (
      asset.source?.type !== 'model-recipe' ||
      typeof path !== 'string' ||
      !/^models\/.+\.model\.json$/.test(path)
    )
      fail('效果模型缺少可编辑 model-recipe 源。');
    const bytes = closure.read(path, 16_000_000),
      model = parseModelRecipe(bytes.toString('utf8'));
    if (
      hash(bytes) !== asset.source.sourceHash ||
      model.modelId !== asset.source.modelId
    )
      fail('效果模型源版本或身份与注册记录不符。');
    for (const material of model.materials) {
      closure.textures(material);
      if (material.sourceMaterialId) {
        const registered = closure.registered(
          material.sourceMaterialId,
          'material',
        );
        const sourceMaterial = parseMaterialSource(
          closure.read(registered.path).toString('utf8'),
        );
        if (sourceMaterial.materialId !== registered.id)
          fail('效果材质身份不符。');
        closure.textures(sourceMaterial);
      }
    }
  }
  validateEffectAudioDurations(source, audio);
  closure.finish();
  return { source, dependencies, audio };
}
