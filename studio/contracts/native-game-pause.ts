/** Immutable source selection; pause/time/event authority belongs to Runtime. */
export type NativeGamePause = {
  version: 'native-game-pause/1' | 'native-game-pause/2'; owner: string;
  systems: Record<string, 'control' | 'gameplay'>;
  actions: Record<string, 'control' | 'gameplay'>;
  events: Record<string, 'control' | 'gameplay'>;
  outputs?: { animations: Record<string, 'control' | 'gameplay'>; audio: Record<string, 'control' | 'gameplay'> };
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const semantic = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && /^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/.test(v);
const domains = (v: unknown): v is NativeGamePause['systems'] => record(v) && Object.keys(v).length <= 256
  && Object.entries(v).every(([k,d]) => semantic(k) && (d === 'control' || d === 'gameplay'));
export function validNativeGamePause(v: unknown): v is NativeGamePause {
  return record(v) && ((v.version === 'native-game-pause/1' && Object.keys(v).sort().join(',') === 'actions,events,owner,systems,version')
      || (v.version === 'native-game-pause/2' && Object.keys(v).sort().join(',') === 'actions,events,outputs,owner,systems,version'
        && record(v.outputs) && Object.keys(v.outputs).sort().join(',') === 'animations,audio'
        && domains(v.outputs.animations) && domains(v.outputs.audio))) && semantic(v.owner) && domains(v.systems) && domains(v.actions) && domains(v.events)
    && v.systems[v.owner] === 'control' && Object.values(v.systems).includes('gameplay')
    && Object.keys(v.events).every(k => !/^(core|engine):/.test(k))
    && JSON.stringify(v).length <= 65_536;
}
