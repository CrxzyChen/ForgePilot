import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import { build } from 'esbuild';
import { AnimationResourceLoader, type AnimationResourceTarget, type AnimationResourceState } from '../../studio/electron/renderer/animation-resource-loader.ts';
import type { AnimationResourcePreview, AnimationResourcePreviewRequest } from '../../studio/electron/model-import-preview-requests.ts';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { runEngineGate } from './evidence.ts';

const source=parseAnimationSource(readFileSync('tests/fixtures/animation/deformation-strip.animation.json','utf8'));
const target=(i:number):AnimationResourceTarget=>({resourceId:'mesh:concurrent-'+i,expectedArtifactHash:'a'.repeat(64),binding:{schemaVersion:'1.0.0',sourcePath:'animations/test.animation.json',descriptorPath:`models/imports/animation-${'a'.repeat(32)}/animation.import.json`,skinId:source.skins[0].id,
 state:{schemaVersion:'1.0.0',instanceId:'animation-instance:test-'+i,animationId:source.animationId,clipId:source.clips[0].id,simulationTicksPerSecond:60,anchorTick:0,positionTick:0,speed:{numerator:1,denominator:1},playing:true,loop:true}}});
const response=(r:AnimationResourcePreviewRequest):AnimationResourcePreview=>({kind:'animation-resource-preview',requestId:r.requestId,resourceId:r.resourceId,artifactHash:r.expectedArtifactHash,sourceHash:r.expectedSourceHash,skinId:source.skins[0].id,source,machine:undefined,layerStack:undefined,controller:undefined,
 parts:[{partId:'part:test',sourcePartId:'part:strip',boneIds:['bone:test'],vertexBytes:new Uint8Array(128),vertexCount:1,renderVertexIds:['vertex:test']}],guards:[],revision:r.expectedSourceHash});
const deps=await build({entryPoints:['scripts/engine/check-r15-studio-animation-resource-concurrency.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-animation-resource-concurrency','CONTROLLED_ACTUAL_LOADER_CONCURRENCY_CANCELLATION_AND_AGGREGATE_ADMISSION',[
 {id:'two-actual-active-loads-stale-cancel-retains-slot-failure-retry-refresh-dispose',async run(){
  let states:AnimationResourceState[]=[],notifications=0,active=0,maxActive=0;
  const pending:{r:AnimationResourcePreviewRequest;resolve:(v:AnimationResourcePreview)=>void;reject:(e:Error)=>void}[]=[],cancelled:string[]=[];
  const loader=new AnimationResourceLoader({readSource:async()=>({hash:'b'.repeat(64)}),load:r=>{active++;maxActive=Math.max(active,maxActive);return new Promise<AnimationResourcePreview>((resolve,reject)=>pending.push({r,resolve,reject})).finally(()=>{active--;});},cancel:id=>cancelled.push(id)},s=>{states=s;notifications++;},2);
  const targets=Array.from({length:4},(_,i)=>target(i));loader.setTargets([...targets,targets[0]]);await turn();assert.equal(pending.length,2);assert.equal(active,2);assert.equal(states.length,4);
  const first=pending[0];loader.setTargets(targets.slice(1));await turn();assert(cancelled.includes(first.r.requestId));assert.equal(pending.length,2);
  first.resolve(response(first.r));await turn();assert.equal(pending.length,3);assert.equal(active,2);assert(!states.some(s=>s.resourceId===targets[0].resourceId));
  pending[1].resolve(response(pending[1].r));await turn();assert.equal(pending.length,4);assert.equal(active,2);
  pending[2].reject(Error('controlled worker failure'));await turn();assert.equal(states.find(s=>s.resourceId===targets[2].resourceId)!.status,'error');
  loader.retry();await turn();assert.equal(pending.length,5);assert.notEqual(pending[4].r.requestId,pending[2].r.requestId);assert.equal(active,2);
  loader.refresh();await turn();assert.equal(pending.length,5);assert(states.every(s=>s.status==='queued'));
  pending[3].resolve(response(pending[3].r));pending[4].resolve(response(pending[4].r));await turn();assert.equal(pending.length,7);assert.equal(active,2);assert.equal(states.filter(s=>s.status==='loading').length,2);
  loader.dispose();const count=notifications;for(const p of pending.slice(5))p.resolve(response(p.r));await turn();assert.equal(notifications,count);assert.equal(active,0);assert.equal(maxActive,2);loader.setTargets(targets);await turn();assert.equal(pending.length,7);
  return {maxActive,actualLoads:7,deduplicated:true,cancelledSlotHeld:true,latePublicationSuppressed:true,retry:true,refresh:true,dispose:true};
 }},
 {id:'source-read-slots-retained-through-removal-and-rejection',async run(){
  const reads:{resolve:(v:{hash:string})=>void;reject:(e:Error)=>void}[]=[],cancelled:string[]=[];let loads=0;
  const loader=new AnimationResourceLoader({readSource:()=>new Promise((resolve,reject)=>reads.push({resolve,reject})),load:async r=>{loads++;return response(r);},cancel:id=>cancelled.push(id)},()=>{},2);
  loader.setTargets([target(0),target(1),target(2)]);assert.equal(reads.length,2);loader.setTargets([target(1),target(2)]);assert.equal(reads.length,2);
  reads[0].reject(Error('cancelled source read'));await turn();assert.equal(reads.length,3);assert.equal(loads,0);
  reads[1].resolve({hash:'b'.repeat(64)});reads[2].resolve({hash:'b'.repeat(64)});await turn();assert.equal(loads,2);assert(cancelled.length>0);loader.dispose();
  return {initialReads:2,lateReadReleasesSlot:true,removedReadNeverLoads:true,actualLoads:loads};
 }},
 {id:'concurrent128mib-total-64entry-admission-and-invalid-capacity',async run(){
  let states:AnimationResourceState[]=[],loads=0;const large=new Uint8Array(68*1024*1024);
  const api={readSource:async()=>({hash:'b'.repeat(64)}),load:async(r:AnimationResourcePreviewRequest)=>{loads++;const v=response(r);v.parts[0].vertexBytes=large;return v;},cancel:()=>{}};
  const loader=new AnimationResourceLoader(api,s=>states=s,2);loader.setTargets([target(0),target(1)]);await turn();assert.equal(loads,2);assert.equal(states.filter(s=>s.status==='ready').length,1);assert.equal(states.filter(s=>s.status==='error').length,1);assert.match(states.find(s=>s.status==='error')!.message!,/128 MiB/);loader.dispose();
  loads=0;const capped=new AnimationResourceLoader(api,s=>states=s,2);capped.setTargets(Array.from({length:65},(_,i)=>target(i)));await turn();assert.equal(loads,0);assert(states.every(s=>s.status==='error'));capped.dispose();
  assert.throws(()=>new AnimationResourceLoader(api,()=>{},3 as 1));
  return {aggregateBudgetMiB:128,admitted:1,rejected:1,entryCap:64,overCapLoads:0,invalidCapacityRejected:true};
 }}],['scripts/engine/check-r15-studio-animation-resource-concurrency.ts',...Object.keys(deps.metafile!.inputs),'tests/fixtures/animation/deformation-strip.animation.json','docs/design/R15-STUDIO-ANIMATION-RESOURCE-CONCURRENCY-CONTRACT.json']);
