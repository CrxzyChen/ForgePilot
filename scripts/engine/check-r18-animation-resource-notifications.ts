import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import { build } from 'esbuild';
import { AnimationResourceLoader, type AnimationResourceTarget, type AnimationResourceState } from '../../studio/electron/renderer/animation-resource-loader.ts';
import type { AnimationResourcePreview, AnimationResourcePreviewRequest } from '../../studio/electron/model-import-preview-requests.ts';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { runEngineGate } from './evidence.ts';

const source = parseAnimationSource(readFileSync('tests/fixtures/animation/deformation-strip.animation.json', 'utf8'));
const target = (tick: number, hash = 'a'.repeat(64)): AnimationResourceTarget => ({
  resourceId: 'mesh:notification', expectedArtifactHash: hash,
  binding: {schemaVersion:'1.0.0',sourcePath:'animations/test.animation.json',descriptorPath:`models/imports/animation-${'a'.repeat(32)}/animation.import.json`,skinId:source.skins[0].id,
    state:{schemaVersion:'1.0.0',instanceId:'animation-instance:test',animationId:source.animationId,clipId:source.clips[0].id,simulationTicksPerSecond:60,anchorTick:tick,positionTick:tick,speed:{numerator:1,denominator:1},playing:true,loop:true}},
});
const response = (r: AnimationResourcePreviewRequest): AnimationResourcePreview => ({
  kind:'animation-resource-preview',requestId:r.requestId,resourceId:r.resourceId,artifactHash:r.expectedArtifactHash,sourceHash:r.expectedSourceHash,skinId:source.skins[0].id,source,machine:undefined,layerStack:undefined,controller:undefined,
  parts:[{partId:'part:test',sourcePartId:'part:strip',boneIds:['bone:test'],vertexBytes:new Uint8Array(128),vertexCount:1,renderVertexIds:['vertex:test']}],guards:[],revision:r.expectedSourceHash,
});
function harness(selection: 'all' | 'resource-state' = 'resource-state') {
  const reads: {resolve(value:{hash:string}):void; reject(error:Error):void}[] = [];
  const loads: AnimationResourcePreviewRequest[] = [], cancelled: string[] = [];
  let notifications = 0, states: AnimationResourceState[] = [];
  const loader = new AnimationResourceLoader({
    readSource: () => new Promise((resolve, reject) => reads.push({resolve, reject})),
    load: async request => { loads.push(request); return response(request); },
    cancel: id => { cancelled.push(id); },
  }, value => { states = value; notifications++; }, 2, selection);
  return {loader,reads,loads,cancelled,get notifications(){return notifications;},get states(){return states;}};
}
const dependencies = await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R18','r18-engine-qualification/1','animation-resource-notifications',process.argv.includes('--baseline')?'FAILURE_BASELINE':'RESOURCE_STATE_NOTIFICATIONS_AND_LATEST_BINDING',[
  {id:'600-playback-updates-pending-and-ready-without-resource-notification',async run(){
    const h=harness();try{
      h.loader.setTargets([target(0)]);const start=h.notifications;
      for(let tick=1;tick<=300;tick++)h.loader.setTargets([target(tick)]);
      const pendingExtra=h.notifications-start;
      h.reads[0].resolve({hash:'b'.repeat(64)});await turn();assert.equal(h.loads.length,1);assert.deepEqual(h.loads[0].binding,target(300).binding);assert.equal(h.states[0].status,'ready');
      const ready=h.notifications;
      for(let tick=301;tick<=600;tick++)h.loader.setTargets([target(tick)]);
      const readyExtra=h.notifications-ready;
      h.loader.refresh();assert.equal(h.reads.length,2);h.reads[1].resolve({hash:'b'.repeat(64)});await turn();assert.deepEqual(h.loads[1].binding,target(600).binding);
      assert.deepEqual({pendingExtra,readyExtra},{pendingExtra:0,readyExtra:0});
      return{updates:600,pendingExtra,readyExtra,loads:2,latestPendingAndRefreshBindings:true};
    }finally{h.loader.dispose();}
  }},
  {id:'membership-revision-error-retry-removal-and-stale-read-retirement',async run(){
    const h=harness();try{
      h.loader.setTargets([target(0)]);const old=(h.states[0] as AnimationResourceState & {requestId:string}).requestId;
      h.loader.setTargets([target(1,'c'.repeat(64))]);assert.equal(h.reads.length,2);assert(h.cancelled.includes(old));
      h.reads[0].resolve({hash:'b'.repeat(64)});h.reads[1].reject(Error('expected-source-read-failure'));await turn();assert.equal(h.loads.length,0);assert.equal(h.states[0].status,'error');
      const failed=h.notifications;h.loader.retry();assert(h.notifications>failed);assert.equal(h.states[0].status,'loading');
      h.reads[2].resolve({hash:'b'.repeat(64)});await turn();assert.equal(h.states[0].status,'ready');assert.equal(h.loads[0].expectedArtifactHash,'c'.repeat(64));
      h.loader.setTargets([]);assert.deepEqual(h.states,[]);const closed=h.notifications;h.loader.dispose();h.loader.setTargets([target(2)]);assert.equal(h.notifications,closed);
      return{staleReadLoads:0,revision:true,error:true,retry:true,removal:true,dispose:true};
    }finally{h.loader.dispose();}
  }},
  {id:'legacy-all-update-consumer-retains-current-binding-notifications',async run(){
    const h=harness('all');try{h.loader.setTargets([target(0)]);const start=h.notifications;
      for(let tick=1;tick<=20;tick++)h.loader.setTargets([target(tick)]);
      assert.equal(h.notifications-start,20);assert.deepEqual(h.states[0].binding,target(20).binding);
      h.reads[0].resolve({hash:'b'.repeat(64)});await turn();assert.equal(h.states[0].status,'ready');return{bindingNotifications:20};
    }finally{h.loader.dispose();}
  }},
  {id:'unknown-notification-contract-rejected',run(){
    assert.throws(()=>harness('unknown' as 'all'),/ANIMATION_RESOURCE_NOTIFICATION_INVALID/);return{rejected:true};
  }},
], [process.argv[1],'docs/testing/R18-ANIMATION-RESOURCE-NOTIFICATIONS-v1.json','tests/fixtures/animation/deformation-strip.animation.json',...Object.keys(dependencies.metafile!.inputs)]);
