import type { FileState } from '../contracts/project-transaction.ts';
import type {
  EnvironmentApplyInput,
  ProjectEnvironments,
} from '../contracts/environment-preset.ts';

import type { SharedAssetApplyPlan } from '../contracts/shared-assets.ts';
import { parseEnvironmentPreset } from './preset.ts';
import {
  readSharedAssetLock,
  SHARED_ASSET_LOCK_PATH,
} from '../asset-library/project-install.ts';
import { safeRead, hash, json, fail } from '../asset-library/files.ts';
import { SceneAuthoringService } from '../workspace/scene-authoring-service.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import { selectedDayNight } from '../resource-validation/native-day-night.ts';
import { selectedWeather } from '../resource-validation/native-weather.ts';

export function projectEnvironments(root: string): ProjectEnvironments {
  const service = new SceneAuthoringService(root);
  return {
    presets: readSharedAssetLock(root)
      .installations.filter((i) => i.kind === 'environment')
      .map((i) => {
        if (i.files.length !== 1) fail('环境副本必须是一个参数文件。');
        const bytes = safeRead(root, i.files[0].path, 16384);
        return {
          libraryId: i.libraryId,
          assetId: i.assetId,
          path: i.files[0].path,
          sourceHash: hash(bytes),
          preset: parseEnvironmentPreset(JSON.parse(bytes.toString('utf8'))),
        };
      }),
    scenes: service
      .listScenes()
      .filter((s) => s.space === '3d' || s.space === 'mixed')
      .map((s) => {
        const scene = service.readScene(s.path);
        const rows = (type: string) =>
          scene.objects
            .filter(
              (o) =>
                o.enabled &&
                !o.locked &&
                o.components.some((c) => c.enabled && c.type === type),
            )
            .map((o) => ({ id: o.id, name: o.name }));
        return {
          path: s.path,
          name: s.name,
          sourceHash: hash(safeRead(root, s.path, 64 * 1024 * 1024)),
          suns: rows('render:directional-light'),
          lamps: rows('render:point-light'),
        };
      }),
  };
}
export function planEnvironmentApply(
  root: string,
  input: EnvironmentApplyInput,
): SharedAssetApplyPlan {
  if (
    !input ||
    Object.keys(input).sort().join('|') !==
      'assetId|expectedSceneHash|expectedSourceHash|libraryId|nightLightObjectIds|parameters|scenePath|sunObjectId' ||
    !Array.isArray(input.nightLightObjectIds) ||
    input.nightLightObjectIds.length > 4 ||
    new Set(input.nightLightObjectIds).size !== input.nightLightObjectIds.length
  )
    fail('环境应用参数无效。');
  const preset = parseEnvironmentPreset(input.parameters);
  const lock = readSharedAssetLock(root),
    owned = lock.installations.find(
      (i) =>
        i.libraryId === input.libraryId &&
        i.assetId === input.assetId &&
        i.kind === 'environment',
    );
  if (!owned || owned.files.length !== 1) fail('请先将环境预设引入项目。');
  const sourcePath = owned.files[0].path,
    source = safeRead(root, sourcePath, 16384);
  if (hash(source) !== input.expectedSourceHash)
    fail('项目预设已变化，请刷新。', 'ENVIRONMENT_SOURCE_CHANGED');
  const local = parseEnvironmentPreset(JSON.parse(source.toString('utf8')));
  if (local.presetId !== owned.resourceId || preset.presetId !== local.presetId)
    fail('应用的预设身份不符。');
  const runtimeBytes = safeRead(root, 'scripts/runtime.json'),
    runtime = JSON.parse(runtimeBytes.toString('utf8'));
  if (
    runtime.version !== 'game-project/10' ||
    runtime.rendering?.version !== 'native-scene-render/1' ||
    !Array.isArray(runtime.builtin_components)
  )
    fail(
      '环境预设需要已明确选择 Project10 与 rendering1 的项目；不会自动迁移版本。',
      'ENVIRONMENT_RUNTIME_UNSUPPORTED',
    );
  const authoring = new SceneAuthoringService(root);
  if (
    typeof input.scenePath !== 'string' ||
    !authoring.listScenes().some((s) => s.path === input.scenePath)
  )
    fail('请选择项目场景。');
  const sceneBytes = safeRead(root, input.scenePath, 64 * 1024 * 1024);
  if (hash(sceneBytes) !== input.expectedSceneHash)
    fail('场景已变化，请重新预览。', 'ENVIRONMENT_SCENE_CHANGED');
  const scene = authoring.readScene(input.scenePath);
  if (!['3d', 'mixed'].includes(scene.space)) fail('环境预设需要 3D 场景。');
  const find = (id: string, ownerType: string) => {
    const object = scene.objects.find((o) => o.id === id);
    if (
      !object ||
      !object.enabled ||
      object.locked ||
      object.components.filter((c) => c.type === ownerType && c.enabled)
        .length !== 1
    )
      fail('请选择已启用、未锁定的灯光对象。');
    const seen = new Set<string>();
    let parent = object;
    while (parent.parentId) {
      if (seen.has(parent.id)) fail('场景父级循环。');
      seen.add(parent.id);
      const p = scene.objects.find((o) => o.id === parent.parentId);
      if (!p || !p.enabled || p.locked)
        fail('目标灯光的父级不可编辑或未启用。');
      parent = p;
    }
    return object;
  };
  const sun = find(input.sunObjectId, 'render:directional-light');
  if (
    scene.objects.some(
      (o) =>
        o.id !== sun.id &&
        o.components.some(
          (c) =>
            c.enabled &&
            (c.type === 'render:day-night' || c.type === 'render:weather'),
        ),
    )
  )
    fail('场景已有其他昼夜或天气所有者，请先明确处理冲突。');
  if (sun.components.some((c) => c.type === 'render:environment' && c.enabled))
    fail('太阳正在使用图片环境；请先明确关闭图片环境。');
  const upsert = (
    object: SceneObjectDocument,
    type: string,
    data: Record<string, string | number> | null,
  ) => {
    const rows = object.components.filter((c) => c.type === type);
    if (rows.length > 1) fail('环境组件身份重复。');
    if (!data) {
      object.components = object.components.filter((c) => c.type !== type);
      return;
    }
    if (rows[0]) {
      rows[0].enabled = true;
      rows[0].data = structuredClone(data);
    } else {
      const id =
        object.id.split(':')[0] +
        ':environment-' +
        hash(object.id + '/' + type).slice(0, 24);
      if (scene.objects.some((o) => o.components.some((c) => c.id === id)))
        fail('环境组件身份冲突。');
      object.components.push({
        id,
        type,
        enabled: true,
        data: structuredClone(data),
      });
    }
    if (!runtime.builtin_components.includes(type))
      runtime.builtin_components.push(type);
  };
  upsert(sun, 'render:day-night', preset.dayNight);
  upsert(sun, 'render:weather', preset.weather);
  for (const id of input.nightLightObjectIds)
    upsert(
      find(id, 'render:point-light'),
      'render:night-light',
      preset.nightLight,
    );
  let days = 0,
    nights = 0;
  for (const o of scene.objects) {
    const check = selectedDayNight(o);
    selectedWeather(o);
    days += Number(check.day);
    nights += Number(check.night);
  }
  if (days !== 1 || nights > 4) fail('环境所有者或夜灯超过现有预算。');
  const state = (path: string, bytes: Buffer): FileState => ({
    path,
    content: bytes.toString('base64'),
    encoding: 'base64',
  });
  const before = [
    state(sourcePath, source),
    state(input.scenePath, sceneBytes),
    state('scripts/runtime.json', runtimeBytes),
    state(SHARED_ASSET_LOCK_PATH, safeRead(root, SHARED_ASSET_LOCK_PATH)),
  ];
  return {
    before,
    after: [
      before[0],
      state(input.scenePath, json(scene)),
      state('scripts/runtime.json', json(runtime)),
      before[3],
    ],
    label: '应用环境预设 ' + preset.name,
    message: '环境参数已复制到所选场景；可在检查器调整或从项目历史撤销。',
    data: owned,
  };
}
