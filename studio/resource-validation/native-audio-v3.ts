import type { ValidateFunction } from 'ajv';
import * as compiled from './native-audio-v3-schema.ts';
import { deferredSchemaValidator } from './deferred-schema-validator.ts';
import type {NativeAudioBindingsV3, NativeAudioRoutingBus, NativeAudioStereoListener} from '../contracts/native-audio-v3.ts';
import {ProjectError} from '../contracts/project.ts';
const bindings=deferredSchemaValidator(()=>compiled.bindings as ValidateFunction<NativeAudioBindingsV3>);
const bus=deferredSchemaValidator(()=>compiled.bus as ValidateFunction<NativeAudioRoutingBus>);
const listener=deferredSchemaValidator(()=>compiled.listener as ValidateFunction<NativeAudioStereoListener>);
export const validNativeAudioBindingsV3=(v:unknown):v is NativeAudioBindingsV3=>bindings.validate(v);
export const validNativeAudioRoutingBus=(v:unknown):v is NativeAudioRoutingBus=>bus.validate(v) && (v.busId==='bus:master' ? v.send==='' && v.sendGain===1 : v.send!=='' && v.send!==v.busId);
export const validNativeAudioStereoListener=(v:unknown):v is NativeAudioStereoListener=>listener.validate(v) && Math.abs(v.right.x*v.right.x+v.right.y*v.right.y+v.right.z*v.right.z-1)<=1e-6;
export function validateAudioRouting(rows:readonly NativeAudioRoutingBus[]) {
  const byId=new Map(rows.map(r=>[r.busId,r]));
  const fail=()=>{throw new ProjectError('NATIVE_AUDIO_GRAPH_INVALID','Expected at most 32 distinct buses, finite gains, one post-fader send per non-master bus and no cycles or unknown targets.');};
  if(!rows.length || rows.length>32 || byId.size!==rows.length || !byId.has('bus:master') || rows.some(r=>!validNativeAudioRoutingBus(r)))fail();
  for(const row of rows){const seen=new Set<string>();let current=row;while(current.send!==''){if(seen.has(current.busId))fail();seen.add(current.busId);const next=byId.get(current.send);if(!next)fail();current=next!;}}
}
