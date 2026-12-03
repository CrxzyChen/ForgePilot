import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';

// Offline experiment only. No protocol/SDK/host implementation imports this codec.
function full(value:any):any{
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number'){assert(Number.isFinite(value));return Object.is(value,-0)?{z:true}:value;}
 if(Array.isArray(value))return value.map(full);
 assert(value&&Object.getPrototypeOf(value)===Object.prototype);
 return{o:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,full(v)]))};
}
function unfull(value:any):any{
 if(value===null||typeof value==='string'||typeof value==='boolean')return value;
 if(typeof value==='number'){assert(Number.isFinite(value));return value;}
 if(Array.isArray(value))return value.map(unfull);
 assert(value&&Object.keys(value).length===1);
 if(value.z===true)return -0;
 assert(value.o&&Object.getPrototypeOf(value.o)===Object.prototype);
 return Object.fromEntries(Object.entries(value.o).map(([k,v])=>[k,unfull(v)]));
}
function same(a:any,b:any):boolean{
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const ak=Object.keys(a),bk=Object.keys(b);return ak.length===bk.length&&ak.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
}
function delta(base:any,value:any):any{
 if(same(base,value))return{u:1};
 if(!base||!value||typeof base!=='object'||typeof value!=='object'||Array.isArray(base)||Array.isArray(value))return{r:full(value)};
 const d=Object.fromEntries(Object.entries(value).filter(([k,v])=>!Object.hasOwn(base,k)||!same(base[k],v)).map(([k,v])=>[k,delta(base[k],v)]));
 const remove=Object.keys(base).filter(k=>!Object.hasOwn(value,k));return remove.length?{d,remove}:{d};
}
function apply(base:any,patch:any):any{
 assert(patch&&Object.getPrototypeOf(patch)===Object.prototype);
 if(Object.hasOwn(patch,'u')){assert.deepEqual(patch,{u:1});return base;}
 if(Object.hasOwn(patch,'r')){assert.deepEqual(Object.keys(patch),['r']);return unfull(patch.r);}
 assert.deepEqual(Object.keys(patch).sort(),patch.remove?['d','remove']:['d']);
 assert(base&&typeof base==='object'&&!Array.isArray(base)&&patch.d&&Object.getPrototypeOf(patch.d)===Object.prototype);
 const entries=new Map(Object.entries(base)),remove=patch.remove??[];assert(Array.isArray(remove));assert.equal(new Set(remove).size,remove.length);
 for(const k of remove){assert(typeof k==='string'&&entries.has(k)&&!Object.hasOwn(patch.d,k));entries.delete(k);}
 for(const[k,v]of Object.entries(patch.d))entries.set(k,apply(base[k],v));
 return Object.fromEntries(entries);
}
mkdirSync('artifacts/engine-functional/r15-pose-delta-experiment',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-pose-delta-experiment/run-')),files:string[]=[];
const raw=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2)+'\n');files.push(p);return p;};
await runEngineGate('R15','r15-render-animation/1','pose-delta-experiment','OFFLINE_LOSSLESS_ACTUAL_POSE_REPETITION_EXPERIMENT_NOT_DELIVERED_TRANSPORT_OR_NATIVE_CPU_QUALIFICATION',[
 {id:'experimental-lossless-negative-zero-math-array-atomic-shape-removal-and-malformed-tag-rejection',run(){
  const values=[{tick:0,bones:{'bone:joint0':{matrix:[-0,0,1],position:[1,2,3]}}},{tick:1,bones:{'bone:joint0':{matrix:[0,-0,1],position:[1,2,3]}}},{tick:2,bones:{'bone:joint1':{matrix:[1,-0,0],position:[4,5,6]}}},{tick:3,bones:{}}];
  let base:any;for(const value of values){const packet=JSON.parse(JSON.stringify(delta(base,value))),decoded=apply(base,packet);assert.deepEqual(decoded,value);base=decoded;}
  assert.throws(()=>full({bad:NaN}));assert.throws(()=>full({bad:Infinity}));assert.throws(()=>apply(values[0],{u:1,r:3}));assert.throws(()=>apply(values[0],{d:{},remove:['missing']}));assert.throws(()=>apply(values[0],{d:{},remove:['tick','tick']}));assert.throws(()=>unfull({z:false}));
  return{negativeZero:'Object.is and deepStrictEqual preserved',arrays:'Atomic mathematical content; no runtime handles',defaultDelivery:'UNAVAILABLE_EXPERIMENT_ONLY'};
 }},
 {id:'unchanged-normal-parent720tick32actor-full-pose-every-field-reconstructed-and-paired600sample-bytes-cpu',async run(){
  const f=createControllerPerformanceProjectFixture(join(out,'project')),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});
  let previous:any,previousTick=-1;const measurements:any[]=[],source=host.sourceWork;
  try{for(let tick=0;tick<=720;tick++){
   if(tick){const r=await host.advance([[]]);assert.equal(r.failure,null);assert.equal(r.next_tick,tick);assert.equal(r.work.module_compilations,1);}
   const snapshot=host.renderSnapshot(1,tick)!;assert.equal(snapshot.payload.drawables.length,672);const value=snapshot.payload.controller!.observation;assert.equal(value.actors.length,32);assert.equal(value.tick,tick);
   // The protocol boundary remains untouched. This encoding happens only after observation.
   const fullStart=performance.now(),fullJson=JSON.stringify(full(value)),fullEncodeMs=performance.now()-fullStart;
   const ordinaryFullBytes=Buffer.byteLength(JSON.stringify(value)),deltaStart=performance.now(),patch=delta(previous,value),packet={baseTick:previousTick,tick,patch},json=JSON.stringify(packet),deltaEncodeMs=performance.now()-deltaStart;
   const decodeStart=performance.now(),read=JSON.parse(json);assert.equal(read.baseTick,previousTick);assert.equal(read.tick,tick);const decoded=apply(previous,read.patch),deltaDecodeMs=performance.now()-decodeStart;
   const fullDecodeStart=performance.now(),fullDecoded=unfull(JSON.parse(fullJson)),fullDecodeMs=performance.now()-fullDecodeStart;
   assert.deepEqual(decoded,value);assert.deepEqual(fullDecoded,value);assert.deepEqual(host.sourceWork,source);
   if(tick===0||[121,135,241,300,301,331,421,480,600,720].includes(tick))raw('packet-'+tick,{full:value,experimental:packet});
   measurements.push({tick,ordinaryFullBytes,fullTaggedBytes:Buffer.byteLength(fullJson),deltaBytes:Buffer.byteLength(json),fullEncodeMs,fullDecodeMs,deltaEncodeMs,deltaDecodeMs});previous=decoded;previousTick=tick;
  }}finally{await host.close();assert.equal(host.transportResidency.childProcesses,0);assert.equal(host.transportResidency.queuedRequests,0);}
  const hot=measurements.filter(m=>m.tick>=121);assert.equal(hot.length,600);
  const sum=(key:string)=>hot.reduce((n,r)=>n+r[key],0),summary={warmTicks:120,measuredTicks:600,actualFrames:721,ordinaryFullBytes:sum('ordinaryFullBytes'),fullTaggedBytes:sum('fullTaggedBytes'),deltaBytes:sum('deltaBytes'),deltaVsOrdinaryRatio:sum('deltaBytes')/sum('ordinaryFullBytes'),meanFullEncodeMs:sum('fullEncodeMs')/600,meanFullDecodeMs:sum('fullDecodeMs')/600,meanDeltaEncodeMs:sum('deltaEncodeMs')/600,meanDeltaDecodeMs:sum('deltaDecodeMs')/600,qualification:'NOT_RUN_NATIVE_SERIALIZATION_DEFAULT_CPU_OR_INPUT',scope:'Actual entire observed Core pose DTO reconstructed at every committed tick, including all local poses, bone/node/socket worlds, pins, deformations and identities. JS serialization is not native serde timing; no skipped field, pose, algorithm or ordinary protocol change.'};
  const report=raw('measurements',{summary,measurements});files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{report,...summary};
 }}
],['scripts/engine/check-r15-pose-delta-experiment.ts',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-POSE-DELTA-EXPERIMENT-CONTRACT.json'],()=>files);
