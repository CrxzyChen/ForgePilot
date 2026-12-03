import { ProjectError } from '../contracts/project.ts';
import type { NativeSceneComposition, NativeObjectBehaviors } from '../contracts/native-scene-composition.ts';

/** Explicit optional capabilities; old manifests never gain new semantics. */
export function compileSceneComposition(value: unknown, manifest: unknown, prefabs: unknown, regions: unknown): NativeSceneComposition | undefined {
  const selected = inspectSceneComposition(value, manifest, regions);
  if (selected && selected.definitions.some(d => !Object.hasOwn(record(prefabs), d))) fail();
  return selected;
}
export function inspectSceneComposition(value: unknown, manifest: unknown, regions: unknown): NativeSceneComposition | undefined {
  if (value === undefined) return undefined;
  const source = record(value); exact(source, ['version', 'definitions']);
  const definitions = source.definitions;
  if (!objectModel(manifest) || source.version !== 'native-scene-composition/1' || regions !== undefined || !Array.isArray(definitions)
    || !definitions.length || definitions.length > 256 || new Set(definitions).size !== definitions.length || definitions.some(d => !id(d))) fail();
  return { version: 'native-scene-composition/1', definitions: definitions as string[] };
}
export function compileObjectBehaviors(value: unknown, manifest: unknown, systems: readonly { id: string; writable?: readonly { object: string; component: string }[]; object_namespace?: string | null }[], prefabs?: unknown): NativeObjectBehaviors | undefined {
  const selected = inspectObjectBehaviors(value, manifest, systems);
  if (selected?.version === 'native-object-behavior/3') {
    const catalog = record(prefabs);
    for (const t of selected.templates) {
      const definition = record(catalog[t.prefab]);
      const object = Array.isArray(definition.objects) ? definition.objects.map(record).find(o => o.id === t.object) : undefined;
      if (!object || !object.state || t.writable.some(c => !Object.hasOwn(record(object.components), c))) fail();
    }
  }
  return selected;
}
/** Selection discovery validates declarations; compilation additionally binds real prefab members. */
export function inspectObjectBehaviors(value: unknown, manifest: unknown, systems: readonly { id: string; writable?: readonly { object: string; component: string }[]; object_namespace?: string | null }[]): NativeObjectBehaviors | undefined {
  if (value === undefined) return undefined;
  const source = record(value);
  if (source.version === 'native-object-behavior/3') {
    exact(source, ['version','templates']);
    if (!objectModel(manifest) || !Array.isArray(source.templates) || !source.templates.length || source.templates.length>256) fail();
    const templates=source.templates.map(v=>{
      const t=record(v);exact(t,['id','system','prefab','object','state','writable']);
      if (![t.id,t.system,t.prefab,t.object,t.state].every(id) || !Array.isArray(t.writable) || !t.writable.length || t.writable.length>256
        || !t.writable.every(id) || new Set(t.writable).size!==t.writable.length || !t.writable.includes(t.state as string)) fail();
      const system=systems.find(s=>s.id===t.system);
      if (!system || (system.writable?.length??0)!==0 || system.object_namespace!=null) fail();
      return {id:t.id as string,system:t.system as string,prefab:t.prefab as string,object:t.object as string,state:t.state as string,writable:t.writable as string[]};
    });
    if (new Set(templates.map(t=>t.id)).size!==templates.length || new Set(templates.map(t=>JSON.stringify([t.prefab,t.object]))).size!==templates.length) fail();
    return {version:'native-object-behavior/3',templates};
  }
  exact(source, ['version', 'bindings']);
  if (!objectModel(manifest) || !['native-object-behavior/1','native-object-behavior/2'].includes(String(source.version)) || !Array.isArray(source.bindings)
    || !source.bindings.length || source.bindings.length > 256) fail();
  const bindings = (source.bindings as unknown[]).map(v => {
    const b = record(v); exact(b, source.version==='native-object-behavior/2' ? ['system','object','state'] : ['system', 'object']);
    if (typeof b.system !== 'string' || !systems.some(s => s.id === b.system) || !id(b.object)) fail();
    if(source.version==='native-object-behavior/2'){if(!id(b.state)||!systems.find(s=>s.id===b.system)?.writable?.some(k=>k.object===b.object&&k.component===b.state))fail();return {system:b.system,object:b.object,state:b.state};}
    return { system: b.system as string, object: b.object as string };
  });
  if (new Set(bindings.map(b => source.version==='native-object-behavior/2'?b.object:b.system)).size !== bindings.length) fail();
  return { version: source.version, bindings } as NativeObjectBehaviors;
}
function objectModel(v: unknown) { return ['game-project/5','game-project/6','game-project/7','game-project/8','game-project/9','game-project/10'].includes(String(v)); }
function id(v: unknown): v is string { return typeof v === 'string' && v.length <= 256 && /^[A-Za-z0-9_./-]+:[A-Za-z0-9_:./-]+$/.test(v); }
function fail(): never { throw new ProjectError('NATIVE_SCENE_BEHAVIOR_INVALID','Explicit object model, known capability version, bounded catalog and declared schedule bindings required. Scene instances require whole-World persistence.'); }
function record(v: unknown): Record<string, unknown> { return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string,unknown> : fail(); }
function exact(v: Record<string,unknown>, keys: string[]) { if (Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v,k))) fail(); }
