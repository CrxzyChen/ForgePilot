import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import type {NativeStudioAudioOutputV2,AudioOutputDeviceV2} from '../../studio/electron/renderer/native-audio-output-v2.ts';
import type {NativeAudioPayloadV2} from '../../studio/contracts/native-audio-v2.ts';
import {decodeNativeAudioWave} from '../../studio/compiler/native-audio-wave.ts';
import {freezeAudioV2} from '../../studio/resource-validation/native-audio-delivery-v2.ts';
import {hashFile,runEngineGate} from './evidence.ts';

type Constructor=typeof NativeStudioAudioOutputV2;
const baseline=process.argv.includes('--baseline');
const contract='docs/testing/R16-AUDIO-SETTLED-LOOPS.json';
const spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sha256);
const product='studio/electron/renderer/native-audio-output-v2.ts';
const fixturePath='fixtures/engine/runtime/audio2-player-reference.json';
const fixture=JSON.parse(readFileSync(fixturePath,'utf8')) as {waves:Record<string,string>;steps:Array<{expected:NativeAudioPayloadV2}>};
const payload=()=>structuredClone(fixture.steps[0]!.expected);
const base=resolve('artifacts/engine-functional/r16-audio-settled-loops');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-'));const inputs:string[]=[];
async function compile(source:string,name:string):Promise<Constructor>{
 const file=join(out,name+'.mjs');
 const bundle=await build({stdin:{contents:readFileSync(source,'utf8'),resolveDir:resolve('studio/electron/renderer'),sourcefile:name+'.ts',loader:'ts'},outfile:file,bundle:true,platform:'node',format:'esm',metafile:true,logLevel:'silent'});
 inputs.push(source,...Object.keys(bundle.metafile!.inputs).filter(p=>resolve(p)!==resolve('studio/electron/renderer',name+'.ts')));
 return (await import(pathToFileURL(file).href)).NativeStudioAudioOutputV2;
}
const Original=await compile(spec.source,'original');
const Selected=baseline?Original:await compile(product,'candidate');
const dependencies=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',packages:'external',format:'esm',write:false,metafile:true,logLevel:'silent'});
inputs.push(...Object.keys(dependencies.metafile!.inputs));
type Event=Record<string,unknown>;
async function owner(C:Constructor,pending=false){
 const log:Event[]=[];const live=new Map<string,number>();let device=0;let release!:()=>void;
 const ready=pending?new Promise<void>(r=>release=r):Promise.resolve();
 const output=new C(async resource=>{
   const bytes=Uint8Array.from(Buffer.from(fixture.waves[resource.projectPath]!,'base64'));
   const clip=fixture.steps[0]!.expected.source!.clips.find(c=>c.sha256===resource.sourceHash)!;
   return{bytes,metadata:{sampleRate:clip.sample_rate,channels:clip.channels,frames:clip.frames,decodedBytes:clip.decodedBytes}};
 },async bytes=>{
   await ready;const decoded=decodeNativeAudioWave(Buffer.from(bytes));
   const channels=Array.from({length:decoded.channels},(_,channel)=>Float32Array.from({length:decoded.frames},(_,frame)=>decoded.samples[frame*decoded.channels+channel]!));
   return{sampleRate:decoded.sampleRate,length:decoded.frames,numberOfChannels:decoded.channels,getChannelData:(channel:number)=>channels[channel]!};
 },d=>log.push({kind:'diagnostic',...d}));
 const activate=async(fail=false):Promise<AudioOutputDeviceV2>=>{
   const generation=++device;
   return {start(id,_pcm,seconds,loop,gain){
     if(fail)throw Error('injected start failure');
     assert(!live.has(id));live.set(id,generation);log.push({kind:'start',generation,id,seconds,loop,gain});
     return{stop(){assert.equal(live.get(id),generation);live.delete(id);log.push({kind:'stop',generation,id});},gain(value){assert.equal(live.get(id),generation);log.push({kind:'gain',generation,id,value});}};
   },async close(){assert(![...live.values()].includes(generation));log.push({kind:'close',generation});}};
 };
 await output.replaceDevice(activate);
 const publish=(p:NativeAudioPayloadV2,tick=1,status='running',session='session:steady',revision='revision:steady')=>output.update({session,revision,tick,payload:p},status);
 const wait=async(count:number)=>{for(let i=0;i<300&&live.size!==count;i++)await delay(5);assert.equal(live.size,count);};
 return{output,log,live,activate,publish,wait,release:()=>release()};
}
function countCollections(run:()=>void){
 // Capture native methods for receiver-preserving forwarding and exact restoration.
 // oxlint-disable-next-line typescript/unbound-method
 const SetClass=globalThis.Set,add=Set.prototype.add,get=Map.prototype.get,values=Map.prototype.values;
 const count={setConstructs:0,setAdds:0,mapGets:0,mapValues:0};
 globalThis.Set=new Proxy(SetClass,{construct(target,args,newTarget){count.setConstructs++;return Reflect.construct(target,args,newTarget);}});
 SetClass.prototype.add=function(value){count.setAdds++;return Reflect.apply(add,this,[value]);};
 Map.prototype.get=function(key){count.mapGets++;return Reflect.apply(get,this,[key]);};
 Map.prototype.values=function(){count.mapValues++;return Reflect.apply(values,this,[]);};
 try{run();return count;}finally{globalThis.Set=SetClass;SetClass.prototype.add=add;Map.prototype.get=get;Map.prototype.values=values;}
}
async function hot(C:Constructor){const o=await owner(C);try{
 const p=freezeAudioV2(payload());o.publish(p);await o.wait(32);const before=o.output.work;const events=o.log.length;
 const counts=countCollections(()=>{for(let tick=2;tick<=601;tick++)o.publish(p,tick);});
 assert.equal(o.log.length,events);assert.equal(o.live.size,32);assert.equal(o.output.work.plans,before.plans);assert.equal(o.output.work.decodes,4);
 assert.throws(()=>o.publish(p,600));assert.equal(o.live.size,32);
 return {updates:600,voices:32,counts,work:o.output.work};
 }finally{await o.output.dispose();assert.equal(o.live.size,0);}}
async function transitions(C:Constructor){const o=await owner(C);try{
 let p=freezeAudioV2(payload());o.publish(p);await o.wait(32);o.publish(p,10);o.publish(p,10,'paused');assert.equal(o.live.size,0);o.publish(p,11);assert.equal(o.live.size,32);
 const gain=payload();gain.buses.find(b=>b.id==='bus:master')!.state!.volume=0.5;p=freezeAudioV2(gain);const starts=o.output.work.starts;o.publish(p,12);assert.equal(o.output.work.starts,starts);assert.equal(o.output.work.gainWrites,32);
 const seek=structuredClone(gain);for(const v of seek.voices){v.state!.anchorTick=13;v.state!.positionUnits=720000;}p=freezeAudioV2(seek);o.publish(p,13);assert.equal(o.output.work.starts,starts+32);
 const mutable=structuredClone(seek);mutable.voices[0]!.state!.playing=false;o.publish(mutable,14);assert.equal(o.live.size,31);mutable.voices[0]!.state!.playing=true;o.publish(mutable,15);assert.equal(o.live.size,32);
 const invalid=structuredClone(mutable);invalid.voices[0]!.state!.volume=NaN;const n=o.log.length;assert.throws(()=>o.publish(invalid,16));assert.equal(o.log.length,n);assert.equal(o.live.size,32);
 p=freezeAudioV2(mutable);o.publish(p,16);o.output.unavailable();assert.equal(o.live.size,0);o.publish(p,17);assert.equal(o.live.size,0);await o.output.replaceDevice(o.activate);assert.equal(o.live.size,32);
 await o.output.replaceDevice(()=>o.activate(true));assert.equal(o.live.size,0);assert(o.log.some(e=>e.code==='NATIVE_AUDIO_DEVICE_OUTPUT_FAILED'));await o.output.replaceDevice(o.activate);assert.equal(o.live.size,32);
 o.publish(p,18,'running','session:steady','revision:changed');await o.wait(32);p=freezeAudioV2(payload());o.publish(p,1,'running','session:changed','revision:changed');await o.wait(32);
 o.publish(p,2,'stopped');assert.equal(o.live.size,0);assert.equal(o.output.work.residentBytes,0);
 await o.output.dispose();return{log:o.log,work:o.output.work};
 }catch(e){await o.output.dispose();throw e;}}
async function pendingAndMixed(C:Constructor){const o=await owner(C,true);try{
 const p=freezeAudioV2(payload());o.publish(p);for(let i=0;i<20&&o.output.work.decodes===0;i++)await delay(5);assert.equal(o.live.size,0);o.publish(p,20);o.release();await o.wait(32);assert(o.log.filter(e=>e.kind==='start').every(e=>e.seconds===20/60));
 const mixed=payload();mixed.voices[0]!.state!.loop=false;const f=freezeAudioV2(mixed);o.publish(f,21);assert.equal(o.live.size,32);o.publish(f,59);assert.equal(o.live.size,32);o.publish(f,60);assert.equal(o.live.size,31);o.publish(f,120);assert.equal(o.live.size,31);
 await o.output.dispose();return{log:o.log,work:o.output.work};
 }catch(e){await o.output.dispose();throw e;}}
await runEngineGate('R16',spec.identity,baseline?'audio-settled-loops-baseline':'audio-settled-loops',baseline?'BASELINE':'SETTLED_LOOP_PLAN_REUSE_NOT_ENDPOINT_OR_RSS',[
 {id:'600hot32loop-updates-zero-membership-reconciliation',async run(){const result=await hot(Selected);writeFileSync(join(out,'hot.json'),JSON.stringify(result,null,2));assert.deepEqual(result.counts,{setConstructs:0,setAdds:0,mapGets:0,mapValues:0});return result;}},
 {id:'invalidation-admission-device-failure-and-owner-boundaries-match-original',async run(){const a=await transitions(Original),b=await transitions(Selected);writeFileSync(join(out,'transitions.json'),JSON.stringify({original:a,candidate:b},null,2));assert.deepEqual(b,a);return{events:b.log.length,work:b.work};}},
 {id:'pending-latest-tick-and-mixed-nonloop-completion-match-original',async run(){const a=await pendingAndMixed(Original),b=await pendingAndMixed(Selected);writeFileSync(join(out,'pending-mixed.json'),JSON.stringify({original:a,candidate:b},null,2));assert.deepEqual(b,a);return{events:b.log.length,work:b.work};}}
],[contract,fixturePath,...new Set(inputs)],()=>readdirSync(out).filter(n=>/[.](json|mjs)$/.test(n)).map(n=>join(out,n)));
