import type {
  SharedAssetVersionChange,
  SharedAssetVersionReview,
} from '../contracts/shared-asset-versions.ts';
import type { FileState } from '../contracts/project-transaction.ts';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { SharedAssetInstallation } from '../contracts/shared-assets.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { NativeAnimationSource } from '../contracts/compiled-project.ts';

import { nativeAnimationSelection } from '../compiler/native-animation.ts';
import { nativeAudioSelection } from '../compiler/native-audio.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseEffectSource } from '../resource-validation/effect-source.ts';
import { assembleEffectApplication } from '../effects/effect-application.ts';
import { effectInstanceLocation } from '../effects/instance-module.ts';
import { rebindEffectInstance } from '../effects/version-change.ts';
import type { NativeSkinBinding } from '../compiler/native-animation-skins.ts';
import { rebindAnimationInstances } from './animation-version-change.ts';
import { digest, fail, hash, json, semantic } from './files.ts';

function conflict(message: string): never {
  return fail(message, 'ASSET_LIBRARY_REFERENCE_CONFLICT');
}
function fields(value: unknown, expected: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join('|') !== [...expected].sort().join('|'))
    fail('素材实例迁移字段无效。');
}
function key(value: unknown) {
  fields(value, ['object', 'component']);
  semantic(value.object); semantic(value.component);
}
export function validateVersionChange(value: unknown): asserts value is SharedAssetVersionChange {
  fields(value, ['version', 'instances']);
  if (value.version !== 'shared-asset-version-change/1' || !Array.isArray(value.instances) ||
      value.instances.length < 1 || value.instances.length > 64 ||
      Buffer.byteLength(JSON.stringify(value)) > 65536) fail('素材实例迁移版本或容量无效。');
  const identities = new Set<string>();
  const common = ['kind', 'scenePath', 'expectedSceneHash', 'instanceId', 'expectedSourceHash'];
  for (const item of value.instances) {
    if (item?.kind === 'animation') {
      fields(item, [...common, 'clockKey', 'skinKeys', 'expectedClockCatalogHash', 'expectedSkinCatalogHash']);
      key(item.clockKey);
      if (!Array.isArray(item.skinKeys) || item.skinKeys.length < 1 || item.skinKeys.length > 64)
        fail('动画蒙皮选择容量无效。');
      item.skinKeys.forEach(key);
      if (new Set(item.skinKeys.map(k => JSON.stringify([k.object, k.component]))).size !== item.skinKeys.length)
        fail('重复动画蒙皮选择。');
      digest(item.expectedClockCatalogHash); digest(item.expectedSkinCatalogHash);
    } else if (item?.kind === 'effect') {
      fields(item, [...common, 'systemId', 'expectedModuleHash', 'expectedBindingHash', 'expectedFrameworkHash', 'slots', 'busId']);
      semantic(item.systemId); digest(item.expectedModuleHash); digest(item.expectedBindingHash); digest(item.expectedFrameworkHash);
      if (item.busId !== null) semantic(item.busId);
      if (!item.slots || typeof item.slots !== 'object' || Array.isArray(item.slots)) fail('效果槽选择无效。');
    } else fail('不支持的素材实例迁移类型。');
    semantic(item.instanceId); digest(item.expectedSceneHash); digest(item.expectedSourceHash);
    if (typeof item.scenePath !== 'string' || !item.scenePath.startsWith('scenes/') || !item.scenePath.endsWith('.json'))
      fail('迁移场景路径无效。');
    if (identities.has(item.instanceId)) fail('重复实例迁移选择。');
    identities.add(item.instanceId);
  }
}

/** Owns only cold project binding edits. Resources/lock remain with the installer;
 * the ordinary worker compiler admits the merged multi-file candidate before review. */
export function planVersionBindings(
  prior: SharedAssetInstallation, next: SharedAssetInstallation,
  selection: SharedAssetVersionChange, before: Map<string, FileState>, after: Map<string, FileState>,
  guard: (path: string) => Buffer | null, host: { recipePath?: string },
): SharedAssetVersionReview {
  validateVersionChange(selection);
  if (prior.kind !== next.kind || selection.instances.some(i => i.kind !== prior.kind))
    fail('实例与素材类型不一致。');
  const original = (path: string, maximum = 2 * 1024 * 1024) => {
    const bytes = guard(path);
    if (bytes === null || bytes.length > maximum) fail('实例迁移原文件缺失或超出预算：' + path);
    return bytes;
  };
  const candidate = (path: string, maximum = 2 * 1024 * 1024): Buffer => {
    const file = after.get(path);
    if (!file) return original(path, maximum);
    if (file.content === null) fail('实例迁移依赖已删除：' + path);
    const bytes = Buffer.from(file.content, file.encoding ?? 'utf8');
    if (bytes.length > maximum) fail('实例迁移候选超过预算：' + path);
    return bytes;
  };
  const put = (path: string, bytes: Buffer, maximum: number) => {
    if (bytes.length > maximum) fail('实例迁移输出超过预算：' + path);
    if (!before.has(path)) guard(path);
    after.set(path, { path, encoding: 'base64', content: bytes.toString('base64') });
  };
  const runtime = JSON.parse(original('scripts/runtime.json', 1024 * 1024).toString('utf8'));
  const scenePath = selection.instances[0].scenePath;
  if (runtime.scene !== scenePath || selection.instances.some(i => i.scenePath !== scenePath))
    conflict('请选择同一当前运行场景中的显式实例。');
  const sceneBytes = original(scenePath, 64 * 1024 * 1024);
  if (selection.instances.some(i => i.expectedSceneHash !== hash(sceneBytes))) conflict('场景已变化。');
  let scene = JSON.parse(candidate(scenePath, 64 * 1024 * 1024).toString('utf8')) as SceneDocument;
  if (!Array.isArray(scene.objects)) fail('迁移场景结构无效。');
  const priorInfo = prior.animation ?? prior.effect, nextInfo = next.animation ?? next.effect;
  if (!priorInfo || !nextInfo || selection.instances.some(i => i.expectedSourceHash !== priorInfo.sourceHash))
    conflict('实例源版本与已安装素材不一致。');
  const oldBytes = original(priorInfo.sourcePath, 4 * 1024 * 1024);
  const nextBytes = candidate(nextInfo.sourcePath, 4 * 1024 * 1024);
  if (hash(oldBytes) !== priorInfo.sourceHash || hash(nextBytes) !== nextInfo.sourceHash) conflict('实例源摘要不符。');
  if (prior.kind === 'animation') {
    const instances = selection.instances.filter(i => i.kind === 'animation');
    const selected = nativeAnimationSelection(runtime.animation, runtime.version);
    if (runtime.animation?.version !== 'native-scene-animation/2' || !selected?.skins)
      fail('动画实例迁移需要已选中的 animation2。');
    const clocks = original(selected.source), skins = original(selected.skins);
    if (instances.some(i => i.expectedClockCatalogHash !== hash(clocks) || i.expectedSkinCatalogHash !== hash(skins)))
      conflict('动画实例目录已变化。');
    const rebound = rebindAnimationInstances({
      priorSource: parseAnimationSource(oldBytes.toString('utf8')), nextSource: parseAnimationSource(nextBytes.toString('utf8')),
      priorPackage: prior.animation!, nextPackage: next.animation!, selections: instances, scene,
      clocks: JSON.parse(clocks.toString('utf8')) as NativeAnimationSource,
      skins: JSON.parse(skins.toString('utf8')) as { version: 'native-animation-skins/1'; bindings: NativeSkinBinding[] },
    });
    scene = rebound.scene;
    put(selected.source, json(rebound.clocks), 2 * 1024 * 1024);
    put(selected.skins, json(rebound.skins), 2 * 1024 * 1024);
  } else {
    const recipePath = host.recipePath ?? fileURLToPath(new URL('../../sdk/game-sdk/recipes/composite-effect.ts', import.meta.url));
    const stat = statSync(recipePath);
    if (!stat.isFile() || stat.size > 256 * 1024) fail('宿主效果配方无效。');
    const recipe = readFileSync(recipePath);
    if (!original('scripts/engine/composite-effect.ts', 256 * 1024).equals(recipe)) conflict('项目效果框架已变化，未迁移实例。');
    const oldSource = parseEffectSource(oldBytes.toString('utf8')), newSource = parseEffectSource(nextBytes.toString('utf8'));
    for (const item of selection.instances) {
      if (item.kind !== 'effect') fail('效果实例选择无效。');
      const chosen = { instanceId: item.instanceId, slots: item.slots, busId: item.busId };
      const oldAssembly = assembleEffectApplication(oldSource, priorInfo.sourceHash, chosen);
      const nextAssembly = assembleEffectApplication(newSource, nextInfo.sourceHash, chosen);
      const location = effectInstanceLocation(item.instanceId);
      if (!Array.isArray(runtime.modules) || runtime.modules.filter((m: {id: string; source: string}) =>
          m.id === location.moduleId && m.source === location.modulePath).length !== 1)
        conflict('效果实例模块注册不符。');
      if (!Array.isArray(runtime.systems) || runtime.systems.filter((s: {id: string}) => s.id === item.systemId).length !== 1)
        conflict('效果实例系统身份不符。');
      for (const key of oldAssembly.writable) {
        const owners = runtime.systems.flatMap((system: {id: string; writable: Array<{object: string; component: string}>}) => {
          if (!Array.isArray(system.writable)) return conflict('系统写权限结构无效。');
          return system.writable.filter(k => k.object === key.object && k.component === key.component).map(() => system.id);
        });
        if (owners.length !== 1 || owners[0] !== item.systemId) conflict('效果槽的系统写权限已变化。');
      }
      if (oldAssembly.voices.length) {
        const selected = nativeAudioSelection(runtime.audio, runtime.version);
        if (runtime.audio?.version !== 'native-scene-audio/2' || !selected) conflict('效果缺少原 audio2 绑定。');
        const audio = JSON.parse(original(selected.source).toString('utf8'));
        if (!Array.isArray(audio.voices)) conflict('效果声音目录无效。');
        for (const voice of oldAssembly.voices) {
          const rows = audio.voices.filter((v: {id: string}) => v.id === voice.id);
          if (rows.length !== 1 || !isDeepStrictEqual(rows[0], voice)) conflict('效果声音绑定已变化。');
        }
      }
      const rebound = rebindEffectInstance({ prior: oldAssembly, next: nextAssembly, selection: item, scene,
        moduleBytes: original(location.modulePath, 1024 * 1024), frameworkHash: hash(recipe) });
      scene = rebound.scene;
      put(rebound.modulePath, rebound.moduleBytes, 1024 * 1024);
    }
  }
  put(scenePath, Buffer.from(JSON.stringify(scene) + '\n'), 64 * 1024 * 1024);
  for (const [path, value] of before) if (!after.has(path)) after.set(path, value);
  return { version: 'shared-asset-version-review/1', from: { revision: prior.revision, releaseHash: prior.releaseHash },
    to: { revision: next.revision, releaseHash: next.releaseHash },
    instances: selection.instances.map(i => ({ kind: i.kind, instanceId: i.instanceId,
      previousSourceHash: priorInfo.sourceHash, nextSourceHash: nextInfo.sourceHash })),
    savedGames: 'source-revision-validation-required' };
}
