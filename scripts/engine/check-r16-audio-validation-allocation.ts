import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { NativeAudioPayloadV2 } from '../../studio/contracts/native-audio-v2.ts';
import { audioRecordV2, audioArrayV2, copyAudioPayloadV2, freezeAudioV2 } from '../../studio/resource-validation/native-audio-delivery-v2.ts';
import { NativeAudioEncoderV2, NativeAudioDecoderV2 } from '../../studio/presentation/native-audio-bridge-v2.ts';
import { runEngineGate } from './evidence.ts';

const base=resolve('artifacts/engine-functional/r16-audio-validation-allocation');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')), files:string[]=[];
const key=(id:string)=>({object:'object:'+id,component:'instance:'+id});
const payload=():NativeAudioPayloadV2=>({
  version:'native-audio-payload/2',
  source:{version:'native-audio-controls/2', clips:Array.from({length:4},(_,i)=>({id:'clip:'+i,sha256:String(i+1).repeat(64),sample_rate:48000,channels:1,frames:48000,decodedBytes:192000})),
    buses:[{id:'bus:master',key:key('master')}],listener:key('listener'),
    voices:Array.from({length:32},(_,i)=>({id:'voice:'+i,key:key('voice-'+i),emitter:key('emitter')}))},
  resources:Array.from({length:4},(_,i)=>({id:('clip:'+i) as `clip:${string}`,kind:'audio',sourceHash:String(i+1).repeat(64),projectPath:'audio/'+i+'.wav'})),
  voices:Array.from({length:32},(_,i)=>({id:'voice:'+i,active:true,state:{schemaVersion:'native-audio-voice/1',voiceId:'voice:'+i,clipId:'clip:'+(i%4),busId:'bus:master',anchorTick:0,positionUnits:0,playSequence:0,playing:true,loop:true,volume:1}})),
  buses:[{id:'bus:master',active:true,state:{schemaVersion:'native-audio-bus/1',busId:'bus:master',volume:1,muted:false}}],
  listener:{key:key('listener'),active:true,state:{schemaVersion:'native-audio-listener/1',position:{x:0,y:0,z:0}}},
  emitters:[{key:key('emitter'),active:true,state:{schemaVersion:'native-audio-emitter/1',position:{x:1,y:2,z:3},referenceDistance:1,maximumDistance:20}}],
});
const reject=(fn:()=>unknown)=>assert.throws(fn,{code:'NATIVE_AUDIO_DELIVERY_INVALID'});
const identity=({session,revision,tick}:{session:string;revision:string;tick:number})=>({session,revision,tick});
function sequence(measure=false) {
  const encoder=new NativeAudioEncoderV2(), decoder=new NativeAudioDecoderV2();
  const first=freezeAudioV2(payload());let value=first;
  const changed=Array.from({length:60},(_,i)=>{
    const voices=[...value.voices], index=i%32, voice=voices[index]!;
    voices[index]={...voice,state:{...voice.state!,volume:(i+1)/100}};
    value=freezeAudioV2({...value,voices});return value;
  });
  const descriptors=Object.getOwnPropertyDescriptors;
  const work={bulkDescriptorMaps:0,bulkPropertyDescriptors:0,unchangedTicks:0,deltas:0,resets:0};
  if(measure)Object.getOwnPropertyDescriptors=function(v){const d=descriptors(v);work.bulkDescriptorMaps++;work.bulkPropertyDescriptors+=Reflect.ownKeys(d).length;return d;};
  try {
    const initial={session:'session:0',revision:'revision:0',tick:0,payload:first};
    const reset=encoder.encode(initial);assert(reset?.reset);const start=decoder.apply(reset,identity(initial));work.resets++;
    for(let tick=1;tick<=600;tick++) {
      const snapshot={...initial,tick};const wire=encoder.encode(snapshot);assert.equal(wire,undefined);
      const result=decoder.apply(wire,identity(snapshot));assert.equal(result.payload,start.payload);assert.equal(result.tick,tick);work.unchangedTicks++;
    }
    for(const [i,p] of changed.entries()) {
      const snapshot={...initial,tick:601+i,payload:p};const wire=encoder.encode(snapshot);assert(wire&&!wire.reset);assert.equal(wire.voices.length,1);
      const previous=decoder.snapshot!, result=decoder.apply(structuredClone(wire),identity(snapshot));
      assert.deepEqual(result.payload,p);assert.equal(result.payload.source,previous.payload.source);
      for(let j=0;j<32;j++)if(j!==i%32)assert.equal(result.payload.voices[j],previous.payload.voices[j]);
      work.deltas++;
    }
    for(let i=1;i<=6;i++) {
      const snapshot={session:'session:'+i,revision:'revision:'+i,tick:0,payload:first};const wire=encoder.encode(snapshot);assert(wire?.reset);
      assert.deepEqual(decoder.apply(structuredClone(wire),identity(snapshot)).payload,first);work.resets++;
    }
  } finally {Object.getOwnPropertyDescriptors=descriptors;}
  return work;
}

await runEngineGate('R16','r16-game-ui-audio/1','audio-validation-allocation',process.argv.includes('--baseline')?'BASELINE':'AUDIO_VALIDATION_ALLOCATION_CLASS_NOT_RSS_QUALIFICATION',[
 {id:'exact-own-data-fields-dense-arrays-capacity-and-zero-getter-execution',run(){
   let getters=0,negatives=0;const deny=(fn:()=>unknown)=>{reject(fn);negatives++;};
   const getter={get x(){getters++;throw Error('getter executed');}};
   for(const v of [null,1,[],Object.create({x:1}),{}, {x:1,y:2},getter,Object.defineProperty({},'x',{value:1}),{x:1,[Symbol('extra')]:1}])deny(()=>audioRecordV2(v,['x']));
   const valid=Object.assign(Object.create(null),{x:1});assert.equal(audioRecordV2(valid,['x']),valid);
   const accessor=[1];Object.defineProperty(accessor,'0',{get(){getters++;throw Error('getter executed');},enumerable:true});
   const hidden=[1];Object.defineProperty(hidden,'0',{value:1,enumerable:false});const custom=[1];Object.setPrototypeOf(custom,null);
   const sparse=[1];Reflect.deleteProperty(sparse,'0');
   for(const v of [sparse,accessor,hidden,custom,Object.assign([1],{extra:1}),Object.assign([1],{[Symbol('extra')]:1}),[1,2,3]])deny(()=>audioArrayV2(v,2));
   const dense=[1,2];assert.equal(audioArrayV2(dense,2),dense);assert.equal(getters,0);return{negatives,getters};
 }},
 {id:'32-voice-payload-copy-detachment-membership-hash-capacity-and-error-atomicity',run(){
   const input=payload(),copy=copyAudioPayloadV2(input,0);assert.deepEqual(copy,input);
   input.voices[0]!.state!.volume=0;input.listener!.state!.position.x=99;assert.equal(copy.voices[0]!.state!.volume,1);assert.equal(copy.listener!.state!.position.x,0);
   assert(Object.isFrozen(copy.voices[0]!.state)&&Object.isFrozen(copy.source!.clips)&&Object.isFrozen(copy.listener!.state!.position));
   const edits:((p:NativeAudioPayloadV2)=>void)[]=[p=>{p.voices.push(p.voices[0]!);},p=>{p.voices.pop();},p=>{p.voices[0]!.state!.volume=NaN;},p=>{p.voices[0]!.state!.anchorTick=1;},p=>{p.voices[0]!.state!.busId='bus:absent';},p=>{p.resources[0]={...p.resources[0]!,sourceHash:'a'.repeat(64)};},p=>{p.resources[0]={...p.resources[0]!,projectPath:'../bad.wav'};},p=>{p.emitters[0]!.state!.maximumDistance=0;},p=>{p.source!.voices=Array(129).fill(p.source!.voices[0]);},p=>{p.source!.buses=Array(33).fill(p.source!.buses[0]);}];
   const decoder=new NativeAudioDecoderV2(),identity={session:'session:test',revision:'revision:test',tick:0};
   const reset={version:'native-worker-audio/2',session:identity.session,execution:identity.revision,serial:0,reset:true,payload:payload()};
   const admitted=decoder.apply(reset,identity);
   for(const edit of edits){const p=payload();edit(p);reject(()=>copyAudioPayloadV2(p,0));reject(()=>decoder.apply({...reset,serial:1,payload:p},identity));assert.equal(decoder.snapshot,admitted);assert.equal(decoder.serial,0);}
   return{voices:32,clips:4,payloadNegatives:edits.length,failedResetPreservesSnapshot:true};
 }},
 {id:'actual-encoder-decoder-600-unchanged-60-single-voice-deltas-six-reopens',run(){return sequence();}},
 {id:'same-receiver-workload-creates-zero-bulk-descriptor-maps',run(){
   const work=sequence(true),path=join(out,'validation-work.json');writeFileSync(path,JSON.stringify(work,null,2));files.push(path);
   assert.equal(work.bulkDescriptorMaps,0);return{path,work};
 }},
],['scripts/engine/check-r16-audio-validation-allocation.ts','docs/testing/R16-AUDIO-VALIDATION-ALLOCATION.json','studio/resource-validation/native-audio-delivery-v2.ts','studio/presentation/native-audio-bridge-v2.ts','studio/resource-validation/native-immutable-data.ts','studio/contracts/native-audio-v2.ts','studio/contracts/project.ts','scripts/engine/evidence.ts','package-lock.json'],()=>files);
