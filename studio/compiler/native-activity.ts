import { ProjectError } from '../contracts/project.ts';
import type { NativeActivitySource } from '../contracts/native-activity.ts';
import type { NativeObjectBehaviors } from '../contracts/native-scene-composition.ts';

type ActivitySystem = { id: string; object_namespace?: string | null };

function invalidActivity(): never {
  throw new ProjectError('NATIVE_ACTIVITY_INVALID',
    'Activity requires game-project/10, an existing focus, bounded cells and declared local systems.');
}

/** Full compilation also binds the focus to the actual scene object catalog. */
export function compileNativeActivity(
  value: unknown,
  version: unknown,
  objects: readonly string[],
  systems: readonly ActivitySystem[],
  behaviors?: NativeObjectBehaviors,
): NativeActivitySource | undefined {
  const selected = inspectNativeActivity(value, version, systems, behaviors);
  if (selected && !objects.includes(selected.focus)) invalidActivity();
  if (selected?.version === 'native-activity/3' && objects.some(obj => Object.hasOwn(selected.residents, obj)))
    throw new ProjectError('NATIVE_ACTIVITY_INVALID', 'A resident prefab instance cannot reuse a scene object ID.');
  return selected;
}

/** Source discovery can validate declarations before prefab or scene contents are loaded. */
export function inspectNativeActivity(
  value: unknown,
  version: unknown,
  systems: readonly ActivitySystem[],
  behaviors?: NativeObjectBehaviors,
): NativeActivitySource | undefined {
  if (value === undefined) return undefined;
  const fail = invalidActivity;
  const record = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : fail();
  const keys = (v: Record<string, unknown>, expected: string[]) => {
    if (
      Object.keys(v).length !== expected.length ||
      expected.some((k) => !Object.hasOwn(v, k))
    )
      fail();
  };
  const id = (v: unknown): v is string =>
    typeof v === 'string' &&
    /^[A-Za-z0-9_./-]+:[A-Za-z0-9_:./-]+$/.test(v) &&
    v.length <= 256;
  const source = record(value);
  const residentActivity = source.version === 'native-activity/3';
  const persistentActors = source.version === 'native-activity/2' || residentActivity;
  keys(source, residentActivity
    ? ['version', 'focus', 'cells', 'systems', 'residents']
    : ['version', 'focus', 'cells', 'systems']);
  if (
    version !== 'game-project/10' ||
    (source.version !== 'native-activity/1' && !persistentActors) ||
    !id(source.focus)
  )
    fail();
  if (persistentActors && behaviors?.version !== 'native-object-behavior/3')
    throw new ProjectError('NATIVE_ACTIVITY_INVALID', `Activity/${residentActivity ? '3' : '2'} requires explicit Behavior/3 prefab templates.`);
  if (
    !Array.isArray(source.cells) ||
    source.cells.length === 0 ||
    source.cells.length > 256
  )
    fail();
  const cells = (source.cells as unknown[]).map((v) => {
    const cell = record(v);
    keys(cell, ['id', 'min', 'max']);
    const vector = (v: unknown) =>
      Array.isArray(v) &&
      v.length === 3 &&
      v.every(
        (n) =>
          typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100000,
      );
    if (!id(cell.id) || !vector(cell.min) || !vector(cell.max)) fail();
    const min = cell.min as [number, number, number],
      max = cell.max as [number, number, number];
    if (min.some((n, i) => n >= max[i]!)) fail();
    return { id: cell.id as string, min, max };
  });
  const ids = new Set(cells.map((c) => c.id));
  if (ids.size !== cells.length) fail();
  const scopes = record(source.systems),
    entries = Object.entries(scopes);
  if (!entries.length || entries.length > 256) fail();
  for (const [s, refs] of entries)
    if (
      !systems.some((v) => v.id === s) ||
      !Array.isArray(refs) ||
      !refs.length ||
      refs.length > 32 ||
      new Set(refs).size !== refs.length ||
      refs.some((c) => !ids.has(c))
    )
      fail();
  if (persistentActors && behaviors?.version === 'native-object-behavior/3' &&
      behaviors.templates.some(template => Object.hasOwn(scopes, template.system)))
    throw new ProjectError('NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED', 'Persistent template systems must run globally.');
  const common = {
    focus: source.focus as string,
    cells,
    systems: scopes as Record<string, string[]>,
  };
  if (!residentActivity)
    return { version: source.version as 'native-activity/1' | 'native-activity/2', ...common };
  const residents = record(source.residents);
  const memberships = Object.entries(residents);
  const namespaces = new Set(systems.map(system => system.object_namespace));
  if (!memberships.length || memberships.some(([instance, cell]) =>
    !id(instance) || instance === source.focus || !namespaces.has(instance.slice(0, instance.indexOf(':'))) ||
    !id(cell) || !ids.has(cell)))
    throw new ProjectError('NATIVE_ACTIVITY_INVALID', 'Each resident needs a creatable prefab instance ID and an existing home cell.');
  return { version: 'native-activity/3', ...common, residents: residents as Record<string, string> };
}

/** Shared by Studio source review and full compilation after declaration validation. */
export function admitBehaviorEnvironment(
  behaviors: NativeObjectBehaviors | undefined, activity: NativeActivitySource | undefined, manifest: Record<string, unknown>,
) {
  if (!behaviors || behaviors.version === 'native-object-behavior/1') return;
  if ((activity && activity.version !== 'native-activity/2' && activity.version !== 'native-activity/3') ||
      [manifest.persistence_regions, manifest.physics_residency, manifest.network].some(value => value !== undefined))
    throw new ProjectError('NATIVE_BEHAVIOR_COMBINATION_UNSUPPORTED',
      activity?.version === 'native-activity/3'
        ? 'Regional residents require whole-World offline persistence.'
        : 'Stateful behavior requires a whole offline World. Global prefab templates can select Activity/2.');
}
