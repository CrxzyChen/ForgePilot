import {compileNativeAudioV2,installAudioSchemaV2} from './native-audio-v2.ts';
import {validNativeAudioBindingsV3,validNativeAudioRoutingBus,validNativeAudioStereoListener,validateAudioRouting} from '../resource-validation/native-audio-v3.ts';
import type {NativeAudioRoutingBus,NativeAudioSourceV3} from '../contracts/native-audio-v3.ts';
import {ProjectError} from '../contracts/project.ts';
import busSchema from '../../schemas/native-audio-routing-bus-component.json' with {type:'json'};
import listenerSchema from '../../schemas/native-audio-stereo-listener-component.json' with {type:'json'};

/** Reuse resource hash/decode and voice closure; only new selected component
 * semantics are projected to the existing cold compiler. No runtime fallback. */
export function compileNativeAudioV3(...args:Parameters<typeof compileNativeAudioV2>):NativeAudioSourceV3 {
  const [value,components,resources,read,cost]=args;
  function fail(message:string):never{throw new ProjectError('NATIVE_AUDIO_GRAPH_INVALID',message);}
  if(!validNativeAudioBindingsV3(value))fail('Expected exact native-audio-bindings/3.');
  const byKey=new Map(components.map(([key,c])=>[JSON.stringify([key.object,key.component]),c]));
  const bound=(key:{object:string;component:string},type:string)=>{const c=byKey.get(JSON.stringify([key.object,key.component]));if(!c||c.enabled===false||c.component_type!==type)fail('Missing/disabled/wrong audio binding.');return c!.value;};
  const buses:NativeAudioRoutingBus[]=[];
  for(const b of value.buses){const state=bound(b.key,'audio:bus');if(!validNativeAudioRoutingBus(state)||state.busId!==b.id)fail('Invalid selected bus.');buses.push(state);}
  validateAudioRouting(buses);
  if(!validNativeAudioStereoListener(bound(value.listener,'audio:listener')))fail('Expected a unit right axis and equal-power-stereo model.');
  const legacy=components.map(([key,c])=>{
    const v=c.value as Record<string,unknown>;
    if(c.component_type==='audio:bus')return [key,{...c,value:{schemaVersion:'native-audio-bus/1',busId:v.busId,volume:v.volume,muted:v.muted}}] as typeof components[number];
    if(c.component_type==='audio:listener')return [key,{...c,value:{schemaVersion:'native-audio-listener/1',position:v.position}}] as typeof components[number];
    return [key,c] as typeof components[number];
  });
  const result=compileNativeAudioV2({...value,version:'native-audio-bindings/2'},legacy,resources,read,cost);
  return {...result,version:'native-audio-controls/3'};
}
export function installAudioSchemaV3(registry:Record<string,unknown>){const installed=installAudioSchemaV2(registry);return {...installed,components:installed.components.map(c=>c.type==='audio:bus'?structuredClone(busSchema):c.type==='audio:listener'?structuredClone(listenerSchema):c)};}
