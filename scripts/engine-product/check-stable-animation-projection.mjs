import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/runtime-host/native-project-session.ts';
import { sessionProjectionFactories } from '../../studio/presentation/session-projection-factories.ts';
import { NativeRenderProjection } from '../../studio/presentation/native-render-projection.ts';
import { NativeControllerRenderProjection } from '../../studio/presentation/native-controller-render-projection.ts';
import { NativeRenderEncoder } from '../../studio/presentation/native-render-bridge.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-STABLE-ANIMATION-PROJECTION.json',spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8')),frozen=before.sources[0];
assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/stable-animation-check-')),oracle=join(out,'before.mjs'),root=join(out,'fixture');
const probePath=before.probe,probe=JSON.parse(readFileSync(probePath,'utf8'));
cpSync(probe.root,root,{recursive:true});
await build({stdin:{contents:readFileSync(frozen.snapshot,'utf8'),loader:'ts',resolveDir:resolve(dirname(frozen.source))},bundle:true,format:'esm',platform:'node',packages:'external',outfile:oracle,logLevel:'silent'});
const Old=(await import(pathToFileURL(oracle).href)).NativeRenderProjection;
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const executable=resolve('target/debug/game-runtime.exe'),files=[oracle];let captured;
const parts=(...args)=>[new Old(...args),new NativeRenderProjection(...args)];
const snapshot=(part,tick=32)=>part.snapshot('session:projection-check',1,tick,tick)?.payload;
function view(world,overrides){return new Proxy(world,{get(target,key){if(Object.hasOwn(overrides,key))return overrides[key];const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});}
await runEngineGate('N08','engine-product-development/1','stable-animation-projection','LIVE_NATIVE_EQUIVALENCE_AND_EXACT_WORK_NOT_WINDOW_QUALIFICATION',[
 {id:'same32actual-native-commits-full-original-projection-values-zero-redundant-mesh-patches',async run(){
  let current,previous;const ports={...sessionProjectionFactories,controllerRender:(scene,world,resources,rendering,catalog,bindings,attachments)=>{
   assert(!attachments?.bindings.length);captured={scene,world,resources,rendering};[previous,current]=parts(scene,world,resources,rendering);
   const controller=new NativeControllerRenderProjection(scene,world,resources,rendering,catalog,bindings,current,attachments),update=controller.update.bind(controller);
   controller.update=(w,changes)=>{previous.update(w,changes);update(w,changes);};return controller;
  }};
  const host=await NativeProjectSession.open(root,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'},ports),encoders=[new NativeRenderEncoder(),new NativeRenderEncoder()],rows=[];
  try{for(let tick=0;tick<=32;tick++){
   if(tick)assert.equal((await host.advance([[]])).failure,null);
   const identity=host.observe([]),old=previous.snapshot(identity.session,1,tick,host.tick).payload,now=current.snapshot(identity.session,1,tick,host.tick).payload;
   assert.deepEqual(now,old);const changes=[encoders[0].encode(old),encoders[1].encode(now)].map(p=>p.drawables.changed.length);
   assert.deepEqual(changes,tick?[128,0]:[1153,1153]);
   const full=host.renderSnapshot(1,tick).payload;assert.equal(full.controller.observation.tick,tick);assert.equal(full.controller.observation.actors.length,32);
   if([0,1,32].includes(tick)){const path=join(dirname(probePath),'frame-'+tick+'.json');assert.equal(hashFile(path),probe.hashes[path]??probe.hashes[resolve(path)]);const original=JSON.parse(readFileSync(path,'utf8')).payload;
    assert.deepEqual(full.controller.catalog,original.controller.catalog);assert.deepEqual(full.controller.observation.actors,original.controller.observation.actors);files.push(path);
   }
   rows.push({tick,changedBefore:changes[0],changedAfter:changes[1],convertedBefore:previous.work.convertedObjects,convertedAfter:current.work.convertedObjects});
  }}finally{await host.close();assert(Object.values(host.transportResidency).every(v=>v===0));}
  assert.equal(rows.at(-1).convertedBefore-rows[0].convertedBefore,4096);assert.equal(rows.at(-1).convertedAfter-rows[0].convertedAfter,0);
  const path=join(out,'rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);
  return{nativeTicks:32,actors:32,drawables:1153,allPayloadsEqual:true,unchangedEntriesOmitted:4096,convertedBefore:4096,convertedAfter:0,controllerPacketsCurrent:true,rows:path};
 }},
 {id:'changed-playback-transform-visibility-and-layer-still-invalidate-exactly',run(){
  const {scene,world,resources,rendering}=captured,mesh=world.objectIds().find(id=>world.componentTypes(id).some(c=>c.type==='render:animation'));
  const bindingKey=world.componentTypes(mesh).find(c=>c.type==='render:animation').key,binding=world.observe([bindingKey]).components[0].component.value,clockKey={object:binding.clockObject,component:binding.clockComponent};
  let changed=0;
  for(const mutate of [c=>c.positionTick+=.125,c=>c.anchorTick++,c=>c.playing=!c.playing,c=>c.loop=!c.loop,c=>c.speedNumerator=2,c=>c.speedDenominator=2,c=>c.simulationTicksPerSecond=61,c=>c.clipId='clip:changed',c=>c.animationId='animation:changed',c=>c.instanceId='animation-instance:changed']){
   const [old,now]=parts(scene,world,resources,rendering),prior=snapshot(now);
   const altered=view(world,{observe:keys=>{const result=world.observe(keys);return{...result,components:result.components.map(row=>{if(row.key.object!==clockKey.object||row.key.component!==clockKey.component)return row;const next=structuredClone(row);mutate(next.component.value);return next;})};}});
   const changes={objects:[],components:[{key:clockKey,type:'animation:clock'}]};old.update(altered,changes);now.update(altered,changes);assert.equal(now.error,undefined);assert.deepEqual(snapshot(now),snapshot(old));assert.notEqual(snapshot(now).drawables,prior.drawables);changed++;
  }
  for(const mutate of [s=>s.matrix3d[9]+=1,s=>s.metadata.effective.visible=false,s=>s.metadata.local.order++]){
   const [old,now]=parts(scene,world,resources,rendering),prior=snapshot(now),altered=view(world,{objectPresentation:id=>{const state=world.objectPresentation(id);if(id!==mesh)return state;const next=structuredClone(state);mutate(next);return next;}}),changes={objects:[],components:[],objectStates:[mesh]};
   old.update(altered,changes);now.update(altered,changes);assert.equal(now.error,undefined);assert.deepEqual(snapshot(now),snapshot(old));assert.notEqual(snapshot(now).drawables,prior.drawables);changed++;
  }
  return{changedCases:changed,fullOriginalValues:true};
 }},
 {id:'invalid-current-clocks-and-transforms-retain-original-failure-and-recovery',run(){
  const {scene,world,resources,rendering}=captured,mesh=world.objectIds().find(id=>world.componentTypes(id).some(c=>c.type==='render:animation'));
  const b=world.observe([world.componentTypes(mesh).find(c=>c.type==='render:animation').key]).components[0].component.value,clockKey={object:b.clockObject,component:b.clockComponent};let rejected=0;
  for(const mutate of [r=>r.component=null,r=>r.component.enabled=false,r=>r.component.value.positionTick=NaN,r=>r.component.value.speedDenominator=0,r=>r.component.value.schemaVersion='invalid']){
   const [old,now]=parts(scene,world,resources,rendering),altered=view(world,{observe:keys=>{const result=world.observe(keys);return{...result,components:result.components.map(row=>{if(row.key.object!==clockKey.object||row.key.component!==clockKey.component)return row;const next=structuredClone(row);mutate(next);return next;})};}}),changes={objects:[],components:[{key:clockKey,type:'animation:clock'}]};
   old.update(altered,changes);now.update(altered,changes);assert(now.error);assert.deepEqual(now.error,old.error);assert.equal(snapshot(now),undefined);old.update(world,changes);now.update(world,changes);assert.equal(now.error,undefined);assert.deepEqual(snapshot(now),snapshot(old));assert.notEqual(now.recreate(world).snapshot('session:projection-check',1,0,32).payload.drawables,snapshot(now).drawables);rejected++;
  }
  const [old,now]=parts(scene,world,resources,rendering),altered=view(world,{objectPresentation:id=>{const state=world.objectPresentation(id);if(id!==mesh)return state;const next=structuredClone(state);next.matrix3d[0]=NaN;return next;}}),changes={objects:[],components:[],objectStates:[mesh]};old.update(altered,changes);now.update(altered,changes);assert(now.error);assert.deepEqual(now.error,old.error);rejected++;
  return{rejected,recoveryMatches:true,recreatedGenerationOwnsNewParts:true};
 }},
],[...Object.keys(deps.metafile.inputs),contract,spec.before,frozen.snapshot,probePath,executable,...readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))],()=>files);
