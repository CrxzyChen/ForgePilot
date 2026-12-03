import assert from 'node:assert/strict';
import {createWorkbenchRuntimeStore} from '../../studio/electron/renderer/workbench-runtime-store.ts';
import {createWorkbenchRuntimeEffectsSource} from '../../studio/electron/renderer/workbench-runtime-effects-source.ts';
import {runEngineGate} from '../engine/evidence.ts';
const initial={backend:'game-runtime',sessionId:'session:effects',generation:1,sequence:0,tick:0,seed:1,stateHash:null,durationMs:null,status:'running'};
const frozenResources=Object.freeze([Object.freeze({projectPath:'image.png'})]);
const snapshot=(tick,resources=frozenResources)=>({tick,payload:{resources}});
await runEngineGate('N08','engine-product-development/1','effects-selection','SCOPED_SOURCE_LIFECYCLE_MUTABLE_FALLBACK_AND_RETRY',[
 {id:'stable-fields-lifecycle-observation-and-unsubscribe',run(){
   const store=createWorkbenchRuntimeStore({...initial,renderSnapshot:snapshot(0)}),source=createWorkbenchRuntimeEffectsSource(store,{'image.png':'ready'});
   const first=source.getSnapshot();let calls=0;const off=source.subscribe(()=>calls++);
   for(let tick=1;tick<=600;tick++)store.publish({...initial,tick,sequence:tick,renderSnapshot:snapshot(tick),audioEvents:[]});
   assert.equal(calls,0);assert.equal(source.getSnapshot(),first);
   store.publish({...store.getSnapshot(),sequence:601,status:'paused'});assert.equal(calls,1);assert.equal(source.getSnapshot().status,'paused');
   store.publish({...store.getSnapshot(),sequence:602,latestObservation:{frameArtifact:{path:'observations/new.png'}}});assert.equal(calls,2);assert.equal(source.getSnapshot().observationFramePath,'observations/new.png');
   store.publish({...store.getSnapshot(),sessionId:'session:replacement',generation:2,sequence:0,status:'running'});assert.equal(calls,3);
   assert.equal(source.getSnapshot().sessionId,'session:replacement');assert.equal(source.getSnapshot().generation,2);
   off();store.publish({...store.getSnapshot(),sequence:1,status:'stopped'});assert.equal(calls,3);
   assert.equal(source.getSnapshot().status,'stopped');return{steady:600,steadyNotifications:0,lifecycleNotifications:3,unsubscribed:true};
 }},
 {id:'mutable-empty-audio-becomes-populated-and-mutable-resource-refresh',run(){
   const events=[],resources=[{projectPath:'before.png'}];
   const store=createWorkbenchRuntimeStore({...initial,renderSnapshot:snapshot(0,resources),audioEvents:events}),source=createWorkbenchRuntimeEffectsSource(store,{});
   assert.equal(source.getSnapshot().audioEvents,undefined);assert.deepEqual(source.getSnapshot().projectedAssetPaths,['before.png']);
   resources[0].projectPath='after.png';events.push({payload:{clip:{projectPath:'sound.wav'}}});
   store.publish({...initial,tick:1,sequence:1,renderSnapshot:snapshot(1,resources),audioEvents:events});
   assert.equal(source.getSnapshot().audioEvents,events);assert.deepEqual(source.getSnapshot().projectedAssetPaths,['after.png','sound.wav']);
   events[0].payload.clip.projectPath='changed.wav';store.publish({...store.getSnapshot(),tick:2,sequence:2,renderSnapshot:snapshot(2,resources)});
   assert.deepEqual(source.getSnapshot().projectedAssetPaths,['after.png','changed.wav']);
   events.length=0;store.publish({...store.getSnapshot(),tick:3,sequence:3,renderSnapshot:snapshot(3,resources)});
   assert.equal(source.getSnapshot().audioEvents,undefined);assert.deepEqual(source.getSnapshot().projectedAssetPaths,['after.png']);
   return{sameMutableArrayObserved:true,emptyArrayNotRetained:true,resourceAndClipChanges:true};
 }},
 {id:'pending-preview-original-triggers-and-new-map-retirement',run(){
   const stable=snapshot(0),store=createWorkbenchRuntimeStore({...initial,renderSnapshot:stable}),source=createWorkbenchRuntimeEffectsSource(store,{});
   let value=source.getSnapshot();const first=value.previewRevision;
   store.publish({...initial,sequence:1,tick:1,renderSnapshot:stable});assert.equal(source.getSnapshot(),value);
   store.publish({...store.getSnapshot(),sequence:2,tick:2,renderSnapshot:snapshot(2)});value=source.getSnapshot();assert.equal(value.previewRevision,first+1);
   store.publish({...store.getSnapshot(),sequence:3,tick:3,audioEvents:[]});assert.equal(source.getSnapshot().previewRevision,first+2);
   store.publish({...store.getSnapshot(),sequence:4,tick:4,audioEvents:[]});assert.equal(source.getSnapshot().previewRevision,first+3);
   const ready=createWorkbenchRuntimeEffectsSource(store,{'image.png':'ready'});const readyValue=ready.getSnapshot();
   store.publish({...store.getSnapshot(),sequence:5,tick:5,audioEvents:[],renderSnapshot:snapshot(5)});assert.equal(ready.getSnapshot(),readyValue);assert.equal(readyValue.previewRevision,0);
   return{snapshotRetry:true,projectionRetry:true,unchangedInputNoRetry:true,previewMapReplacement:true};
 }},
],['docs/development/contracts/N08-EFFECTS-SELECTION.json',import.meta.filename,'studio/electron/renderer/workbench-runtime-effects-source.ts','studio/electron/renderer/workbench-runtime-store.ts','studio/resource-validation/native-immutable-data.ts']);
