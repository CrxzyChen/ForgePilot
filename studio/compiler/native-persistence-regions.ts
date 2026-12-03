import { ProjectError } from '../contracts/project.ts';
import type { NativePersistenceRegions } from '../contracts/native-persistence-regions.ts';

export function compileNativePersistenceRegions(value: unknown, version: unknown,
  objects: readonly string[], physicalPersistence: boolean): NativePersistenceRegions | undefined {
  if (value === undefined) return undefined;
  const fail = (): never => { throw new ProjectError('NATIVE_PERSISTENCE_REGIONS_INVALID',
    'Partition persistence requires Project 10, complete physical persistence and bounded semantic region roots/dependencies.'); };
  const record = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : fail();
  const keys = (v: Record<string, unknown>, names: string[]) => {
    if (Object.keys(v).length !== names.length || names.some(n => !Object.hasOwn(v,n))) fail();
  };
  const id = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && /^[A-Za-z0-9_./-]+:[A-Za-z0-9_:./-]+$/.test(v);
  const source = record(value); keys(source,['version','regions']);
  if (version !== 'game-project/10' || !physicalPersistence || source.version !== 'native-persistence-regions/1'
    || !Array.isArray(source.regions) || source.regions.length < 1 || source.regions.length > 256) fail();
  const knownObjects = new Set(objects), roots = new Set<string>();
  const regions = (source.regions as unknown[]).map(v => {
    const r = record(v); keys(r,['id','roots','requires']);
    if (!id(r.id) || !Array.isArray(r.roots) || !r.roots.length || !Array.isArray(r.requires) || r.requires.length > 32) fail();
    for (const root of r.roots as unknown[]) {
      if (!id(root) || !knownObjects.has(root) || roots.has(root)) fail();
      roots.add(root as string);
    }
    if (roots.size > 4096 || (r.requires as unknown[]).some(d => !id(d)) || new Set(r.requires as unknown[]).size !== (r.requires as unknown[]).length) fail();
    return {id:r.id as string,roots:r.roots as string[],requires:r.requires as string[]};
  });
  const ids = new Set(regions.map(r=>r.id));
  if (ids.size !== regions.length || regions.some(r=>r.requires.some(d=>d===r.id || !ids.has(d)))) fail();
  return {version:'native-persistence-regions/1',regions};
}
