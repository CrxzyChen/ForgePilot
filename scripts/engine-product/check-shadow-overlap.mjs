import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifestPath=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(manifestPath,'utf8')),row=manifest.sources[0];
assert.equal(hashFile(row.path),row.originalSha256);assert.equal(hashFile(row.candidate),row.sha256);
const original=readFileSync(row.path,'utf8').replaceAll('\r\n','\n'),candidate=readFileSync(row.candidate,'utf8');
const compile=s=>runInNewContext(ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);
function shadowFactory(code){
 const start=code.indexOf('  // The detached transaction owns this list across the draw-ready barrier.'),end=code.indexOf('    return casters;\n  };',start)+'    return casters;\n  };'.length;
 assert(start>0&&end>start);
 return compile(`(function(ctx){const {shadowSettings,shadowFrame,shadowProjection,snapshot,assetSources,gl,state,selectedActive,otherResourceBytes,animationBytes,instancePool,shadows,visibleFor,matrixFor,shadowCasterMatrix,resources,resourcePreviewKey,bindingFor,images,imageTexture,materialImageComplete,materialImageWidth,materialImageHeight,materialImageSource,meshBuffer}=ctx;${code.slice(start,end)}return prepareShadowCasters;})`);
}
const before=shadowFactory(original),after=shadowFactory(candidate);
function fixture(drawables){
 const calls={visibility:[],binding:[],geometry:[]},state={vertexBuffer:'cube',whiteTexture:'white',visibility:{shadowCandidates:0,shadowCulled:0}};
 return {calls,state,shadowSettings:{bias:.01},shadowFrame:{},shadowProjection:[],snapshot:{payload:{drawables}},assetSources:{'test.obj@h':'obj'},gl:{},selectedActive:true,otherResourceBytes:0,animationBytes:0,
  instancePool:undefined,shadows:new Map(),visibleFor:id=>{calls.visibility.push(id);return id!=='culled';},matrixFor:d=>[d.id],shadowCasterMatrix:m=>m,
  resources:new Map([['mesh',{}]]),resourcePreviewKey:r=>r.resourceId,
  bindingFor:d=>{calls.binding.push(d.id);return{bounds:{min:[-1,-1,-1],max:[1,1,1]},parts:[0,1].map(i=>({buffer:d.id+'/'+i,count:3,color:[1,1,1,1],alphaBlend:false,bounds:{min:[-1,-1,-1],max:[1,1,1]}}))};},
  images:new Map(),imageTexture:()=>{throw Error('UNEXPECTED_IMAGE_UPLOAD');},materialImageComplete:()=>true,materialImageWidth:()=>1,materialImageHeight:()=>1,materialImageSource:()=>'',
  meshBuffer:()=>{calls.geometry.push('obj');return{buffer:'obj',count:12,bounds:{min:[-1,-1,-1],max:[1,1,1]}}}};
}
const d=(id,extra={})=>({id,objectId:id,visible:true,space:'3d',transform3d:{},primitive:'mesh3d',...extra});
const glb={asset:{id:'mesh',projectPath:'test.glb',sourceHash:'h'}};
const json=v=>JSON.parse(JSON.stringify(v));
const a=candidate.indexOf('function* observedPresentation<'),b=candidate.indexOf('/** Existing synchronous',a);assert(a>0&&b>a);
const observed=compile(`(${candidate.slice(a,b)})`);
await runEngineGate('N08','engine-product-development/1','shadow-overlap','STATIC_SHADOW_ORDER_AND_SINGLE_CANDIDATE_SUSPENSION',[
 {id:'interleaved-static-dynamic-hidden-culled-obj-and-multipart-preserve-order-and-work',run(){
  const drawables=[d('first'),d('animated',{...glb,animation:{}}),d('culled'),d('obj',{asset:{projectPath:'test.obj',sourceHash:'h'}}),d('hidden',{visible:false}),d('static-glb',glb),d('animated2',{...glb,animation:{}}),d('two-d',{space:'2d'}),d('last')];
  const left=fixture(drawables),right=fixture(drawables),expected=before(left)(),prepare=after(right);
  const staticRows=prepare(true);assert.equal(right.calls.binding.includes('animated'),false);assert.equal(right.calls.binding.includes('animated2'),false);
  assert(staticRows.length>0);const actual=prepare();assert.deepEqual(json(actual),json(expected));assert.deepEqual(right.state.visibility,left.state.visibility);
  for(const key of Object.keys(left.calls))assert.deepEqual(right.calls[key].toSorted(),left.calls[key].toSorted());
  const plain=fixture(drawables);assert.deepEqual(json(after(plain)()),json(expected));
  return{drawables:drawables.length,casters:actual.length,staticCasters:staticRows.length,visibility:left.state.visibility,actualBindingOrder:right.calls.binding};
 }},
 {id:'missing-shadow-and-invalid-resource-fail-without-publishing-partial-list',run(){
  const absent=fixture([d('first')]);absent.shadowSettings=undefined;const prepare=after(absent);assert.deepEqual(json(prepare(true)),[]);assert.deepEqual(json(prepare()),[]);assert.equal(absent.calls.visibility.length,0);
  for(const changes of [{primitive:'unsupported'},{asset:{projectPath:'missing.obj',sourceHash:'h'}},{...glb,asset:{...glb.asset,id:'missing'}}]){
   const items=[d('valid'),d('invalid',changes)];let expected;try{before(fixture(items))();}catch(e){expected=e.message;}assert(expected);assert.throws(()=>after(fixture(items))(true),e=>e.message===expected);
  }
  return{missingShadow:true,invalidResources:3};
 }},
 {id:'one-hook-after-submission-before-suspension-cancel-on-throw-or-return',run(){
  const events=[];function* task(){try{events.push('submit');yield;events.push('poll-pending');yield;events.push('validate');return 7;}finally{events.push('cancel-or-complete');}}
  const iterator=observed(task(),undefined,()=>events.push('static'));assert.equal(iterator.next().value,'gpu-pending');assert.deepEqual(events,['submit','static']);assert.equal(iterator.next().value,'gpu-pending');assert.equal(iterator.next().value,7);assert.equal(events.filter(e=>e==='static').length,1);assert.equal(events.filter(e=>e==='cancel-or-complete').length,1);
  for(const failure of ['throw','return']){events.length=0;const it=observed(task(),undefined,()=>{events.push('static');if(failure==='throw')throw Error('STATIC_FAILED');});if(failure==='throw')assert.throws(()=>it.next(),/STATIC_FAILED/);else{it.next();it.return();}assert.equal(events.filter(e=>e==='cancel-or-complete').length,1);assert(!events.includes('validate'));}
  let hooks=0;const ready={next:()=>({done:true,value:3})};assert.equal(observed(ready,undefined,()=>hooks++).next().value,3);assert.equal(hooks,0);
  return{pendingSteps:2,hooksPerCandidate:1,cancellationCases:2,noPendingHooks:0};
 }},
],[import.meta.filename,manifestPath,manifest.contract,row.path,row.candidate]);
