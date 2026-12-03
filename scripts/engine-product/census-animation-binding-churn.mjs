/** Exact content/identity census on current native publications, not a timing gate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication,createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {StudioAnimationControlCache} from '../../studio/electron/renderer/studio-animation-control-cache.ts';
import {selectedAnimationActors} from '../../studio/presentation/selected-animation-actors.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-0ewUVG/prepared.json');
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-binding-census-')),project=join(out,'project');
cpSync(prepared.project,project,{recursive:true});
const rawPath=join(out,'census.json'),files=[rawPath];
await runEngineGate('N08','engine-product-development/1','animation-binding-churn','CURRENT_NATIVE137_PUBLICATIONS_EXACT_CONTENT_IDENTITY_NOT_INPUT_QUALIFICATION',[
 {id:'current-native-control-identity-misses-versus-complete-binding-content',async run(){
  const host=await NativeSessionHost.open(project,prepared.runtime.path,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
  const encoder=new RuntimePublicationEncoder('immutable-transport'),owner=createRuntimeRenderPayloadOwner('message-port-transfer/1');
  const cache=new StudioAnimationControlCache();let state,previous=new Map(),previousObjects=new Set();
  const rows=[],changedFields={},samples=[];let same=0,changed=0,newKey=0,identityMiss=0,parsed=0,actors=0;
  try{for(let tick=0;tick<=136;tick++){
   if(tick)assert.equal((await host.advanceSummary([[]])).failure,null);
   const id=host.identity,expected={status:'running',sessionId:id.session,executionRevision:id.revision,generation:1,sequence:tick,tick,seed:1801,durationMs:null,stateHash:null,
    renderSnapshot:host.renderSnapshot(1,tick),nativeAudioSnapshot:host.audioSnapshot()};
   state=applyRuntimePublication(state,structuredClone(packRuntimeControllerPublication(encoder.encode(expected))),'message-port-transfer/1');
   state.renderSnapshot.payload=owner(state.renderSnapshot.payload);
   const drawables=state.renderSnapshot.payload.drawables,next=new Map(),objects=new Set();let misses=0,sameContentMisses=0;
   for(const d of drawables){
    const b=d.animation;if(!d.visible||b?.schemaVersion!=='1.9.0')continue;
    const key=JSON.stringify([b.state.instanceId,b.skinId]),old=previous.get(key);
    if(!previousObjects.has(b)&&!objects.has(b)){
     identityMiss++;misses++;
     if(old){if(isDeepStrictEqual(old,b)){same++;sameContentMisses++;}
      else{changed++;for(const k of new Set([...Object.keys(old),...Object.keys(b)]))if(!isDeepStrictEqual(old[k],b[k]))changedFields[k]=(changedFields[k]??0)+1;}}
     else newKey++;
    }
    next.set(key,b);objects.add(b);
   }
   const camera=[tick%3,-0,-40],before=selectedAnimationActors(drawables,camera,tick,'current-generation');
   const after=cache.actors(drawables,camera,tick,'current-generation');assert.deepEqual(after,before);assert.equal(after.length,32);
   const delta=cache.report().parsed-parsed;assert.equal(delta,misses);parsed+=delta;actors+=after.length;
   rows.push({tick,bindings:objects.size,identityMisses:misses,sameContentMisses,parsed:delta});
   if([0,1,64,136].includes(tick))samples.push({tick,drawables});
   previous=next;previousObjects=objects;
  }}finally{await host.close();}
  assert.equal(host.identity,undefined);assert.equal(identityMiss,same+changed+newKey);assert.equal(parsed,identityMiss);
  const record={status:'PASS',qualification:'NOT_RUN',snapshots:137,actors,identityMiss,sameContentMiss:same,changedContentMiss:changed,
   newBindingMiss:newKey,changedFields,rows,samples,work:cache.report(),hostClosed:true,productionChanged:false};
  cache.clear();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  writeFileSync(rawPath,JSON.stringify(record));
  return{...record,rows:undefined,samples:undefined};
 }}
],[import.meta.filename,preparedPath,prepared.runtime.path,...Object.keys(prepared.projectHashes),
 'studio/electron/renderer/studio-animation-control-cache.ts','studio/presentation/selected-animation-actors.ts',
 'studio/workspace/native-runtime-publication.ts','studio/workspace/native-runtime-controller-transport.ts',
 'studio/resource-validation/animation-scene-binding-parser.js'],()=>files);
console.log(JSON.stringify({raw:rawPath}));
