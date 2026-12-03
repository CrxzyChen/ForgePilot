import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {StudioPresentationScopeCache,studioPresentationScopeValues} from '../../studio/electron/renderer/studio-presentation-scope-cache.ts';
import {controllerProjectEvidence} from './controller-project-evidence.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const before='artifacts/engine-functional/R15/presentation-scope-reuse-before/run-zHoyeJ/result.json';
const b=JSON.parse(readFileSync(before,'utf8')),path='studio/electron/renderer/webgl3d-renderer.ts';
assert.equal(b.status,'PASS');for(const k of ['failures','skips','changedInputs'])assert.deepEqual(b[k],[]);
const originalPath=join(dirname(before),b.sourceSnapshots[path]);assert.equal(hashFile(originalPath),b.hashes[path]);
const source=readFileSync(originalPath,'utf8');
const body=source.slice(source.indexOf('function presentationScope(input:WebGl3DInput){')+'function presentationScope(input:WebGl3DInput){'.length,source.indexOf('\nfunction samePresentationSources')).trim().replace(/}$/, '');
const original= new Function('input','presentationObject',body) as (input:any,id:(o:object|undefined)=>number)=>string;
const actual=controllerProjectEvidence('artifacts/engine-functional/R15/controller-project-admission/run-H94lNr/result.json');
await runEngineGate('R15','r15-render-animation/1','presentation-scope-reuse','EXACT_PRIVATE_SCOPE_REUSE_NOT_PARENT_PERFORMANCE',[{
 id:'frozen-original-scope-every-field-order-data-navigation-and-tick-identity',run(){
  const ids=new WeakMap<object,number>();let next=0;const id=(o:object|undefined)=>{if(!o)return 0;let v=ids.get(o);if(v===undefined){v=++next;ids.set(o,v);}return v;};
  const cache=new StudioPresentationScopeCache();
  const base:any={snapshot:{sessionId:actual.journey.identity.session,generation:1,sequence:1,tick:150,payload:{activeSceneId:'scene:test',controller:{catalog:actual.journey.catalog}}},width:1280,height:720,pixelRatio:1,
   editorNavigation:{yaw:0,pitch:0,distance:1,panX:0,panY:0},showBounds:false,weightBoneId:undefined,
   modelResources:Array.from({length:4},(_,i)=>({key:'model:'+i,status:'ready',data:{i}})),
   animationResources:Array.from({length:4},(_,i)=>({key:'animation:'+i,status:'ready',data:{i}}))};
  let cases=0;
  const compare=(v:any)=>{const expected=original(v,id);assert.equal(cache.get(studioPresentationScopeValues(v,id),()=>original(v,id)),expected);cases++;return expected;};
  const first=compare(base);compare(base);assert.equal(cache.report().reused,1);
  const changed=structuredClone(base);
  const mutations=[
   (v:any)=>v.snapshot.sessionId+='a',(v:any)=>v.snapshot.generation++,(v:any)=>v.snapshot.payload.activeSceneId+='a',
   ...['controllerHash','poseSourceHash','constraintHash','morphHash','baseHash'].map(k=>(v:any)=>v.snapshot.payload.controller.catalog[k]='b'.repeat(64)),
   (v:any)=>v.width++,(v:any)=>v.height++,(v:any)=>v.pixelRatio+=1e-12,(v:any)=>v.showBounds=true,(v:any)=>v.weightBoneId='bone:joint15',
   ...['yaw','pitch','distance','panX','panY'].map(k=>(v:any)=>v.editorNavigation[k]+=.25),
   (v:any)=>v.editorNavigation.extra='also serialized',(v:any)=>v.editorNavigation=undefined,
   ...['modelResources','animationResources'].flatMap(k=>[
    (v:any)=>v[k][3].key+='changed',(v:any)=>v[k][3].status='error',(v:any)=>v[k][3].data={},
    (v:any)=>v[k].reverse(),(v:any)=>v[k].push({...v[k][0]}),(v:any)=>v[k].pop(),
    (v:any)=>v[k]=undefined
   ])
  ];
  for(const mutate of mutations){compare(base);const v={...base,snapshot:structuredClone(base.snapshot),editorNavigation:{...base.editorNavigation},
   modelResources:base.modelResources.map((r:any)=>({...r})),animationResources:base.animationResources.map((r:any)=>({...r}))};
   mutate(v);assert.notEqual(compare(v),first);compare(base);}
  const frame={...base,snapshot:{...base.snapshot,tick:151,sequence:999}};
  assert.equal(compare(frame),first);assert.notEqual(first+'/'+frame.snapshot.sequence+'/'+frame.snapshot.tick,first+'/'+base.snapshot.sequence+'/'+base.snapshot.tick);
  // A scope ignores resource array container identity, while ordered data identity matters.
  compare({...base,modelResources:base.modelResources.map((r:any)=>({...r}))});
  const values=studioPresentationScopeValues(base,id) as unknown[];cache.get(values,()=>first);values[0]='changed';
  assert.equal(cache.get(studioPresentationScopeValues(base,id),()=>first),first);
  compare(changed);cache.clear();assert.equal(cache.report().entries,0);
  let accesses=0;
  const exotic={...base,editorNavigation:{toJSON(){accesses++;return {yaw:0};}}};
  cache.get(studioPresentationScopeValues(exotic,id),()=>original(exotic,id));
  assert.equal(accesses,1);assert.equal(cache.report().entries,0);
  const getter={...base,editorNavigation:Object.defineProperty({},'yaw',{enumerable:true,get(){accesses++;return 0;}})};
  cache.get(studioPresentationScopeValues(getter,id),()=>original(getter,id));
  assert.equal(accesses,2);assert.equal(cache.report().entries,0);
  return {cases,mutations:mutations.length,actualCatalogParts:actual.journey.catalog.parts.length,copyIsolation:true,tickRemainsCandidateIdentity:true,cache:cache.report()};
 }
},{
 id:'exact-raw-primitives-invalid-shapes-budgets-clear-and-fallbacks',run(){
  const cache=new StudioPresentationScopeCache();let calls=0;const prepare=()=>String(++calls);
  for(const v of [0,-0,NaN,Infinity,-Infinity,undefined,null,true,false,'one']){
   const first=cache.get([v],prepare);assert.equal(cache.get([v],prepare),first);
  }
  const positive=cache.get([0],prepare);assert.notEqual(cache.get([-0],prepare),positive);
  for(const invalid of [{},[],()=>0,Symbol('x'),BigInt(1)]){
   assert.notEqual(cache.get([invalid],prepare),cache.get([invalid],prepare));assert.equal(cache.report().entries,0);
  }
  for(const pressure of [new Array(8193).fill(1),['x'.repeat(2*1024*1024)]]){
   assert.notEqual(cache.get(pressure,prepare),cache.get(pressure,prepare));assert.equal(cache.report().entries,0);
  }
  cache.get([1],prepare);assert.throws(()=>cache.get([2],()=>{throw Error('original');}),/original/);
  cache.clear();assert.equal(cache.report().retainedBytesEstimate,0);
  return {calls,unsupported:5,capacityLimits:[8192,4*1024*1024],rawSignedZeroAndNonfinite:true};
 }
}],['scripts/engine/check-r15-presentation-scope-reuse.ts','docs/design/R15-PRESENTATION-SCOPE-REUSE-CONTRACT.json','studio/electron/renderer/studio-presentation-scope-cache.ts',path,before,originalPath,...actual.files]);
