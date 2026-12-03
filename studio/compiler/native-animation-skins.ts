import { createHash } from 'node:crypto';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { NativeAnimationSource } from '../contracts/compiled-project.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { resourceBudgetDefaults, type ResolvedResourceBudget } from '../contracts/resource-budget.ts';

export type NativeSkinBinding = {
  object: string;
  component: string;
  instance: string;
  sourcePath: string;
  sourceHash: string;
  skinId: string;
};
export const NATIVE_SKIN_COMPONENT = {
  type: 'render:animation',
  label: 'Engine animation binding',
  fields: [
    'clockObject',
    'clockComponent',
    'sourcePath',
    'sourceHash',
    'skinId',
  ].map((name) => ({ name, type: 'string', default: '' })),
};
function fail(message: string): never {
  throw new ProjectError('NATIVE_ANIMATION_SKIN_INVALID', message);
}
function record(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Expected record.');
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).length !== fields.length ||
    fields.some((k) => !Object.hasOwn(v, k))
  )
    fail('Unknown or missing fields.');
  return v;
}
function semantic(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 256 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value)
  );
}

/** Cold compiler admission only. Returned immutable bindings contain no sampled pose.
 * Caller supplies the revision-tracked project reader and applies the result atomically. */
export function compileNativeAnimationSkins(
  value: unknown,
  clocks: NativeAnimationSource,
  components: NativeOpenCommand['components'],
  resources: readonly RuntimeAssetReference[],
  read: (path: string, limit: number) => string,
  budget?: ResolvedResourceBudget,
) {
  const document = record(value, ['version', 'bindings']);
  const catalogSourceLimit = budget?.limits.animationSourceEntries ?? 16;
  if (
    document.version !== 'native-animation-skins/1' ||
    !Array.isArray(document.bindings) ||
    document.bindings.length === 0 ||
    document.bindings.length > 4096
  )
    fail('Invalid binding version or budget.');
  const clockById = new Map(clocks.bindings.map((b) => [b.id, b]));
  const catalogById = new Map(clocks.catalog.map((c) => [c.id, c]));
  const assets = new Map<string, RuntimeAssetReference>(
    resources.map((r) => [r.id, r]),
  );
  const byObject = new Map<string, NativeOpenCommand['components']>();
  for (const entry of components) {
    const members = byObject.get(entry[0].object) ?? [];
    members.push(entry);
    byObject.set(entry[0].object, members);
  }
  const seenObjects = new Set<string>();
  const sources = new Map<string, { hash: string; source: AnimationSource }>();
  let bytes = 0;
  const added: NativeOpenCommand['components'] = [];
  for (const entry of document.bindings) {
    const b = record(entry, [
      'object',
      'component',
      'instance',
      'sourcePath',
      'sourceHash',
      'skinId',
    ]);
    if (
      ![b.object, b.component, b.instance, b.skinId].every(semantic) ||
      typeof b.sourceHash !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(b.sourceHash) ||
      typeof b.sourcePath !== 'string' ||
      b.sourcePath.length > 240 ||
      !/^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/u.test(b.sourcePath) ||
      b.sourcePath
        .split('/')
        .some((p) => !p || p === '../runtime' || p === '..')
    )
      fail('Invalid skin identity or path.');
    const binding = b as unknown as NativeSkinBinding;
    if (seenObjects.has(binding.object))
      fail('Only one skin binding per mesh object.');
    seenObjects.add(binding.object);
    const clock = clockById.get(binding.instance),
      members = byObject.get(binding.object);
    if (
      !clock ||
      !members ||
      members.some(
        ([key, c]) =>
          key.component === binding.component ||
          c.component_type === 'render:animation',
      )
    )
      fail('Missing clock/object or occupied binding component.');
    const meshes = members.filter(
      ([, c]) => c.enabled !== false && c.component_type === 'render:mesh3d',
    );
    if (meshes.length !== 1) fail('Binding requires exactly one enabled mesh.');
    const asset = assets.get(String(meshes[0]![1].value.mesh));
    if (!asset || asset.kind !== 'mesh')
      fail('Mesh is not in the admitted resource catalog.');
    let loaded = sources.get(binding.sourcePath);
    if (!loaded) {
      if (sources.size >= catalogSourceLimit) fail('Animation source count budget.');
      const sourceLimit = budget ? ANIMATION_RESOURCE_SAFETY.sourceBytes : ANIMATION_RESOURCE_SAFETY.metadataBytes;
      const text = read(binding.sourcePath, sourceLimit);
      const size = Buffer.byteLength(text);
      bytes += size;
      const safetyAggregateLimit = budget
        ? 16 * ANIMATION_RESOURCE_SAFETY.sourceBytes
        : 64 * 1024 * 1024;
      if (size > sourceLimit || bytes > safetyAggregateLimit)
        fail('Animation source byte budget.');
      // A necessary lower bound only. Native ownership counts the parsed heap too.
      if (bytes > (budget ?? resourceBudgetDefaults()).limits.animationSourceResidentBytes)
        throw new ProjectError('PROJECT_RESOURCE_BUDGET_EXCEEDED', 'Animation encoded sources already exceed the configured resident capacity.');
      loaded = {
        hash: createHash('sha256').update(text).digest('hex'),
        source: parseAnimationSource(text),
      };
      sources.set(binding.sourcePath, loaded);
    }
    if (loaded.hash !== binding.sourceHash)
      fail('Animation source hash differs.');
    const source = loaded.source,
      catalog = catalogById.get(clock.animation);
    if (
      !catalog ||
      source.animationId !== clock.animation ||
      source.ticksPerSecond !== catalog.ticks_per_second ||
      source.clips.length !== catalog.clips.length ||
      catalog.clips.some(
        (c) =>
          !source.clips.some(
            (s) => s.id === c.id && s.durationTicks === c.duration_ticks,
          ),
      )
    )
      fail('Clock catalog differs from animation source.');
    const skin = source.skins.find((s) => s.id === binding.skinId);
    if (!skin || skin.meshResourceId !== asset.id)
      fail('Skin does not bind the declared mesh resource.');
    added.push([
      { object: binding.object, component: binding.component },
      {
        component_type: 'render:animation',
        value: {
          clockObject: clock.key.object,
          clockComponent: clock.key.component,
          sourcePath: binding.sourcePath,
          sourceHash: binding.sourceHash,
          skinId: binding.skinId,
        },
      },
    ]);
  }
  return {
    components: added,
    schema: structuredClone(NATIVE_SKIN_COMPONENT),
    engine_write_policy: {
      version: 'native-engine-write-policy/2' as const,
      components: added.map(([key]) => key),
      component_types: ['render:animation'],
    },
    work: {
      sourceReads: sources.size,
      sourceParses: sources.size,
      sourceBytes: bytes,
      bindings: added.length,
    },
  };
}
