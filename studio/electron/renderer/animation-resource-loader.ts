import { parseAnimationBoneLodBinding } from '../../resource-validation/animation-bone-lod-binding.ts';
import { type AnimationBoneLodBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationResourcePreview, AnimationResourcePreviewRequest } from '../model-import-preview-requests.ts';
import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationRetargetBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationLayerBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationConstraintBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationMorphBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationMorphRetargetBinding } from '../../contracts/animation-bindings.ts';
import { parseAnimationLodBinding } from '../../resource-validation/animation-lod-binding.ts';
import { type AnimationLodBinding } from '../../contracts/animation-bindings.ts';
import { admitSelectedPaletteSource } from './selected-frame-palette-cache.ts';
import { selectAnimationLod } from '../../animation/animation-lod.ts';
import {NativeControllerPresentationResource} from './native-controller-presentation-resource.ts';
import {isOwnedNativeControllerResourceCatalog} from '../../resource-validation/native-controller-render.ts';
export type AnimationResourceTarget = {
  controller?: import('../../contracts/native-controller-resources.ts').NativeControllerResourceCatalog;
  resourceId: string;
  expectedArtifactHash: string;
  binding:
    | import('../../contracts/animation-bindings.ts').AnimationNodeLayerBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeMachineBinding
    | import('../../contracts/animation-bindings.ts').AnimationNodeBinding
    | AnimationSceneBinding
    | AnimationLayerBinding
    | AnimationRetargetBinding;
  constraints?: AnimationConstraintBinding;
  morph?: AnimationMorphBinding | AnimationMorphRetargetBinding;
  animationLod?: AnimationLodBinding;
  boneLod?: AnimationBoneLodBinding;
};
/** Playback anchors belong to drawable instances and do not invalidate shared resource buffers. */
type CatalogKeys = { encoded: string; keys: Map<string, string>; bytes: number };
const catalogSerializations = new WeakMap<object, CatalogKeys>();
export function animationResourceKey(target: AnimationResourceTarget): string {
  const values = [
    target.resourceId,
    target.expectedArtifactHash,
    target.binding.sourcePath,
    target.binding.descriptorPath,
    target.controller ?? null,
    ...(target.binding.schemaVersion === '1.9.0' ? ['selected-residency/1.9.0'] : []),
    ...(target.binding.schemaVersion === '1.8.0' || target.binding.schemaVersion === '1.9.0'
      ? [target.binding.sourceHash]
      : []),
    target.binding.schemaVersion === '1.5.0' ||
    target.binding.schemaVersion === '1.6.0' ||
    target.binding.schemaVersion === '1.7.0'
      ? target.binding.meshBindingId
      : target.binding.skinId,
    target.morph ?? null,
    target.animationLod ?? null,
    target.boneLod ?? null,
    target.binding.schemaVersion === '1.4.0' ? target.binding.retarget : null,
    target.constraints
      ? [
          target.constraints.constraintPath,
          target.constraints.constraintHash,
          target.constraints.sourceHash,
        ]
      : null,
    ...(target.binding.schemaVersion === '1.2.0' ||
    target.binding.schemaVersion === '1.6.0'
      ? [
          target.binding.layerStack.path,
          target.binding.layerStack.stackHash,
          target.binding.layerStack.sourceHash,
        ]
      : target.binding.machine
        ? [
            target.binding.machine.path,
            (target.binding.schemaVersion === '1.7.0'
              ? target.binding.machine
              : target.binding.machine.checkpoint
            ).machineHash,
            (target.binding.schemaVersion === '1.7.0'
              ? target.binding.machine
              : target.binding.machine.checkpoint
            ).sourceHash,
          ]
        : []),
  ];
  const catalog = target.controller;
  if (!catalog || !isOwnedNativeControllerResourceCatalog(catalog)) return JSON.stringify(values);
  let owner = catalogSerializations.get(catalog);
  const encoded = owner?.encoded ?? JSON.stringify(catalog);
  if (!owner && encoded.length <= 16384) {
    owner = { encoded, keys: new Map(), bytes: encoded.length * 2 };
    catalogSerializations.set(catalog, owner);
  }
  // Serialize every effective mutable field on every call, preserving getters
  // and errors before reuse. Adjacent complete JSON arrays identify the pair.
  const prefix = JSON.stringify(values.slice(0, 4)), suffix = JSON.stringify(values.slice(5));
  const identity = prefix + suffix;
  const previous = owner?.keys.get(identity);
  if (previous !== undefined) return previous;
  const key = prefix.slice(0, -1) + ',' + encoded + ',' + suffix.slice(1);
  const bytes = (identity.length + key.length) * 2 + 128;
  // Weak catalog ownership; at most64keys/1MiB of estimated retained strings.
  // Large/over-capacity inputs retain the original uncached formatter behavior.
  if (owner && owner.keys.size < 64 && owner.bytes + bytes <= 1024 * 1024) {
    owner.keys.set(identity, key); owner.bytes += bytes;
  }
  return key;
}
export type AnimationResourceState = AnimationResourceTarget & {
  controllerPresentation?: NativeControllerPresentationResource;
  key: string;
  status: 'queued' | 'loading' | 'ready' | 'error';
  message?: string;
  data?: AnimationResourcePreview;
};
type Entry = AnimationResourceState & {
  requestId: string;
  cancelled: boolean;
  bytes?: number;
};
type Api = {
  readSource: (path: string) => Promise<{ hash: string }>;
  load: (
    request: AnimationResourcePreviewRequest,
  ) => Promise<AnimationResourcePreview>;
  cancel: (requestId: string) => void;
};
/** Bounded pending requests per viewport; removed revisions never publish late results. */
export class AnimationResourceLoader {
  private entries = new Map<string, Entry>();
  private readonly active = new Set<Entry>();
  private disposed = false;
  private sequence = 0;
  private readonly prefix = crypto.randomUUID().replaceAll('-', '');
  private readonly api: Api;
  private readonly changed: (states: AnimationResourceState[]) => void;
  private readonly concurrency: 1 | 2;
  private readonly notifications: 'all' | 'resource-state';
  constructor(api: Api, changed: (states: AnimationResourceState[]) => void,
    concurrency: 1 | 2 = 1, notifications: 'all' | 'resource-state' = 'all') {
    if (concurrency !== 1 && concurrency !== 2) throw Error('ANIMATION_RESOURCE_CONCURRENCY_INVALID');
    if (notifications !== 'all' && notifications !== 'resource-state') throw Error('ANIMATION_RESOURCE_NOTIFICATION_INVALID');
    this.concurrency = concurrency;
    this.notifications = notifications;
    this.api = api;
    this.changed = changed;
  }
  setTargets(targets: readonly AnimationResourceTarget[]) {
    if (this.disposed) return;
    let resourceChanged = false;
    const desired = new Map(
      targets.map((target) => [animationResourceKey(target), target]),
    );
    for (const [key, entry] of this.entries)
      if (!desired.has(key)) {
        resourceChanged = true;
        entry.cancelled = true;
        this.api.cancel(entry.requestId);
        this.entries.delete(key);
      }
    for (const [key, target] of desired)
      if (!this.entries.has(key)) {
        resourceChanged = true;
        this.entries.set(key, {
          ...structuredClone(target),
          key,
          status: 'queued',
          requestId: `animation_${this.prefix}_${this.sequence++}`,
          cancelled: false,
        });
      }
    for (const [key, target] of desired) {
      const entry = this.entries.get(key);
      if (entry) entry.binding = structuredClone(target.binding);
    }
    if (this.entries.size > 64) {
      resourceChanged = true;
      for (const entry of this.entries.values()) {
        entry.cancelled = true;
        this.api.cancel(entry.requestId);
        entry.data = undefined;
        entry.controllerPresentation = undefined;
        entry.bytes = undefined;
        entry.status = 'error';
        entry.message = '可见动画资源超过 64 个加载预算。';
      }
    }
    // Pending reads, retry and refresh still see the latest binding above.
    // The viewport reads live playback from its drawable; a same-key clock
    // update must not replace resource state and reinstall its draw effect.
    if (resourceChanged || this.notifications === 'all') this.notify();
    this.pump();
  }
  refresh() {
    if (this.disposed) return;
    const targets = [...this.entries.values()].map(
      ({
        resourceId,
        expectedArtifactHash,
        binding,
        constraints,
        morph,
        animationLod,
        boneLod,
        controller,
      }) => ({
        resourceId,
        expectedArtifactHash,
        binding,
        constraints,
        morph,
        animationLod,
        boneLod,
        controller,
      }),
    );
    this.setTargets([]);
    this.setTargets(targets);
  }
  retry() {
    if (this.disposed || this.entries.size > 64) return;
    for (const [key, entry] of this.entries)
      if (entry.status === 'error') {
        this.entries.set(key, {
          ...entry,
          status: 'queued',
          message: undefined,
          cancelled: false,
          requestId: `animation_${this.prefix}_${this.sequence++}`,
        });
      }
    this.notify();
    this.pump();
  }
  dispose() {
    this.disposed = true;
    for (const entry of this.entries.values()) {
      entry.cancelled = true;
      this.api.cancel(entry.requestId);
    }
    this.entries.clear();
  }
  private notify() {
    if (!this.disposed)
      this.changed([...this.entries.values()].map((entry) => ({ ...entry })));
  }
  private pump() {
    if (this.disposed || this.active.size >= this.concurrency || this.entries.size > 64) return;
    const entry = [...this.entries.values()].find(
      (entry) => entry.status === 'queued',
    );
    if (!entry) return;
    this.active.add(entry);
    entry.status = 'loading';
    this.notify();
    const current = () =>
      !this.disposed &&
      !entry.cancelled &&
      this.entries.get(entry.key) === entry;
    void (async () => {
      try {
        const source = await this.api.readSource(entry.binding.sourcePath);
        if (!current()) return;
        if (!/^[a-f0-9]{64}$/.test(source.hash))
          throw Error('动画源版本无效。');
        if (
          (entry.binding.schemaVersion === '1.8.0' || entry.binding.schemaVersion === '1.9.0') &&
          entry.binding.sourceHash !== source.hash
        )
          throw Error('ANIMATION_SOURCE_REVISION_CONFLICT: 动画源版本已变化。');
        const data = await this.api.load({
          requestId: entry.requestId,
          resourceId: entry.resourceId,
          expectedArtifactHash: entry.expectedArtifactHash,
          expectedSourceHash: source.hash,
          binding: entry.binding,
          ...(entry.controller ? {controller:entry.controller} : {}),
          ...(entry.constraints ? { constraints: entry.constraints } : {}),
          ...(entry.morph ? { morph: entry.morph } : {}),
          ...(entry.boneLod ? { boneLod: entry.boneLod } : {}),
          ...(entry.animationLod ? { animationLod: entry.animationLod } : {}),
        });
        if (!current()) return;
        const controllerPresentation=entry.controller
          ?new NativeControllerPresentationResource(data,entry.controller):undefined;
        if(!entry.controller && data.controller)
          throw Error('NATIVE_CONTROLLER_RESOURCE_RESPONSE_UNDECLARED');
        if (entry.boneLod) {
          const expected = parseAnimationBoneLodBinding(entry.boneLod),
            received = parseAnimationBoneLodBinding(data.boneLod?.binding);
          const reduced = data.boneLod!;
          if (
            JSON.stringify(expected) !== JSON.stringify(received) ||
            !data.guards.some(
              (g) =>
                g.path === expected.resourcePath &&
                g.sha256 === expected.resourceHash &&
                g.bytes > 0 &&
                g.bytes <= 1024 * 1024,
            ) ||
            !/^[a-f0-9]{64}$/.test(reduced.derivedHash) ||
            reduced.source.animationId !== data.source.animationId ||
            !reduced.source.skins.some((s) => s.id === data.skinId) ||
            reduced.parts.length !== data.parts.length ||
            reduced.parts.some(
              (p, i) =>
                p.partId !== data.parts[i].partId ||
                p.vertexCount !== data.parts[i].vertexCount,
            )
          )
            throw Error('骨骼 LOD 资源响应不一致。');
        } else if (data.boneLod) throw Error('骨骼 LOD 响应未在请求中声明。');
        if (entry.animationLod) {
          const expected = parseAnimationLodBinding(entry.animationLod);
          const received = parseAnimationLodBinding(data.animationLod?.binding);
          if (
            expected.sourceHash !== source.hash ||
            received.sourceHash !== expected.sourceHash ||
            received.lodHash !== expected.lodHash ||
            received.lodPath !== expected.lodPath ||
            !data.guards.some(
              (g) =>
                g.path === expected.lodPath &&
                g.sha256 === expected.lodHash &&
                g.bytes > 0 &&
                g.bytes <= 16 * 1024,
            )
          )
            throw Error('动画 LOD 资源响应版本不一致。');
          selectAnimationLod(data.animationLod!.policy, 0);
        } else if (data.animationLod)
          throw Error('动画 LOD 响应未在请求中声明。');
        if (
          data.requestId !== entry.requestId ||
          data.resourceId !== entry.resourceId ||
          data.artifactHash !== entry.expectedArtifactHash ||
          data.sourceHash !== source.hash ||
          (entry.binding.schemaVersion === '1.5.0' ||
          entry.binding.schemaVersion === '1.6.0' ||
          entry.binding.schemaVersion === '1.7.0'
            ? data.meshBindingId !== entry.binding.meshBindingId
            : data.skinId !== entry.binding.skinId) ||
          (entry.constraints &&
            (!data.constraints ||
              data.constraints.path !== entry.constraints.constraintPath ||
              data.constraints.hash !== entry.constraints.constraintHash ||
              data.sourceHash !== entry.constraints.sourceHash)) ||
          (entry.binding.schemaVersion === '1.2.0' ||
          entry.binding.schemaVersion === '1.6.0'
            ? !data.layerStack ||
              data.layerStack.path !== entry.binding.layerStack.path ||
              data.layerStack.hash !== entry.binding.layerStack.stackHash ||
              data.sourceHash !== entry.binding.layerStack.sourceHash ||
              Object.values(entry.binding.layerStack.state.playbacks).some(
                (state) => state.animationId !== data.source.animationId,
              )
            : entry.binding.schemaVersion === '1.4.0'
              ? !data.retarget ||
                data.retarget.source.animationId !==
                  entry.binding.state.animationId ||
                data.retarget.sourcePath !==
                  entry.binding.retarget.sourcePath ||
                data.retarget.sourceHash !==
                  entry.binding.retarget.sourceHash ||
                data.retarget.targetHash !==
                  entry.binding.retarget.targetHash ||
                data.retarget.profilePath !==
                  entry.binding.retarget.profilePath ||
                data.retarget.profileHash !== entry.binding.retarget.profileHash
              : entry.binding.schemaVersion === '1.7.0'
                ? !data.machine ||
                  data.machine.hash !== entry.binding.machine.machineHash ||
                  data.machine.path !== entry.binding.machine.path ||
                  data.sourceHash !== entry.binding.machine.sourceHash ||
                  data.source.animationId !==
                    entry.binding.machine.state.playback.animationId
                : data.source.animationId !== entry.binding.state.animationId)
        )
          throw Error('动画资源响应版本不一致。');
        const boneLodBytes = data.boneLod
          ? JSON.stringify([data.boneLod.source, data.boneLod.binding]).length *
              2 +
            data.boneLod.parts.reduce(
              (sum, p) =>
                sum +
                p.vertexBytes.byteLength +
                p.boneIds.reduce((n, id) => n + id.length * 2 + 32, 0),
              0,
            )
          : 0;
        const bytes =
          boneLodBytes +
          JSON.stringify(data.source).length * 2 +
          JSON.stringify([
            data.machine,
            data.layerStack,
            data.constraints,
            data.retarget,
            data.morph,
            data.animationLod,
            data.controller,
          ]).length *
            2 +
          data.parts.reduce(
            (sum, part) =>
              sum +
              part.vertexBytes.byteLength +
              part.boneIds.reduce((n, id) => n + id.length * 2 + 32, 0),
            0,
          );
        const used = [...this.entries.values()].reduce(
          (sum, item) => sum + (item.bytes ?? 0),
          0,
        );
        if (!Number.isSafeInteger(bytes) || bytes + used > 128 * 1024 * 1024)
          throw Error('动画资源超过 128 MiB 加载预算。');
        entry.bytes = bytes;
        if (entry.binding.schemaVersion === '1.9.0') {
          admitSelectedPaletteSource(data.source);
          for (const part of data.parts) { Object.freeze(part.boneIds); Object.freeze(part); }
          Object.freeze(data.parts); Object.freeze(data);
        }
        entry.data = data;
        entry.controllerPresentation = controllerPresentation;
        entry.status = 'ready';
      } catch (error) {
        if (current()) {
          entry.data = undefined;
          entry.controllerPresentation = undefined;
          entry.status = 'error';
          entry.message =
            error instanceof Error ? error.message : String(error);
        }
      } finally {
        this.active.delete(entry);
        this.notify();
        this.pump();
      }
    })();
    this.pump();
  }
}
