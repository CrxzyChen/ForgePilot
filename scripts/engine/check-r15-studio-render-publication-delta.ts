import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createControllerPerformanceProjectFixture } from './controller-performance-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { RuntimePublicationEncoder, applyRuntimePublication } from '../../studio/workspace/native-runtime-publication.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-render-publication-delta',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-render-publication-delta/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-studio-render-publication-delta.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-render-publication-delta','ACTUAL_FULL_PARENT_PROJECTION_ORACLE_AND_NEGATIVE_OWNERSHIP_DEFAULT_WINDOW_PENDING',[
 {id:'fullparent96ticks-material90-detached-delta-full-snapshot-oracle-reset-and-invalidations',async run(){
  const f=createControllerPerformanceProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});
  const encoder=new RuntimePublicationEncoder();let sequence=0,generation=1;
  const summary=():RuntimeSessionSummary=>{const identity=host.observe([]);return {status:'running',sessionId:identity.session as `session:${string}`,executionRevision:identity.revision,
   tick:host.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(generation,sequence)};};
  try{
   let expected=summary(),publication=encoder.encode(expected);assert.equal(publication.render.kind,'replace');
   let decoded=applyRuntimePublication(undefined,structuredClone(publication));assert.deepEqual(decoded,structuredClone(expected));
   const resident=decoded.renderSnapshot!.payload.resources,staticEntry=decoded.renderSnapshot!.payload.drawables.find(d=>d.objectId==='static:mesh-1');
   const rows=[];let lastDelta:ReturnType<typeof encoder.encode>|undefined;
   for(let tick=1;tick<=96;tick++){
    const r=await host.advance([[]]);assert.equal(r.failure,null);assert.equal(host.tick,tick);sequence++;expected=summary();
    publication=encoder.encode(expected);assert.equal(publication.version,'runtime-publication/3');assert.equal(publication.render.kind,'delta');
    if(publication.render.kind!=='delta')throw Error('delta missing');
    assert.equal(publication.render.patch.resources.changed.length,0);
    assert(!publication.render.patch.drawables.changed.some(d=>d.objectId==='static:mesh-1'));
    assert.notEqual(publication.render.patch.controller,expected.renderSnapshot!.payload.controller);
    assert(!('payload' in publication.render.snapshot));
    const wire=structuredClone(publication),before=decoded,previousValue=structuredClone(decoded);
    for(const invalidate of [
      (p:typeof wire)=>{if(p.render.kind==='delta')p.render.baseSequence=-1;},
      (p:typeof wire)=>{p.runtime.generation=99;},
      (p:typeof wire)=>{p.runtime.executionRevision='wrong-revision';},
      (p:typeof wire)=>{if(p.render.kind==='delta')Object.assign(p.render.snapshot,{tick:p.render.snapshot.tick+1});},
      (p:typeof wire)=>{if(p.render.kind==='delta')Object.assign(p.render.patch.controller!.observation,{tick:p.render.patch.controller!.observation.tick+1});},
      (p:typeof wire)=>{if(p.render.kind==='delta')p.render.patch.drawables.changed.push(...p.render.patch.drawables.changed);},
    ]){const bad=structuredClone(wire);invalidate(bad);assert.throws(()=>applyRuntimePublication(before,bad));assert.deepEqual(before,previousValue);}

    decoded=applyRuntimePublication(before,wire);assert.deepEqual(decoded,structuredClone(expected));assert.deepEqual(before,previousValue);
    assert.equal(decoded.renderSnapshot!.payload.resources,resident);
    assert.equal(decoded.renderSnapshot!.payload.drawables.find(d=>d.objectId==='static:mesh-1'),staticEntry);
    assert.throws(()=>applyRuntimePublication(decoded,structuredClone(publication)));
    assert.throws(()=>applyRuntimePublication(undefined,structuredClone(publication)));
    const originalVersion=expected.renderSnapshot!.payload.controller!.version;
    Object.assign(publication.render.patch.controller!,{version:'invalid'});
    assert.equal(expected.renderSnapshot!.payload.controller!.version,originalVersion);
    rows.push({tick,changedDrawables:wire.render.kind==='delta'?wire.render.patch.drawables.changed.length:undefined,
      fullBytes:Buffer.byteLength(JSON.stringify(expected)),wireBytes:Buffer.byteLength(JSON.stringify(wire))});lastDelta=wire;
   }
   generation++;sequence++;expected=summary();publication=encoder.encode(expected);assert.equal(publication.render.kind,'replace');
   decoded=applyRuntimePublication(decoded,structuredClone(publication));assert.deepEqual(decoded,structuredClone(expected));
   assert.throws(()=>applyRuntimePublication(decoded,lastDelta!));
   const fresh=new RuntimePublicationEncoder().encode(expected);assert.equal(fresh.render.kind,'replace');
   sequence++;expected={...expected,sequence,renderSnapshot:{...expected.renderSnapshot!,sequence}};
   const reused=encoder.encode(expected);assert.equal(reused.render.kind,'reuse');
   decoded=applyRuntimePublication(decoded,structuredClone(reused));assert.deepEqual(decoded,structuredClone(expected));
   sequence++;const payload=expected.renderSnapshot!.payload;
   const removed={...summary(),renderSnapshot:{...summary().renderSnapshot!,payload:{...payload,drawables:payload.drawables.filter(d=>d.objectId!=='static:mesh-1')}}};
   const removal=encoder.encode(removed);assert.equal(removal.render.kind,'delta');
   decoded=applyRuntimePublication(decoded,structuredClone(removal));assert.deepEqual(decoded,structuredClone(removed));
   const stopped=encoder.encode({status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null});
   assert.equal(applyRuntimePublication(decoded,structuredClone(stopped)).renderSnapshot,undefined);
   files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
   return {actualTicks:96,fullParentActors:32,outputs:128,rows,negativeCandidates:96*8,staticResourcesOmitted:true,reset:true,removal:true,stop:true,windowQualification:'NOT_RUN'};
  }finally{await host.close();}
 }}],['scripts/engine/check-r15-studio-render-publication-delta.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','docs/design/R15-STUDIO-RENDER-PUBLICATION-DELTA-CONTRACT.json'],()=>files);
