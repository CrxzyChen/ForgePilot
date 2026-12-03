import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication,createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {StudioAnimationControlCache} from '../../studio/electron/renderer/studio-animation-control-cache.ts';
import {runEngineGate,hashFile} from '../engine/evidence.ts';

const contract=resolve('docs/development/contracts/N08-PRIVATE-ACTOR-CONTROL-REUSE.json');
const spec=JSON.parse(readFileSync(contract,'utf8')),entry=spec.sources[0];
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/actor-control-reuse-check-')),bundle=join(out,'original.mjs'),files=[bundle];
const built=await build({stdin:{contents:readFileSync(entry.snapshot,'utf8'),loader:'ts',resolveDir:dirname(entry.path)},outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
const original=(await import(pathToFileURL(bundle).href)).selectedAnimationActors;
const preparedPath=resolve('artifacts/engine-product/N08/input-capture-page-prepared-vy0ag7/prepared.json'),prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const [p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h);
const project=join(out,'project');cpSync(prepared.project,project,{recursive:true});
const binary=resolve('target/debug/game-runtime.exe'),own=createRuntimeRenderPayloadOwner('message-port-transfer/1');
const inputs=[import.meta.filename,contract,'docs/development/contracts/N08-PRIVATE-ACTOR-CONTROL-LIFETIME.json',...spec.sources.flatMap(r=>[r.path,r.snapshot]),
  'studio/electron/renderer/studio-animation-control-cache.ts','studio/workspace/native-runtime-publication.ts',
  'studio/workspace/native-runtime-controller-transport.ts',preparedPath,binary,...Object.keys(prepared.projectHashes),
  ...Object.keys(built.metafile.inputs).filter(p=>p!=='<stdin>')];
let captured;
const attempt=fn=>{try{return{value:fn()};}catch(e){return{error:{name:e.name,message:e.message}};}};
await runEngineGate('N08','engine-product-development/1','actor-control-reuse','PRIVATE_CONTROL_WORK_AND_CURRENT_NATIVE_PARITY_NOT_INPUT_QUALIFICATION',[
 {id:'136native-ticks-private-publication-complete-actor-parity-and-real-reuse',async run(){
  const host=await NativeSessionHost.open(project,binary,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
  const encoder=new RuntimePublicationEncoder('immutable-transport'),cache=new StudioAnimationControlCache();let state,actors=0,expectedParsed=0,expectedReused=0,previousBindings=new Set();
  try{for(let tick=0;tick<=136;tick++){
    if(tick)assert.equal((await host.advanceSummary([[]])).failure,null);
    const id=host.identity,expected={status:'running',sessionId:id.session,executionRevision:id.revision,generation:1,sequence:tick,tick,seed:1801,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(1,tick),nativeAudioSnapshot:host.audioSnapshot()};
    state=applyRuntimePublication(state,structuredClone(packRuntimeControllerPublication(encoder.encode(expected))),'message-port-transfer/1');
    state.renderSnapshot.payload=own(state.renderSnapshot.payload);
    const rows=state.renderSnapshot.payload.drawables,camera=[tick%3,-0,-40];
    const bindings=new Set();for(const row of rows)if(row.visible&&row.animation?.schemaVersion==='1.9.0'){
      if(previousBindings.has(row.animation)||bindings.has(row.animation))expectedReused++;else expectedParsed++;
      bindings.add(row.animation);
    }
    const before=original(rows,camera,tick,'current-generation'),after=cache.actors(rows,camera,tick,'current-generation');
    assert.equal(cache.report().entries,bindings.size);previousBindings=bindings;
    assert.equal(after.length,32);assert.deepEqual(after,before);actors+=after.length;
    if(tick===136)captured=rows;
  }}finally{await host.close();}
  assert.equal(host.identity,undefined);const work=cache.report();assert.equal(work.parsed,expectedParsed);assert.equal(work.reused,expectedReused);assert(work.reused>0);
  assert(work.entries>0&&work.entries<=4096&&work.retainedBytesEstimate<=4*1024*1024);
  const result={ticks:136,snapshots:137,actors,work,originalParses:expectedParsed+expectedReused,expectedParsed,expectedReused,hostClosed:true};const p=join(out,'work.json');writeFileSync(p,JSON.stringify(result));files.push(p);return result;
 }},
 {id:'dirty-fields-rejection-live-camera-tick-generation-and-output-isolation',run(){
  const edits=[r=>r.reverse(),r=>r[0].visible=false,r=>r.splice(0,4),r=>r[1].id=r[0].id,
    r=>r[0].animation.state.anchorTick++,r=>r[0].animation.state.speed.denominator=0,
    r=>r[0].animation.state.positionTick=NaN,r=>r[0].animation.state.positionTick=Infinity,
    r=>r[0].animation.state.extra=1,r=>r[0].animation.sourceHash='bad',r=>r[0].asset=undefined,
    r=>r[0].rootMotion={},r=>r[0].constraints={},r=>r[0].morph={},r=>r[0].animationLod={},r=>r[0].boneLod={},
    r=>r[0].animation.schemaVersion='1.8.0',r=>r.forEach(d=>{d.animation.state.playing=false;d.animation.state.positionTick=-0;}),
    r=>r.forEach(d=>{d.animation.state.speed.numerator=0;}),r=>r[0].asset.id=JSON.parse('{"__proto__":{"a":2},"z":1}'),
  ];
  const base=captured.filter(r=>r.animation?.schemaVersion==='1.9.0'),cache=new StudioAnimationControlCache();
  for(const edit of edits){const rows=structuredClone(base);edit(rows);own(rows);
    assert.deepEqual(attempt(()=>cache.actors(rows,[0,2,-40],150,'generation')),attempt(()=>original(rows,[0,2,-40],150,'generation')));
  }
  for(const camera of [[NaN,0,0],[Infinity,0,0],[-0,1,20],[],[20,30,40]])for(const tick of [0,150,900])
    assert.deepEqual(cache.actors(base,camera,tick,'changed-generation'),original(base,camera,tick,'changed-generation'));
  const first=cache.actors(base,[0,2,-40],150,'generation');first[0].revision='corrupt';first[0].playing=!first[0].playing;
  assert.deepEqual(cache.actors(base,[0,2,-40],151,'generation'),original(base,[0,2,-40],151,'generation'));
  cache.actors([],[],152,'generation');assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  return{mutations:edits.length,cameraTickPairs:15,detachedActorOutput:true};
 }},
 {id:'unproven-frozen-caller-detachment-private-result-and-failure-not-cached',run(){
  const source=structuredClone(captured.find(r=>r.animation?.schemaVersion==='1.9.0').animation),cache=new StudioAnimationControlCache();
  Object.freeze(source);const a=cache.parse(source);source.state.positionTick+=1;const b=cache.parse(source);
  assert.notEqual(a,b);assert.notEqual(a.state.positionTick,b.state.positionTick);a.state.speed.denominator=0;
  assert(cache.parse(source).state.speed.denominator>0);assert.equal(cache.report().entries,0);assert.equal(cache.report().reused,0);
  const privateValue=own(structuredClone(source)),parsed=cache.parse(privateValue);
  assert(Object.isFrozen(parsed)&&Object.isFrozen(parsed.state)&&Object.isFrozen(parsed.state.speed));
  assert.throws(()=>{parsed.state.speed.denominator=0;});assert.equal(cache.parse(privateValue),parsed);
  const invalid=structuredClone(source);invalid.state.speed.denominator=0;own(invalid);const size=cache.report().entries;
  assert.throws(()=>cache.parse(invalid),/ANIMATION_SCENE_BINDING_INVALID/);assert.throws(()=>cache.parse(invalid),/ANIMATION_SCENE_BINDING_INVALID/);assert.equal(cache.report().entries,size);
  return{unprovenNeverCached:true,privateDeeplyFrozen:true,failedAdmissionRetried:true};
 }},
 {id:'bounded-capacity-clear-and-new-owner',run(){
  const source=captured.find(r=>r.animation?.schemaVersion==='1.9.0').animation,cache=new StudioAnimationControlCache();let last;
  for(let i=0;i<4200;i++){last=own(structuredClone(source));cache.parse(last);}
  const full=cache.report();assert(full.entries>0&&full.entries<=4096&&full.retainedBytesEstimate<=4*1024*1024);
  cache.parse(last);assert.equal(cache.report().parsed,full.parsed+1);
  cache.clear();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);cache.parse(last);assert.equal(cache.report().entries,1);
  const next=new StudioAnimationControlCache();next.parse(last);assert.equal(next.report().parsed,1);assert.equal(next.report().reused,0);
  return{full,clearRebuild:true,newGenerationOwnsFreshAdmission:true};
 }},
],inputs,()=>files);
