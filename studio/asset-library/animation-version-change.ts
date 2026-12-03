import type {
  AnimationVersionInstance,
  InstanceKey,
} from '../contracts/shared-asset-versions.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { NativeAnimationSource } from '../contracts/compiled-project.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { SharedAnimationPackage } from '../contracts/shared-assets.ts';
import type { NativeSkinBinding } from '../compiler/native-animation-skins.ts';
import { parseAnimationInstance } from '../animation/animation-instance.ts';

import { fail } from './files.ts';

export type AnimationSkinCatalog = {
  version: 'native-animation-skins/1';
  bindings: NativeSkinBinding[];
};
export type AnimationRebindInput = {
  priorSource: AnimationSource;
  nextSource: AnimationSource;
  priorPackage: SharedAnimationPackage;
  nextPackage: SharedAnimationPackage;
  selections: AnimationVersionInstance[];
  scene: SceneDocument;
  clocks: NativeAnimationSource;
  skins: AnimationSkinCatalog;
};

function conflict(message: string): never {
  return fail(message, 'ASSET_LIBRARY_REFERENCE_CONFLICT');
}
const key = (value: InstanceKey) =>
  JSON.stringify([value.object, value.component]);
function unique<T>(
  values: readonly T[],
  identity: (value: T) => string,
  label: string,
) {
  const result = new Map<string, T>();
  for (const value of values) {
    const id = identity(value);
    if (result.has(id)) conflict('动画迁移存在重复' + label + '：' + id);
    result.set(id, value);
  }
  return result;
}
function retained(
  prior: readonly string[],
  next: readonly string[],
  label: string,
) {
  const before = unique(prior, (value) => value, label),
    after = unique(next, (value) => value, label);
  for (const id of before.keys())
    if (!after.has(id)) conflict('动画迁移不能移除局部' + label + '：' + id);
}

/** Pure authoring rebind of already-admitted single-skin packages. The caller
 * owns original byte/hash guards, resource publication, the final reference
 * scan and ordinary multi-file compiler admission. No session state is moved. */
export function rebindAnimationInstances(input: AnimationRebindInput) {
  const { priorSource, nextSource, priorPackage, nextPackage, selections } =
    input;
  if (
    !selections.length ||
    selections.length > 64 ||
    input.clocks.version !== 'native-animation-clocks/1' ||
    input.skins.version !== 'native-animation-skins/1'
  )
    conflict('动画迁移需要明确的 /2 实例和原 clock/skin 目录。');
  if (
    priorSource.animationId !== nextSource.animationId ||
    priorSource.skins.length !== 1 ||
    nextSource.skins.length !== 1 ||
    priorPackage.version !== 'shared-animation-package/1' ||
    nextPackage.version !== 'shared-animation-package/1'
  )
    conflict('动画迁移必须保持已安装动画身份和单 skin 包。');
  const oldSkin = priorSource.skins[0]!,
    newSkin = nextSource.skins[0]!;
  if (
    priorPackage.skinId !== oldSkin.id ||
    nextPackage.skinId !== newSkin.id ||
    oldSkin.id !== newSkin.id ||
    oldSkin.skeletonId !== newSkin.skeletonId ||
    oldSkin.meshPartId !== newSkin.meshPartId ||
    oldSkin.meshResourceId !== priorPackage.meshResourceId ||
    newSkin.meshResourceId !== nextPackage.meshResourceId
  )
    conflict('动画迁移不能改变 skin、骨架或模型局部 part 身份。');
  retained(
    priorSource.nodes.map((n) => n.id),
    nextSource.nodes.map((n) => n.id),
    '节点',
  );
  retained(
    priorSource.skeletons.map((s) => s.id),
    nextSource.skeletons.map((s) => s.id),
    '骨架',
  );
  for (const skeleton of priorSource.skeletons) {
    const next = nextSource.skeletons.find((s) => s.id === skeleton.id)!;
    retained(
      skeleton.bones.map((b) => b.id),
      next.bones.map((b) => b.id),
      '骨骼',
    );
  }
  retained(
    priorSource.clips.map((c) => c.id),
    nextSource.clips.map((c) => c.id),
    '动作',
  );
  retained(
    oldSkin.vertices.map((v) => v.vertexId),
    newSkin.vertices.map((v) => v.vertexId),
    '顶点',
  );

  const scene = structuredClone(input.scene),
    clocks = structuredClone(input.clocks),
    skins = structuredClone(input.skins);
  const objects = unique(scene.objects, (object) => object.id, '场景对象');
  for (const object of scene.objects)
    unique(object.components, (component) => component.id, '组件');
  const clockRows = unique(
    clocks.bindings,
    (binding) => binding.id,
    'clock 实例',
  );
  unique(clocks.bindings, (binding) => key(binding.key), 'clock 键');
  const catalog = unique(clocks.catalog, (row) => row.id, '动画目录');
  const skinRows = unique(skins.bindings, (binding) => key(binding), 'skin 键');
  unique(skins.bindings, (binding) => binding.object, 'skin 对象');
  const oldCatalog = catalog.get(priorSource.animationId);
  if (
    !oldCatalog ||
    oldCatalog.ticks_per_second !== priorSource.ticksPerSecond ||
    oldCatalog.clips.length !== priorSource.clips.length ||
    new Set(oldCatalog.clips.map((c) => c.id)).size !==
      oldCatalog.clips.length ||
    oldCatalog.clips.some(
      (c) =>
        !priorSource.clips.some(
          (p) => p.id === c.id && p.durationTicks === c.duration_ticks,
        ),
    )
  )
    conflict('原 clock 目录与已安装动画源不一致。');

  const selectedInstances = new Set<string>(),
    selectedClocks = new Set<string>(),
    selectedSkins = new Set<string>();
  for (const selection of selections) {
    if (
      selection.kind !== 'animation' ||
      selection.expectedSourceHash !== priorPackage.sourceHash ||
      !selection.skinKeys.length ||
      selection.skinKeys.length > 64
    )
      conflict('动画迁移选择与原源摘要或 skin 范围不一致。');
    const clockKey = key(selection.clockKey);
    if (
      selectedInstances.has(selection.instanceId) ||
      selectedClocks.has(clockKey)
    )
      conflict('同一动画实例或 clock 键不能重复选择。');
    selectedInstances.add(selection.instanceId);
    selectedClocks.add(clockKey);
    const binding = clockRows.get(selection.instanceId),
      clockObject = objects.get(selection.clockKey.object),
      clock = clockObject?.components.find(
        (c) => c.id === selection.clockKey.component,
      );
    if (
      !binding ||
      key(binding.key) !== clockKey ||
      binding.animation !== priorSource.animationId ||
      !clockObject?.enabled ||
      !clock?.enabled ||
      clock.type !== 'animation:clock' ||
      clock.data.instanceId !== selection.instanceId ||
      clock.data.animationId !== priorSource.animationId
    )
      conflict('显式 clock 键与场景/目录实例不一致。');
    // Reuse ordinary authored clock admission. In particular, legal seek
    // positions beyond clip duration are not silently reset or rescaled.
    const { speedNumerator, speedDenominator, ...clockData } = clock.data;
    parseAnimationInstance(
      JSON.stringify({
        ...clockData,
        speed: { numerator: speedNumerator, denominator: speedDenominator },
      }),
      priorSource,
    );
    parseAnimationInstance(
      JSON.stringify({
        ...clockData,
        speed: { numerator: speedNumerator, denominator: speedDenominator },
      }),
      nextSource,
    );
    for (const skinKey of selection.skinKeys) {
      const id = key(skinKey);
      if (selectedSkins.has(id)) conflict('同一 skin 键不能重复选择。');
      selectedSkins.add(id);
      const skin = skinRows.get(id),
        object = objects.get(skinKey.object);
      if (
        !skin ||
        skin.instance !== selection.instanceId ||
        skin.sourcePath !== priorPackage.sourcePath ||
        skin.sourceHash !== priorPackage.sourceHash ||
        skin.skinId !== priorPackage.skinId ||
        !object?.enabled ||
        object.components.some(
          (c) => c.id === skinKey.component || c.type === 'render:animation',
        )
      )
        conflict('显式 skin 键、原源 pin 或 mesh 对象不一致。');
      const meshes = object.components.filter(
        (c) => c.enabled && c.type === 'render:mesh3d',
      );
      if (
        meshes.length !== 1 ||
        meshes[0]!.data.mesh !== priorPackage.meshResourceId
      )
        conflict('已应用 skin 必须引用原安装网格。');
      meshes[0]!.data.mesh = nextPackage.meshResourceId;
      skin.sourcePath = nextPackage.sourcePath;
      skin.sourceHash = nextPackage.sourceHash;
    }
  }
  // A catalog row is shared. Neither unselected clocks nor old/differently
  // pinned skins belonging to the selected clocks may inherit a new version.
  for (const binding of input.clocks.bindings)
    if (
      binding.animation === priorSource.animationId &&
      !selectedInstances.has(binding.id)
    )
      conflict('共享动画目录仍被未选择的实例引用：' + binding.id);
  for (const binding of input.skins.bindings)
    if (
      (binding.sourceHash === priorPackage.sourceHash ||
        binding.sourcePath === priorPackage.sourcePath ||
        selectedInstances.has(binding.instance)) &&
      !selectedSkins.has(key(binding))
    )
      conflict('旧动画源或所选实例仍有未选择的 skin 绑定：' + key(binding));
  oldCatalog.ticks_per_second = nextSource.ticksPerSecond;
  oldCatalog.clips = nextSource.clips.map((c) => ({
    id: c.id,
    duration_ticks: c.durationTicks,
  }));
  return { scene, clocks, skins };
}
