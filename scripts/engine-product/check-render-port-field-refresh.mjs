import assert from 'node:assert/strict';
import {RuntimePublicationEncoder,applyRuntimePublication} from '../../studio/workspace/native-runtime-publication.ts';
import {RenderPortFieldEncoder,RenderPortFieldDecoder} from './render-port-fields-prototype.ts';
import {runEngineGate} from '../engine/evidence.ts';
const leaf=Object.freeze({name:'shared'}),runtime={status:'paused',sessionId:'session:refresh',executionRevision:'revision',generation:1,seed:1,durationMs:null,stateHash:null};
function state(sequence){return{...runtime,sequence,tick:sequence,renderSnapshot:{version:'runtime-session/1',kind:'render.snapshot',sessionId:runtime.sessionId,generation:1,sequence,tick:sequence,payload:{activeSceneId:'scene:refresh',cameras:[],drawables:[{id:'row:a',x:sequence,leaf}],lights:[],resources:[]}}};}
function fixture(){
 const pub=new RuntimePublicationEncoder('immutable-transport'),encoder=new RenderPortFieldEncoder(),decoder=new RenderPortFieldDecoder();let previous,last;
 function send(sequence){last=pub.encode(state(sequence));return encoder.encode(last);}
 function accept(wire){const value=structuredClone(wire),expanded=decoder.expand(value),next=applyRuntimePublication(previous,expanded,'message-port-transfer/1');decoder.commit(value,next);previous=next;}
 for(let i=0;i<3;i++)accept(send(i));return{pub,encoder,decoder,send,accept,get last(){return last;}};
}
await runEngineGate('N08','engine-product-development/1','render-port-field-refresh','PRIVATE_FIELD_CACHE_MUST_PRESERVE_ORIGINAL_IGNORED_PUBLICATIONS',[
 {id:'ignored-duplicate-full-refresh-does-not-poison-next-delta',run(){const f=fixture();f.encoder.clear();const full=f.encoder.encode(new RuntimePublicationEncoder('immutable-transport').encode(state(2)));f.decoder.expand(structuredClone(full));assert.doesNotThrow(()=>f.accept(f.send(3)));return{ignoredDuplicate:true,nextDeltaAccepted:true};}},
 {id:'ignored-stale-delta-does-not-poison-next-delta',run(){const f=fixture(),stale=structuredClone(f.last);stale.runtime.sequence=1;stale.runtime.tick=1;stale.render.snapshot.sequence=1;stale.render.snapshot.tick=1;stale.render.baseSequence=0;
  const wire=f.encoder.encode(stale);assert.throws(()=>f.accept(wire),/RUNTIME_PUBLICATION_STALE/);assert.doesNotThrow(()=>f.accept(f.send(3)));return{staleRejected:true,nextDeltaAccepted:true};}},
],['scripts/engine-product/check-render-port-field-refresh.mjs','scripts/engine-product/render-port-fields-prototype.ts','studio/presentation/native-worker-render-fields.ts','studio/workspace/native-runtime-publication.ts'],()=>[]);
