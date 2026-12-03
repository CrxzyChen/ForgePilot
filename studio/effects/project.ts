import type { FileState } from '../contracts/project-transaction.ts';
import type {
  SharedAssetApplyPlan,
  SharedAssetRecord,
} from '../contracts/shared-assets.ts';
import type { EffectApplyInput } from '../contracts/effect-application.ts';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  hash,
  json,
  safeRead,
  optionalRead,
  fail,
  digest,
  semantic,
  LIBRARY_LIMITS,
} from '../asset-library/files.ts';
import {
  readSharedAssetLock,
  SHARED_ASSET_LOCK_PATH,
} from '../asset-library/project-install.ts';
import { validateSharedEffect } from '../asset-library/effect.ts';
import { assertEffectInstallSelection } from '../asset-library/effect-install.ts';

import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
import { ProjectError } from '../contracts/project.ts';

import { parseProjectManifest } from '../project/project-schema.ts';
import { readNativeResourceCatalog } from '../compiler/native-resource-catalog.ts';
import { nativeAudioSelection } from '../compiler/native-audio.ts';
import { compileNativeAudioV2 } from '../compiler/native-audio-v2.ts';
import { validNativeAudioBindingsV2 } from '../resource-validation/native-audio-v2.ts';
import { validateNativeRenderSource } from '../compiler/native-render-source.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import { inspectNativeSpriteImage } from '../compiler/native-sprite-image-inspection.ts';
import { compileNativeModuleWithImports } from '../compiler/native-module-compiler.ts';
import { validateNativeModuleImports } from '../compiler/native-module-imports.ts';
import { assembleEffectApplication } from './effect-application.ts';
import {
  effectInstanceLocation,
  effectInstanceModule,
} from './instance-module.ts';

/** Host-owned locations, never fields accepted from project/ChangeSet input. */
export type EffectApplyHost = {
  recipePath?: string;
  inspectorExecutable?: string;
};
const recipeProjectPath = 'scripts/engine/composite-effect.ts';
type Runtime = {
  version: string;
  scene: string;
  rendering?: unknown;
  audio?: unknown;
  resource_catalog?: string;
  builtin_components: string[];
  modules: { id: string; source: string }[];
  systems: {
    id: string;
    module: string;
    export: string;
    writable: { object: string; component: string }[];
    object_namespace: string | null;
  }[];
};
const state = (path: string, bytes: Buffer | null): FileState => ({
  path,
  content: bytes?.toString('base64') ?? null,
  encoding: 'base64',
});

/** Cold, reviewed application plan. No file write, game trigger or new system. */
export function planEffectApply(
  root: string,
  input: EffectApplyInput,
  host: EffectApplyHost = {},
): SharedAssetApplyPlan {
  if (
    !input ||
    Object.keys(input).sort().join('|') !==
      'assetId|busId|expectedSceneHash|expectedSourceHash|instanceId|libraryId|scenePath|slots|systemId'
  )
    fail('效果应用字段必须完整且明确。');
  semantic(input.libraryId);
  semantic(input.assetId);
  semantic(input.systemId);
  semantic(input.instanceId);
  digest(input.expectedSourceHash);
  digest(input.expectedSceneHash);
  const guards = new Map<string, Buffer | null>();
  const read = (path: string, limit = LIBRARY_LIMITS.metadata): Buffer => {
    if (!guards.has(path)) guards.set(path, safeRead(root, path, limit));
    const bytes = guards.get(path);
    if (!bytes || bytes.length > limit) fail('应用依赖缺失或超出预算：' + path);
    return bytes;
  };
  const readOptional = (path: string, limit: number): Buffer | null => {
    if (!guards.has(path)) guards.set(path, optionalRead(root, path, limit));
    const bytes = guards.get(path)!;
    if (bytes && bytes.length > limit) fail('应用依赖超出预算：' + path);
    return bytes;
  };
  read(SHARED_ASSET_LOCK_PATH);
  const owned = readSharedAssetLock(root).installations.find(
    (i) =>
      i.kind === 'effect' &&
      i.libraryId === input.libraryId &&
      i.assetId === input.assetId,
  );
  if (!owned?.effect) fail('请先把所选复合效果安装到项目。');
  // The lock reader owns its existing schema/ownership checks. Pin its exact read.
  if (
    !safeRead(root, SHARED_ASSET_LOCK_PATH).equals(
      guards.get(SHARED_ASSET_LOCK_PATH)!,
    )
  )
    fail('应用读取期间素材锁已变化。');
  if (owned.effect.sourceHash !== input.expectedSourceHash)
    fail('效果源已变化，请重新选择。', 'EFFECT_SOURCE_CHANGED');
  const project = parseProjectManifest(
    read('project.aigame.json').toString('utf8'),
  );
  const runtime = JSON.parse(
    read('scripts/runtime.json', 1024 * 1024).toString('utf8'),
  ) as Runtime;
  if (
    !Array.isArray(runtime.builtin_components) ||
    !Array.isArray(runtime.modules) ||
    !Array.isArray(runtime.systems)
  )
    fail('运行清单结构无效。');
  const manifest = JSON.parse(
    read('assets/asset-manifest.json').toString('utf8'),
  ) as { schemaVersion: string; assets: SharedAssetRecord[] };
  if (
    manifest.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    new Set(manifest.assets.map((a) => a.id)).size !== manifest.assets.length
  )
    fail('资源清单格式或身份无效。');
  const resources = readNativeResourceCatalog(
    runtime.resource_catalog,
    runtime.version,
    (path, limit) => read(path, limit).toString('utf8'),
  );
  const assets = Object.entries(owned.assets).map(([id, expected]) => {
    const asset = manifest.assets.find((a) => a.id === id);
    if (!asset || hash(json(asset)) !== expected)
      fail('已安装资源注册记录已变化：' + id);
    return asset;
  });
  for (const [id, expected] of Object.entries(owned.runtime)) {
    const resource = resources.find((r) => r.id === id);
    if (!resource || hash(json(resource)) !== expected)
      fail('已安装运行资源版本已变化：' + id);
  }
  if (
    assets
      .filter((a) => a.kind === 'mesh' || a.kind === 'audio')
      .some((a) => !Object.hasOwn(owned.runtime, a.id)) ||
    Object.keys(owned.runtime).some(
      (id) =>
        !assets.some(
          (a) => a.id === id && (a.kind === 'mesh' || a.kind === 'audio'),
        ),
    )
  )
    fail('安装记录的资源与运行目录闭包不一致。');
  let payloadBytes = 0;
  const files = new Map<string, Buffer>();
  for (const file of owned.files) {
    payloadBytes += file.bytes;
    if (payloadBytes > LIBRARY_LIMITS.bytes) fail('效果安装闭包超过预算。');
    const bytes = read(file.path, file.bytes);
    if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      fail('已安装效果依赖已变化：' + file.path);
    files.set(file.path, bytes);
  }
  const admitted = validateSharedEffect(
    {
      kind: 'effect',
      resourceId: owned.resourceId,
      assets,
      files: owned.files,
      effect: owned.effect,
      payloadBytes,
      sourceGuards: [],
      sourceProject: null,
      provenance: [],
    },
    files,
  );
  assertEffectInstallSelection(runtime, admitted.source.audio.length > 0);
  const assembly = assembleEffectApplication(
    admitted.source,
    input.expectedSourceHash,
    { instanceId: input.instanceId, slots: input.slots, busId: input.busId },
  );
  if (
    typeof input.scenePath !== 'string' ||
    !input.scenePath.startsWith(project.paths.scenes + '/') ||
    runtime.scene !== input.scenePath
  )
    fail('请选择当前运行清单明确绑定的项目场景。');
  const sceneBytes = read(input.scenePath, 64 * 1024 * 1024);
  if (hash(sceneBytes) !== input.expectedSceneHash)
    fail('场景已变化，请重新预览。', 'EFFECT_SCENE_CHANGED');
  const scene = JSON.parse(sceneBytes.toString('utf8')) as SceneDocument;
  if (
    scene.schemaVersion !== '2.0.0-alpha.1' ||
    !['3d', 'mixed'].includes(scene.space) ||
    !Array.isArray(scene.objects)
  )
    fail('效果需要已选中的 3D 场景。');
  const objectIds = new Set(scene.objects.map((o) => o.id));
  const componentIds = new Set(
    scene.objects.flatMap((o) => o.components.map((c) => c.id)),
  );
  if (
    objectIds.size !== scene.objects.length ||
    scene.objects.some(
      (o) =>
        o.id === input.instanceId || o.id.startsWith(input.instanceId + '/'),
    ) ||
    assembly.objects.some(
      (o) =>
        objectIds.has(o.id) ||
        componentIds.has(o.id) ||
        o.components.some((c) => objectIds.has(c.id) || componentIds.has(c.id)),
    )
  )
    fail('效果实例或槽位身份已被占用；重复应用或迁移必须明确处理。');
  const systems = runtime.systems.filter((s) => s.id === input.systemId);
  if (
    systems.length !== 1 ||
    !Array.isArray(systems[0].writable) ||
    !runtime.modules.some((m) => m.id === systems[0].module)
  )
    fail('请选择实际已有的游戏系统。');
  const system = systems[0];
  const newKeys = new Set(assembly.writable.map((k) => JSON.stringify(k)));
  if (
    runtime.systems.some(
      (s) =>
        !Array.isArray(s.writable) ||
        s.writable.some((k) => newKeys.has(JSON.stringify(k))),
    )
  )
    fail('已有系统已经声明了候选效果槽位。');
  scene.objects.push(...assembly.objects);
  system.writable.push(...assembly.writable);
  for (const type of assembly.builtinComponents) {
    // Audio descriptors are selected by audio2, not generic builtin_components.
    if (
      !type.startsWith('audio:') &&
      !runtime.builtin_components.includes(type)
    )
      runtime.builtin_components.push(type);
  }
  const changed = new Map<string, Buffer>();
  const selection = nativeAudioSelection(runtime.audio, runtime.version);
  if (selection) {
    const originalAudio: unknown = JSON.parse(
      read(selection.source).toString("utf8"),
    );
    if (
      !originalAudio ||
      typeof originalAudio !== "object" ||
      Array.isArray(originalAudio) ||
      !("voices" in originalAudio) ||
      !Array.isArray(originalAudio.voices)
    )
      fail("音频绑定不是已选 audio2 契约。");
    // A selected authoring source may have no voices until its first effect is
    // applied. Admit the complete candidate, without inventing an initial voice.
    const audio = {
      ...originalAudio,
      voices: [...originalAudio.voices, ...assembly.voices],
    };
    if (!validNativeAudioBindingsV2(audio))
      throw new ProjectError(
        "NATIVE_AUDIO_INVALID",
        "Expected exact native-audio-bindings/2.",
      );
    const active = (key: { object: string; component: string }) => {
      let object = scene.objects.find((o) => o.id === key.object);
      if (
        !object ||
        !object.components.some((c) => c.id === key.component && c.enabled)
      )
        fail('声音总线或监听器没有实际启用。');
      const seen = new Set<string>();
      while (object) {
        if (!object.enabled || seen.has(object.id))
          fail('声音所有者或父级未启用。');
        seen.add(object.id);
        if (!object.parentId) break;
        object = scene.objects.find((o) => o.id === object!.parentId);
        if (!object) fail('声音所有者父级不存在。');
      }
    };
    if (assembly.voices.length) {
      const bus = audio.buses.find((b) => b.id === input.busId);
      if (!bus) fail('请选择当前项目已有的音频总线。');
      active(bus.key);
      active(audio.listener);
    }
    const components: NativeOpenCommand['components'] = scene.objects.flatMap(
      (o) =>
        o.components.map(
          (c) =>
            [
              { object: o.id, component: c.id },
              { component_type: c.type, enabled: c.enabled, value: c.data },
            ] as NativeOpenCommand['components'][number],
        ),
    );
    compileNativeAudioV2(audio, components, resources, read);
    if (assembly.voices.length) changed.set(selection.source, json(audio));
  }
  const rendering = parseNativeRenderSelection(
    runtime.rendering,
    runtime.version,
  );
  if (!rendering) fail('效果应用需要明确的 rendering1 选择。');
  validateNativeRenderSource(scene, resources, rendering, (resource) => {
    const bytes = read(resource.projectPath, 64 * 1024 * 1024);
    if (hash(bytes) !== (resource.derivedHash ?? resource.sourceHash))
      fail('场景图片资源已变化。');
    return inspectNativeSpriteImage(
      bytes,
      resource.projectPath,
      host.inspectorExecutable,
    );
  });
  const recipePath =
    host.recipePath ??
    fileURLToPath(
      new URL(
        '../../sdk/game-sdk/recipes/composite-effect.ts',
        import.meta.url,
      ),
    );
  if (!statSync(recipePath).isFile() || statSync(recipePath).size > 256 * 1024)
    fail('已安装效果 recipe 无效。');
  const recipe = readFileSync(recipePath);
  if (recipe.length > 256 * 1024) fail('已安装效果 recipe 超出预算。');
  const priorRecipe = readOptional(recipeProjectPath, 256 * 1024);
  if (priorRecipe && !priorRecipe.equals(recipe))
    fail('项目已有不同版本效果 recipe；请显式迁移。');
  const { moduleId, modulePath } = effectInstanceLocation(input.instanceId);
  if (readOptional(modulePath, 1024 * 1024) !== null)
    fail('效果实例模块已存在，不能重复应用。');
  const register = (id: string, source: string, allowExisting: boolean) => {
    const existing = runtime.modules.filter((m) => m.source === source);
    if (existing.length > 1 || (!allowExisting && existing.length))
      fail('效果模块路径已注册。');
    if (existing.length) return;
    if (runtime.modules.some((m) => m.id === id))
      fail('效果模块身份已被占用。');
    runtime.modules.push({ id, source });
  };
  register('engine:composite-effect', recipeProjectPath, true);
  register(moduleId, modulePath, false);
  changed.set(recipeProjectPath, recipe);
  changed.set(modulePath, effectInstanceModule(assembly, hash(recipe)));
  if (
    runtime.modules.length > 256 ||
    new Set(runtime.modules.map((m) => m.id)).size !== runtime.modules.length ||
    new Set(runtime.modules.map((m) => m.source)).size !==
      runtime.modules.length
  )
    fail('候选模块身份或容量无效。');
  let scriptBytes = 0;
  const emitted = runtime.modules.map((m) => {
    const bytes = changed.get(m.source) ?? read(m.source, 8 * 1024 * 1024);
    scriptBytes += bytes.length;
    if (scriptBytes > 8 * 1024 * 1024) fail('候选脚本超过原 8 MiB 预算。');
    return {
      source: m.source,
      ...compileNativeModuleWithImports(m.source, bytes.toString('utf8')),
    };
  });
  validateNativeModuleImports(emitted);
  const encodedScene = Buffer.from(JSON.stringify(scene) + '\n'),
    encodedRuntime = json(runtime);
  if (
    encodedScene.length > 64 * 1024 * 1024 ||
    encodedRuntime.length > 1024 * 1024
  )
    fail('效果应用后的场景或运行清单超过原预算。');
  changed.set(input.scenePath, encodedScene);
  changed.set('scripts/runtime.json', encodedRuntime);
  return {
    before: [...guards].map(([path, bytes]) => state(path, bytes)),
    after: [...guards].map(([path, bytes]) =>
      state(path, changed.get(path) ?? bytes),
    ),
    label: '应用复合效果 ' + assembly.source.name,
    message:
      '已准备独立效果槽位与可导入模块；由所选游戏系统显式触发，可从项目历史撤销。',
    data: owned,
  };
}
