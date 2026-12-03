import { ProjectError } from '../contracts/project.ts';
import { validNativeGamePause, type NativeGamePause } from '../contracts/native-game-pause.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
function fail(code: string, detail: string): never { throw new ProjectError(code,detail); }
export function inspectGamePause(value: unknown, systems: readonly {id: string; writable?: readonly {object: string; component: string}[]; object_namespace?: string | null}[], actions: unknown): NativeGamePause | undefined {
  if (value === undefined) return undefined;
  if (!validNativeGamePause(value)) fail('SDK_GAME_PAUSE_SOURCE','Expected bounded native-game-pause/1 or /2 with explicit control/gameplay domains.');
  if (Object.keys(value.systems).sort().join('\n') !== systems.map(s => s.id).sort().join('\n')
    || !actions || typeof actions !== 'object' || Array.isArray(actions)
    || Object.keys(value.actions).sort().join('\n') !== Object.keys(actions).sort().join('\n')
    || Object.values(actions).some(v => v !== 'number' && v !== 'boolean')) fail('SDK_GAME_PAUSE_SOURCE','Every system and scalar input requires a domain.');
  const key = (k: {object: string;component: string}) => JSON.stringify([k.object,k.component]);
  const gameplay = new Set(systems.filter(s => value.systems[s.id] === 'gameplay').flatMap(s => (s.writable ?? []).map(key)));
  if (systems.some(s => value.systems[s.id] === 'control' && (s.object_namespace != null || (s.writable ?? []).some(k => gameplay.has(key(k))))))
    fail('SDK_GAME_PAUSE_PERMISSION','Control cannot own a structural namespace or gameplay writes.');
  return structuredClone(value);
}
export function compileGamePause(value: unknown, program: Pick<NativeOpenCommand,'systems'|'components'|'animation'|'audio'|'behaviors'|'game_flow'> & {input_actions: unknown}, manifest: Record<string,unknown>): NativeGamePause | undefined {
  const selected = inspectGamePause(value, program.systems, program.input_actions);
  if (!selected) return undefined;
  if (['activity','physics_residency','persistence_regions','network'].some(k => manifest[k] !== undefined)
    || (program.animation && ['controllers','roots','actions','events','deformations'].some(k => Object.hasOwn(program.animation!,k))
      && (selected.version === 'native-game-pause/1' || program.animation.bindings.every(b=>selected.outputs!.animations[b.id]==='control')))
    || (program.behaviors && (program.behaviors.version==='native-object-behavior/3'?program.behaviors.templates:program.behaviors.bindings).some(b => selected.systems[b.system] !== 'gameplay'))
    || (program.game_flow && selected.systems[program.game_flow.system] !== 'gameplay'))
    fail('SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED',selected.version==='native-game-pause/1'?'Pause requires whole-World gameplay domains and basic animation clocks.':'Pause/2 requires whole-World gameplay ownership and gameplay actors for advanced animation.');
  const owned = new Map<string, 'control'|'gameplay'>();
  if (selected.version === 'native-game-pause/2') {
    const controlObjects = new Set(program.systems.filter(s=>selected.systems[s.id]==='control').flatMap(s=>s.writable.map(k=>k.object)));
    for (const [name, bindings] of [['animations',program.animation?.bindings ?? []],['audio',program.audio?.voices ?? []]] as const) {
      const domains = selected.outputs![name];
      if (Object.keys(domains).sort().join('\n') !== bindings.map(b=>b.id).sort().join('\n'))
        fail('SDK_GAME_PAUSE_SOURCE','Output domain set differs from admitted instances.');
      for (const b of bindings) {owned.set(JSON.stringify([b.key.object,b.key.component]),domains[b.id]);if(domains[b.id]==='control')controlObjects.add(b.key.object);}
    }
    for (const system of program.systems) if (selected.systems[system.id]==='gameplay' && system.object_namespace != null
      && [...controlObjects].some(id=>id.startsWith(system.object_namespace+':')))
      fail('SDK_GAME_PAUSE_PERMISSION','Gameplay structural namespaces cannot own control objects.');
    for (const system of program.systems) for (const k of system.writable) {
      const domain=owned.get(JSON.stringify([k.object,k.component]));
      if(domain && domain !== selected.systems[system.id]) fail('SDK_GAME_PAUSE_PERMISSION','Output writes cannot cross domains.');
    }
  }
  const types = new Map(program.components.map(([k,c]) => [JSON.stringify([k.object,k.component]),c.component_type]));
  for (const system of program.systems.filter(s => selected.systems[s.id] === 'control')) for (const k of system.writable) {
    const kind = types.get(JSON.stringify([k.object,k.component]));
    if (owned.get(JSON.stringify([k.object,k.component])) === 'control' && (kind === 'animation:clock' || kind === 'audio:voice')) continue;
    if (kind === undefined || /^(core|physics|navigation|animation|audio|render|terrain):/.test(kind))
      fail('SDK_GAME_PAUSE_PERMISSION','Control writes require independent schema/UI components.');
  }
  return selected;
}
