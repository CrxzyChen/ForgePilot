import type { SharedAssetContent, SharedAssetInstallation, SharedAssetRecord, SharedAnimationPackage } from '../contracts/shared-assets.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { nativeAnimationSelection } from '../compiler/native-animation.ts';
import { assertAnimationSourcePath } from '../animation/animation-source-path.ts';
import { validateSharedAnimation, SHARED_ANIMATION_SOURCE_LIMIT } from './animation.ts';
import { digest, fail, hash, semantic } from './files.ts';

export function assertAnimationInstallSelection(runtime: { version: string; animation?: unknown }) {
  const selected = runtime.animation as { version?: unknown } | undefined;
  if (selected?.version !== 'native-scene-animation/2' ||
      !['game-project/7', 'game-project/8', 'game-project/9', 'game-project/10'].includes(runtime.version))
    fail('动画包需要工程显式选择 Project7–10 的 native-scene-animation/2，请先迁移契约。');
  nativeAnimationSelection(runtime.animation, runtime.version);
}

/** Lock ownership, not runtime admission; a package never owns user instances. */
export function assertInstalledAnimation(item: SharedAssetInstallation, slot: string) {
  const value = item.animation;
  const keys = ['version', 'sourcePath', 'sourceHash', 'skinId', 'meshResourceId', 'previewClipId'];
  if (!value || value.version !== 'shared-animation-package/1' ||
      Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k)))
    fail('动画安装记录缺少精确的版本化包描述。');
  semantic(value.skinId); semantic(value.meshResourceId); semantic(value.previewClipId); digest(value.sourceHash);
  assertAnimationSourcePath(value.sourcePath);
  const directory = 'animations/library/' + slot + '/';
  const filename = value.sourcePath.slice(directory.length);
  if (!value.sourcePath.startsWith(directory) || filename.includes('/') || value.sourcePath.length > 240 ||
      !/^[a-zA-Z0-9_.-]+\.animation\.json$/.test(filename) ||
      !Object.hasOwn(item.assets, value.meshResourceId) || !Object.hasOwn(item.runtime, value.meshResourceId) ||
      !item.files.some(f => f.path === value.sourcePath && f.sha256 === value.sourceHash && f.bytes <= SHARED_ANIMATION_SOURCE_LIMIT))
    fail('动画安装源、网格或目录所有权不符。');
}

/** Prepare the animation only after the ordinary model/PBR publisher has
 * produced its target assets. No model renderer, clock or scene is created. */
export function prepareInstalledAnimation(
  original: SharedAssetContent,
  admitted: ReturnType<typeof validateSharedAnimation>,
  published: SharedAssetRecord[],
  prepared: ReadonlyMap<string, Buffer>,
  slot: string,
  mapId: (id: string) => string,
) {
  const source = structuredClone(admitted.source);
  source.animationId = mapId(source.animationId);
  source.skins[0].meshResourceId = mapId(source.skins[0].meshResourceId);
  const path = 'animations/library/' + slot + '/' + hash(source.animationId).slice(0, 24) + '.animation.json';
  const bytes = Buffer.from(JSON.stringify(source) + '\n');
  if (bytes.length > SHARED_ANIMATION_SOURCE_LIMIT) fail('改写后的动画源超过普通交付 4 MiB 预算。');
  const animation: SharedAnimationPackage = { ...original.animation!, sourcePath: path, sourceHash: hash(bytes), meshResourceId: source.skins[0].meshResourceId };
  const files = new Map(prepared); files.set(path, bytes);
  validateSharedAnimation({ ...original, resourceId: source.animationId, animation, assets: published,
    files: [...files].map(([path, value]) => ({ path, bytes: value.length, sha256: hash(value) })),
    payloadBytes: [...files.values()].reduce((n, value) => n + value.length, 0), sourceGuards: [] }, files);
  return { path, bytes, animation, source };
}

function identities(source: AnimationSource) {
  return new Set([source.animationId, ...source.nodes.map(n => n.id),
    ...source.skeletons.flatMap(s => [s.id, ...s.bones.map(b => b.id)]),
    ...source.skins.map(s => s.id),
    ...source.clips.flatMap(c => [c.id, ...c.tracks.flatMap(t => [t.id, ...t.keys.map(k => k.id)])])]);
}

/** A pinned native skin is not silently migrated by a library version change. */
export function removedAnimationReferences(priorBytes: Buffer, next: { bytes: Buffer; source: AnimationSource }) {
  if (priorBytes.length > SHARED_ANIMATION_SOURCE_LIMIT) fail('旧动画源超过普通交付预算。');
  const prior = parseAnimationSource(priorBytes.toString('utf8')), retained = identities(next.source);
  const removed = [...identities(prior)].filter(id => !retained.has(id));
  if (!priorBytes.equals(next.bytes)) removed.push(hash(priorBytes));
  return removed;
}
