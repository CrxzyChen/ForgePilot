import {validStructuredGameFlow,validStructuredGameFlowTransfer,type StructuredGameFlow,type StructuredGameFlowTransfer} from './structured-game-progress.ts';
/** Explicit scalar progress; mutable values belong only to Runtime. */
type ScalarGameFlow = {
  version: 'native-game-flow/1'; schema: string; system: string;
  fields: Record<string, { kind: 'boolean' | 'number' | 'string'; default: boolean | number | string; carry_on_restart: boolean }>;
};
type ScalarGameFlowTransfer = {
  version: 'native-game-flow/1'; schema: string; signature: string;
  mode: 'new_game' | 'restart' | 'continue'; values: Record<string, boolean | number | string>;
};
export type NativeGameFlow = ScalarGameFlow | StructuredGameFlow;
export type NativeGameFlowTransfer = ScalarGameFlowTransfer | StructuredGameFlowTransfer;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v: object, names: string) => Object.keys(v).sort().join(',') === names;
const semantic = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && /^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/.test(v);
const scalar = (v: unknown) => typeof v === 'boolean' || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const bounded = (v: unknown) => {
  let bytes = 0;
  for (const char of JSON.stringify(v)) {
    const code = char.codePointAt(0)!;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    if (bytes > 65_536) return false;
  }
  return true;
};
const fields = (v: unknown): v is Record<string, unknown> => record(v) && Object.keys(v).length <= 256 && Object.keys(v).every(k => /^[a-zA-Z0-9_]{1,128}$/.test(k));
export function validNativeGameFlow(v: unknown): v is NativeGameFlow {
  if(record(v)&&v.version==='native-game-flow/2')return validStructuredGameFlow(v);
  return record(v) && keys(v,'fields,schema,system,version') && v.version === 'native-game-flow/1' && semantic(v.schema) && semantic(v.system)
    && fields(v.fields) && Object.keys(v.fields).length > 0 && Object.values(v.fields).every(f => record(f) && keys(f,'carry_on_restart,default,kind')
      && typeof f.carry_on_restart === 'boolean' && ['boolean','number','string'].includes(String(f.kind)) && typeof f.default === f.kind && scalar(f.default)) && bounded(v);
}
export function validNativeGameFlowTransfer(v: unknown): v is NativeGameFlowTransfer {
  if(record(v)&&v.version==='native-game-flow-transfer/2')return validStructuredGameFlowTransfer(v);
  return record(v) && keys(v,'mode,schema,signature,values,version') && v.version === 'native-game-flow/1' && semantic(v.schema)
    && typeof v.signature === 'string' && /^[a-f0-9]{64}$/.test(v.signature) && ['new_game','restart','continue'].includes(String(v.mode))
    && fields(v.values) && Object.values(v.values).every(scalar) && (v.mode !== 'new_game' || Object.keys(v.values).length === 0) && bounded(v);
}
