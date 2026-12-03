import type { EffectVersionInstance } from '../contracts/shared-asset-versions.ts';
import { isDeepStrictEqual } from 'node:util';

import type { SceneDocument } from '../contracts/scene-documents.ts';
import { digest, fail, hash } from '../asset-library/files.ts';
import {
  effectInstanceLocation,
  effectInstanceModule,
  type EffectAssembly,
} from './instance-module.ts';

export type EffectInstanceRebindInput = {
  /** Both assemblies come from ordinary source/binding admission, not project code. */
  prior: EffectAssembly;
  next: EffectAssembly;
  selection: EffectVersionInstance;
  scene: SceneDocument;
  moduleBytes: Buffer;
  frameworkHash: string;
};
const absent = Symbol('absent');
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function conflict(message: string): never {
  return fail(message, 'ASSET_LIBRARY_LOCAL_CONFLICT');
}
const topologyFailure = (): never =>
  fail(
    '效果版本改变了 cue、槽位或组件拓扑；请显式迁移实例。',
    'ASSET_LIBRARY_REFERENCE_CONFLICT',
  );

/** Only changed source fields participate; unrelated authored values stay owned by
 * the project. Arrays are atomic, objects merge at their changed leaves. */
function merge(
  before: unknown,
  after: unknown,
  current: unknown,
  path: string,
  depth = 0,
): unknown {
  if (depth > 64) fail('效果字段合并超过原 JSON 深度预算。');
  if (isDeepStrictEqual(before, after)) return current;
  if (isDeepStrictEqual(current, before) || isDeepStrictEqual(current, after))
    return after === absent ? absent : structuredClone(after);
  if (record(before) && record(after) && record(current)) {
    const result = { ...current };
    for (const key of new Set([
      ...Object.keys(before),
      ...Object.keys(after),
    ])) {
      const value = merge(
        Object.hasOwn(before, key) ? before[key] : absent,
        Object.hasOwn(after, key) ? after[key] : absent,
        Object.hasOwn(current, key) ? current[key] : absent,
        path + '/' + key,
        depth + 1,
      );
      if (value === absent) delete result[key];
      else
        Object.defineProperty(result, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
    }
    return result;
  }
  return conflict('效果字段存在本地修改，未覆盖：' + path);
}

/** Pure cold rebind. The caller owns final runtime/audio/permissions and resource
 * admission, original file guards and the single approved file transaction. */
export function rebindEffectInstance(input: EffectInstanceRebindInput) {
  const { prior, next, selection, scene, moduleBytes, frameworkHash } = input;
  const location = effectInstanceLocation(selection.instanceId);
  for (const value of [
    selection.expectedSourceHash,
    selection.expectedModuleHash,
    selection.expectedBindingHash,
    selection.expectedFrameworkHash,
    frameworkHash,
  ])
    digest(value);
  if (
    selection.kind !== 'effect' ||
    selection.expectedSourceHash !== prior.sourceHash
  )
    conflict('效果实例的旧源身份已变化。');
  if (selection.expectedFrameworkHash !== frameworkHash)
    conflict('效果实例框架版本不同；不能隐式更新 recipe。');
  if (selection.expectedBindingHash !== prior.binding.bindingHash)
    conflict('效果实例的旧绑定已变化。');
  if (
    moduleBytes.length > 1024 * 1024 ||
    hash(moduleBytes) !== selection.expectedModuleHash ||
    !moduleBytes.equals(effectInstanceModule(prior, frameworkHash))
  )
    conflict('效果实例模块已修改或不是该旧定义的完整生成结果。');

  // Same cue order matters to deterministic seed/dispatch semantics as well as IDs.
  if (
    prior.source.effectId !== next.source.effectId ||
    !isDeepStrictEqual(prior.binding, next.binding) ||
    !isDeepStrictEqual(prior.writable, next.writable) ||
    !isDeepStrictEqual(prior.voices, next.voices) ||
    !isDeepStrictEqual(
      prior.objects.map((o) => [o.id, o.components.map((c) => [c.id, c.type])]),
      next.objects.map((o) => [o.id, o.components.map((c) => [c.id, c.type])]),
    )
  )
    topologyFailure();
  const counts = new Map<string, number>();
  for (const slot of [
    ...prior.binding.bursts,
    ...prior.binding.voices,
    ...prior.binding.lights,
  ])
    counts.set(slot.cueId, (counts.get(slot.cueId) ?? 0) + 1);
  if (
    !selection.slots ||
    Object.keys(selection.slots).length !== counts.size ||
    [...counts].some(([id, count]) => selection.slots[id] !== count) ||
    prior.objects.some((o) => !o.id.startsWith(selection.instanceId + '/')) ||
    prior.objects.some((o) =>
      o.components.some(
        (c) => c.type === 'audio:voice' && c.data.busId !== selection.busId,
      ),
    ) ||
    (!prior.voices.length && selection.busId !== null)
  )
    topologyFailure();
  if (!Array.isArray(scene.objects)) conflict('效果实例场景对象无效。');
  const objectIds = new Set<string>(),
    componentIds = new Set<string>();
  for (const object of scene.objects) {
    if (objectIds.has(object.id) || !Array.isArray(object.components))
      conflict('效果实例场景对象身份重复或组件无效。');
    objectIds.add(object.id);
    for (const component of object.components) {
      if (componentIds.has(component.id))
        conflict('效果实例场景组件身份重复。');
      componentIds.add(component.id);
    }
  }
  const result = structuredClone(scene);
  const objects = new Map(result.objects.map((o) => [o.id, o]));
  const changedComponents: Array<{ object: string; component: string }> = [];
  for (let index = 0; index < prior.objects.length; index++) {
    const before = prior.objects[index],
      after = next.objects[index],
      object = objects.get(before.id);
    if (!object) conflict('效果实例对象不存在：' + before.id);
    for (
      let componentIndex = 0;
      componentIndex < before.components.length;
      componentIndex++
    ) {
      const oldComponent = before.components[componentIndex],
        newComponent = after.components[componentIndex];
      const current = object.components.find((c) => c.id === oldComponent.id);
      if (
        !current ||
        current.type !== oldComponent.type ||
        !record(current.data)
      )
        conflict('效果实例组件身份或类型不符：' + oldComponent.id);
      const merged = merge(
        oldComponent.data,
        newComponent.data,
        current.data,
        before.id + '/' + oldComponent.id,
      );
      if (!isDeepStrictEqual(current.data, merged)) {
        current.data = merged as Record<string, unknown>;
        changedComponents.push({
          object: before.id,
          component: oldComponent.id,
        });
      }
    }
  }
  return {
    scene: result,
    ...location,
    moduleBytes: effectInstanceModule(next, frameworkHash),
    prior,
    next,
    previousBindingHash: prior.binding.bindingHash,
    nextBindingHash: next.binding.bindingHash,
    changedComponents,
  };
}
