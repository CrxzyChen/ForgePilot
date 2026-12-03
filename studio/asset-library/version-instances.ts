import type {
  AnimationVersionInstance,
  EffectVersionInstance,
  SharedAssetVersionDiscovery,
} from '../contracts/shared-asset-versions.ts';
import type { FileState } from '../contracts/project-transaction.ts';
import { isAbsolute } from 'node:path';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { NativeAnimationSource } from '../contracts/compiled-project.ts';
import type { NativeSkinBinding } from '../compiler/native-animation-skins.ts';

import type { EffectBindings } from '../../sdk/game-sdk/recipes/composite-effect.ts';

import { nativeAnimationSelection } from '../compiler/native-animation.ts';
import { parseEffectSource } from '../resource-validation/effect-source.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { assembleEffectApplication } from '../effects/effect-application.ts';
import {
  effectInstanceLocation,
  effectInstanceModule,
} from '../effects/instance-module.ts';
import { planVersionBindings } from './project-version-change.ts';
import {
  readSharedAssetLock,
  SHARED_ASSET_LOCK_PATH,
} from './project-install.ts';
import { digest, fail, hash, safeRead, semantic } from './files.ts';

type Input = { assetId: string; expectedInstalledHash: string };
type Runtime = {
  version: string;
  scene: string;
  animation?: unknown;
  modules: Array<{ id: string; source: string }>;
  systems: Array<{
    id: string;
    writable: Array<{ object: string; component: string }>;
  }>;
};
function conflict(message: string): never {
  return fail(message, 'ASSET_LIBRARY_REFERENCE_CONFLICT');
}

/** Inspect one installation in the selected runtime scene. No guest execution,
 * target-release guess, file write, or replacement of the installer's final
 * unselected-reference scan. All returned pins are rechecked during prepare. */
export function discoverVersionInstances(
  root: string,
  libraryId: string,
  input: Input,
  host: { recipePath?: string },
): SharedAssetVersionDiscovery {
  semantic(libraryId);
  if (
    !input ||
    Object.keys(input).sort().join('|') !== 'assetId|expectedInstalledHash'
  )
    fail('实例发现参数无效。');
  semantic(input.assetId);
  digest(input.expectedInstalledHash);
  const captured = new Map<string, Buffer>();
  let retained = 0;
  const read = (path: string, maximum = 2 * 1024 * 1024): Buffer => {
    const old = captured.get(path);
    if (old) {
      if (old.length > maximum) fail('实例文件超过预算：' + path);
      return old;
    }
    const bytes = safeRead(
      root,
      path,
      Math.min(maximum, 64 * 1024 * 1024 - retained),
    );
    retained += bytes.length;
    captured.set(path, bytes);
    return bytes;
  };
  // Pin the same lock bytes consumed by the existing strict ownership parser.
  const lockBytes = read(SHARED_ASSET_LOCK_PATH);
  const lock = readSharedAssetLock(root);
  if (!safeRead(root, SHARED_ASSET_LOCK_PATH).equals(lockBytes))
    conflict('素材锁读取期间已变化。');
  const prior = lock.installations.find(
    (i) => i.libraryId === libraryId && i.assetId === input.assetId,
  );
  if (!prior || prior.releaseHash !== input.expectedInstalledHash)
    conflict('已安装素材版本已变化。');
  if (prior.kind !== 'animation' && prior.kind !== 'effect')
    fail('此素材类型没有可迁移实例。');
  const info = prior.animation ?? prior.effect;
  if (!info) fail('已安装素材缺少源描述。');
  const sourceBytes = read(
    info.sourcePath,
    prior.kind === 'effect' ? 256 * 1024 : 4 * 1024 * 1024,
  );
  if (hash(sourceBytes) !== info.sourceHash) conflict('已安装源已有本地修改。');
  const runtime = JSON.parse(
    read('scripts/runtime.json', 1024 * 1024).toString('utf8'),
  ) as Runtime;
  if (
    typeof runtime.scene !== 'string' ||
    !runtime.scene.startsWith('scenes/') ||
    !Array.isArray(runtime.modules) ||
    !Array.isArray(runtime.systems)
  )
    fail('当前运行场景或模块列表无效。');
  const sceneBytes = read(runtime.scene, 64 * 1024 * 1024);
  const scene = JSON.parse(sceneBytes.toString('utf8')) as SceneDocument;
  if (!Array.isArray(scene.objects)) fail('当前场景结构无效。');
  const result: SharedAssetVersionDiscovery = {
    version: 'shared-asset-version-instances/1',
    libraryId,
    assetId: input.assetId,
    installedReleaseHash: prior.releaseHash,
    kind: prior.kind,
    scene: {
      path: runtime.scene,
      name: scene.name,
      sourceHash: hash(sceneBytes),
    },
    candidates: [],
    conflicts: [],
    scope: 'current-runtime-scene',
  };
  const report = (path: string, instanceId: string | null, error: unknown) => {
    if (result.conflicts.length >= 256) fail('实例冲突数量超过预算。');
    result.conflicts.push({
      path,
      instanceId,
      code: 'ASSET_LIBRARY_REFERENCE_CONFLICT',
      message: error instanceof Error ? error.message : String(error),
    });
  };
  const common = {
    scenePath: runtime.scene,
    expectedSceneHash: hash(sceneBytes),
    expectedSourceHash: info.sourceHash,
  };
  try {
    if (prior.kind === 'animation') {
      const source = parseAnimationSource(sourceBytes.toString('utf8'));
      if (source.animationId !== prior.resourceId)
        conflict('动画源身份与安装记录不一致。');
      const authoredClocks = scene.objects.flatMap((o) =>
        o.components
          .filter(
            (c) =>
              c.type === 'animation:clock' &&
              c.data.animationId === source.animationId,
          )
          .map((c) => ({ object: o.id, component: c.id })),
      );
      const selection = nativeAnimationSelection(
        runtime.animation,
        runtime.version,
      );
      if (selection) {
        if (
          !selection.skins ||
          (runtime.animation as { version: string }).version !==
            'native-scene-animation/2'
        )
          conflict('已应用动画实例发现需要明确的 animation2 clock/skin 目录。');
        const clocksBytes = read(selection.source),
          skinsBytes = read(selection.skins);
        const clocks = JSON.parse(
          clocksBytes.toString('utf8'),
        ) as NativeAnimationSource;
        const skins = JSON.parse(skinsBytes.toString('utf8')) as {
          bindings: NativeSkinBinding[];
        };
        if (!Array.isArray(clocks.bindings) || !Array.isArray(skins.bindings))
          conflict('动画绑定目录结构无效。');
        const rows = clocks.bindings.filter(
          (b) => b.animation === source.animationId,
        );
        if (
          authoredClocks.some(
            (k) =>
              rows.filter(
                (r) =>
                  r.key.object === k.object && r.key.component === k.component,
              ).length !== 1,
          )
        )
          conflict('动画场景仍有未注册或重复 clock 引用。');
        for (const row of rows) {
          const item: AnimationVersionInstance = {
            ...common,
            kind: 'animation',
            instanceId: row.id,
            clockKey: row.key,
            skinKeys: skins.bindings
              .filter((b) => b.instance === row.id)
              .map((b) => ({ object: b.object, component: b.component })),
            expectedClockCatalogHash: hash(clocksBytes),
            expectedSkinCatalogHash: hash(skinsBytes),
          };
          result.candidates.push({
            instanceId: row.id,
            label:
              scene.objects.find((o) => o.id === row.key.object)?.name ??
              row.id,
            selection: item,
          });
        }
        if (
          !rows.length &&
          skins.bindings.some(
            (b) =>
              b.sourcePath === info.sourcePath ||
              b.sourceHash === info.sourceHash,
          )
        )
          conflict('旧动画源仍有无法对应 clock 的 skin 引用。');
      } else if (authoredClocks.length)
        conflict('场景动画 clock 缺少已选择的目录。');
      // Direct render:animation is a different authoring contract, not a guessed /2 instance.
      if (
        scene.objects.some((o) =>
          o.components.some(
            (c) =>
              c.type === 'render:animation' &&
              (c.data.sourcePath === info.sourcePath ||
                c.data.sourceHash === info.sourceHash),
          ),
        )
      )
        conflict('存在非 clock/skin 目录的动画引用，请显式迁移该作者合同。');
    } else {
      const source = parseEffectSource(sourceBytes.toString('utf8'));
      if (source.effectId !== prior.resourceId)
        conflict('效果源身份与安装记录不一致。');
      if (!host.recipePath || !isAbsolute(host.recipePath))
        fail('实例发现缺少可信宿主效果配方。');
      let moduleBytes = 0;
      for (const guestModule of runtime.modules) {
        if (typeof guestModule.source !== 'string' || typeof guestModule.id !== 'string')
          conflict('模块注册无效。');
        if (
          !guestModule.source.startsWith('scripts/effects/') &&
          !guestModule.id.startsWith('effect:')
        )
          continue;
        try {
          const bytes = read(
            guestModule.source,
            Math.min(1024 * 1024, 8 * 1024 * 1024 - moduleBytes),
          );
          moduleBytes += bytes.length;
          const lines = bytes.toString('utf8').split('\n');
          const literal = (line: number, prefix: string): unknown => {
            const text = lines[line];
            if (!text?.startsWith(prefix) || !text.endsWith(';'))
              conflict('效果模块不是受支持的完整生成源。');
            return JSON.parse(text.slice(prefix.length, -1));
          };
          const moduleSource = parseEffectSource(
            JSON.stringify(
              literal(3, 'export const source: EffectDefinition = '),
            ),
          );
          const sourceHash = literal(1, 'export const sourceHash = ');
          const frameworkHash = literal(2, 'export const frameworkHash = ');
          digest(sourceHash);
          digest(frameworkHash);
          const binding = literal(
            4,
            'export const binding: EffectBindings = ',
          ) as EffectBindings;
          const all = [...binding.bursts, ...binding.voices, ...binding.lights];
          if (!all.length || all.length > 36) conflict('效果绑定槽数量无效。');
          const segments = all[0].id.split('/');
          segments.splice(-2);
          const instanceId = segments.join('/');
          const slots: Record<string, number> = {};
          for (const slot of all)
            slots[slot.cueId] = (slots[slot.cueId] ?? 0) + 1;
          const buses = binding.voices.map((slot) => {
            const object = scene.objects.find((o) => o.id === slot.object);
            const voices = object?.components.filter(
              (c) => c.type === 'audio:voice' && c.data.voiceId === slot.voice,
            );
            if (voices?.length !== 1) conflict('效果声音槽与场景组件不一致。');
            return voices[0].data.busId;
          });
          if (buses.some((b) => b !== buses[0]))
            conflict('效果声音槽 bus 身份不一致。');
          const busId = buses.length ? buses[0] : null;
          if (busId !== null) semantic(busId);
          const assembly = assembleEffectApplication(moduleSource, sourceHash, {
            instanceId,
            slots,
            busId,
          });
          const location = effectInstanceLocation(instanceId);
          if (
            guestModule.id !== location.moduleId ||
            guestModule.source !== location.modulePath ||
            !bytes.equals(effectInstanceModule(assembly, frameworkHash))
          )
            conflict('效果模块已有本地编辑或注册身份不符。');
          if (moduleSource.effectId !== source.effectId) continue;
          if (sourceHash !== info.sourceHash)
            conflict('效果模块固定了不同的已安装源版本。');
          const owners = new Set<string>();
          for (const key of assembly.writable) {
            const rows = runtime.systems.flatMap((s) => {
              if (!Array.isArray(s.writable)) conflict('系统写权限结构无效。');
              return s.writable
                .filter(
                  (k) =>
                    k.object === key.object && k.component === key.component,
                )
                .map(() => s.id);
            });
            if (rows.length !== 1) conflict('效果槽缺少唯一的系统写权限。');
            owners.add(rows[0]);
          }
          if (owners.size !== 1) conflict('效果槽属于不同系统。');
          const item: EffectVersionInstance = {
            ...common,
            kind: 'effect',
            instanceId,
            slots,
            busId,
            systemId: [...owners][0],
            expectedModuleHash: hash(bytes),
            expectedBindingHash: binding.bindingHash,
            expectedFrameworkHash: frameworkHash,
          };
          result.candidates.push({
            instanceId,
            label: instanceId,
            selection: item,
          });
        } catch (error) {
          report(guestModule.source, null, error);
        }
      }
    }
    if (result.candidates.length > 64) conflict('实例候选数量超过 64。');
    if (result.candidates.length) {
      // Reuse exactly the migration validator against an unchanged target. This
      // checks topology, catalog sharing, source/framework pins and permissions;
      // the returned edited maps are deliberately discarded, never written.
      const before = new Map<string, FileState>();
      const guard = (path: string) => {
        const bytes = read(
          path,
          path === runtime.scene ? 64 * 1024 * 1024 : 4 * 1024 * 1024,
        );
        before.set(path, {
          path,
          encoding: 'base64',
          content: bytes.toString('base64'),
        });
        return bytes;
      };
      planVersionBindings(
        prior,
        prior,
        {
          version: 'shared-asset-version-change/1',
          instances: result.candidates.map((c) => c.selection),
        },
        before,
        new Map(),
        guard,
        host,
      );
    }
  } catch (error) {
    report(runtime.scene, null, error);
    result.candidates = [];
  }
  for (const [path, bytes] of captured)
    if (!safeRead(root, path, bytes.length).equals(bytes))
      conflict('实例发现期间源已变化：' + path);
  return result;
}
