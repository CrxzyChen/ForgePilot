import type {
  SharedAssetContent,
  SharedAssetInstallation,
  SharedAssetRecord,
  SharedEffectPackage,
} from '../contracts/shared-assets.ts';
import type { EffectSource } from '../contracts/effect-source.ts';
import { parseEffectSource } from '../resource-validation/effect-source.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import { validateSharedEffect, SHARED_EFFECT_SOURCE_LIMIT } from './effect.ts';
import { digest, fail, hash, semantic } from './files.ts';

/** Resource installation does not silently select a new gameplay backend. */
export function assertEffectInstallSelection(runtime: { version: string; rendering?: unknown; audio?: unknown }, hasAudio: boolean) {
  const rendering = runtime.rendering as { version?: unknown } | undefined;
  const audio = runtime.audio as { version?: unknown } | undefined;
  if (runtime.version !== 'game-project/10' || rendering?.version !== 'native-scene-render/1' ||
      (hasAudio && audio?.version !== 'native-scene-audio/2'))
    fail('复合效果需要显式选择 Project10/rendering1，含声音时还需 audio2；请先迁移工程。');
  parseNativeRenderSelection(runtime.rendering, runtime.version);
}

/** Lock ownership covers an editable source and resources, never scene instances. */
export function assertInstalledEffect(item: SharedAssetInstallation, slot: string) {
  const effect = item.effect;
  const keys = ['version', 'sourcePath', 'sourceHash'];
  if (!effect || effect.version !== 'shared-effect-package/1' ||
      Object.keys(effect).length !== keys.length || keys.some(k => !Object.hasOwn(effect, k)))
    fail('效果安装缺少精确的版本化源描述。');
  digest(effect.sourceHash);
  const directory = 'effects/library/' + slot + '/';
  if (typeof effect.sourcePath !== 'string' || !effect.sourcePath.startsWith(directory) ||
      effect.sourcePath.length > 240 ||
      !/^[a-zA-Z0-9_.-]+\.effect\.json$/.test(effect.sourcePath.slice(directory.length)) ||
      !item.files.some(file => file.path === effect.sourcePath && file.sha256 === effect.sourceHash &&
        file.bytes > 0 && file.bytes <= SHARED_EFFECT_SOURCE_LIMIT))
    fail('效果源路径、摘要或预算与安装所有权不符。');
}

/** Ordinary model publishing happens first; only typed resource identities change. */
export function prepareInstalledEffect(
  original: SharedAssetContent,
  admitted: ReturnType<typeof validateSharedEffect>,
  published: SharedAssetRecord[],
  prepared: ReadonlyMap<string, Buffer>,
  slot: string,
  mapId: (id: string) => string,
) {
  const source = structuredClone(admitted.source);
  source.effectId = mapId(source.effectId);
  for (const layer of source.layers) layer.meshResourceId = mapId(layer.meshResourceId);
  for (const cue of source.audio) cue.clipResourceId = mapId(cue.clipResourceId);
  const path = 'effects/library/' + slot + '/' + hash(source.effectId).slice(0, 24) + '.effect.json';
  const bytes = Buffer.from(JSON.stringify(source) + '\n');
  if (bytes.length > SHARED_EFFECT_SOURCE_LIMIT) fail('改写后的效果源超过 256 KiB 预算。');
  const effect: SharedEffectPackage = { version: 'shared-effect-package/1', sourcePath: path, sourceHash: hash(bytes) };
  const files = new Map(prepared); files.set(path, bytes);
  validateSharedEffect({ ...original, resourceId: source.effectId, effect, assets: published,
    files: [...files].map(([path, value]) => ({ path, bytes: value.length, sha256: hash(value) })),
    payloadBytes: [...files.values()].reduce((n, value) => n + value.length, 0), sourceGuards: [] }, files);
  return { path, bytes, effect, source };
}

function localIds(source: EffectSource) {
  return new Set([source.effectId, ...source.layers.map(c => c.id), ...source.audio.map(c => c.id), ...source.lights.map(c => c.id)]);
}

/** An applied source snapshot is explicitly migrated, never silently overwritten. */
export function removedEffectReferences(priorBytes: Buffer, next: { bytes: Buffer; source: EffectSource }) {
  if (priorBytes.length > SHARED_EFFECT_SOURCE_LIMIT) fail('旧效果源超过交付预算。');
  const prior = parseEffectSource(priorBytes.toString('utf8'));
  semantic(prior.effectId);
  const retained = localIds(next.source);
  const removed = [...localIds(prior)].filter(id => !retained.has(id));
  if (!priorBytes.equals(next.bytes)) removed.push(hash(priorBytes));
  return removed;
}
