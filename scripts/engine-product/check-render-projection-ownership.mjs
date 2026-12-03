import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {NativeRenderProjection} from '../../studio/presentation/native-render-projection.ts';
import {NativeControllerRenderProjection} from '../../studio/presentation/native-controller-render-projection.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8')),beforePath=resolve('artifacts/engine-product/N08/render-projection-before-1txnfqra/result.json'),frozen=read(beforePath).sources[0];assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-projection-check-')),files=[];
const rewrite=code=>code.replace(/(from\s+)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(frozen.source),p)).href));
const oldPath=join(out,'before.ts');writeFileSync(oldPath,rewrite(readFileSync(frozen.snapshot,'utf8')));files.push(oldPath);const Old=(await import(pathToFileURL(oldPath).href)).NativeRenderProjection;
const helper=join(out,'indices.ts');writeFileSync(helper,rewrite(readFileSync(frozen.source,'utf8'))+'\nexport {drawableOrderIndices};\n');files.push(helper);const {drawableOrderIndices}=await import(pathToFileURL(helper).href);
const preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-OArjdj/prepared.json'),p=read(preparedPath),executable=resolve('target/release/game-runtime.exe'),receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json');
assert.equal(hashFile(executable),read(receipt).binaries[executable]);for(const[path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h);
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const normalize=value=>{const result=structuredClone(value);function visit(v){if(!v||typeof v!=='object')return;for(const k of Object.keys(v))if(k==='session'||k==='sessionId')v[k]='session:comparison';else visit(v[k]);}visit(result);return result;};
function deepFrozen(v,seen=new WeakSet()){if(!v||typeof v!=='object'||seen.has(v))return;seen.add(v);assert(Object.isFrozen(v));for(const c of Object.values(v))deepFrozen(c,seen);}
let captured;
await runEngineGate('N08','engine-product-development/1','render-projection-ownership','FROZEN_450TICK_EQUALITY_ORDER_WORK_AND_INVALIDATION_NOT_QUALIFICATION',[
 {id:'actual450ticks32actors-full-state-audio-ui-render-parity-and-owned-dynamic-rows',async run(){
  const sessions=[],projections=[];const rows=[];let priorDrawables,originalChangedLists=0,originalChangedRows=0;
  try{
   for(const [side,Type]of [[0,Old],[1,NativeRenderProjection]]){
    const ports={...sessionProjectionFactories,controllerRender:(scene,world,resources,rendering,catalog,bindings,attachments)=>{
     const base=new Type(scene,world,resources,rendering);projections[side]=base;if(side===1)captured={scene,world,resources,rendering};return new NativeControllerRenderProjection(scene,world,resources,rendering,catalog,bindings,base,attachments);
    }};sessions.push(await NativeProjectSession.open(p.project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'},ports));
   }
   for(let tick=0;tick<=450;tick++){
    if(tick){const results=[];for(const side of tick%2?[0,1]:[1,0])results[side]=await sessions[side].advanceForHost([[]]);assert.deepEqual(normalize(results[0].summary),normalize(results[1].summary));}
    const snapshots=sessions.map(s=>s.renderSnapshot(1,tick));assert.deepEqual(normalize(snapshots[0]),normalize(snapshots[1]));
    assert.deepEqual(normalize(sessions[0].audioSnapshot()),normalize(sessions[1].audioSnapshot()));for(const doc of sessions[0].uiCatalog.documents)assert.deepEqual(normalize(sessions[0].uiStateSnapshot(doc.id)),normalize(sessions[1].uiStateSnapshot(doc.id)));
    if(priorDrawables!==snapshots[0].payload.drawables)originalChangedLists++;
    if(priorDrawables)originalChangedRows+=snapshots[0].payload.drawables.filter((row,i)=>row!==priorDrawables[i]).length;
    priorDrawables=snapshots[0].payload.drawables;
    if([0,121,122,241,301,331,361,421,450].includes(tick))for(const d of snapshots[1].payload.drawables)deepFrozen(d);
    rows.push({tick,work:projections[1].displayListWork});
   }
  }finally{for(const s of sessions)await s.close();}
  assert.equal(rows.length,451);assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));
  const path=join(out,'rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);
  const work=rows.at(-1).work;assert.equal(work.cachedIndices,1153);assert.equal(work.sortPasses,1);assert.equal(work.patchedDrawables,originalChangedRows);assert(originalChangedLists>work.sortPasses);
  return{path,ticks:450,completeFrames:451,allStateAudioUiEqual:true,deepFrozenControls:9,originalChangedLists,originalChangedRows,work};
 }},
 {id:'transform-visibility-order-enable-disable-dual-space-and-source-failure-recovery',run(){
  const {scene,world,resources,rendering}=captured,object=world.objectIds().find(id=>{const t=world.componentTypes(id).map(c=>c.type);return t.includes('render:mesh3d')&&t.includes('render:material')&&!t.includes('render:animation');});assert(object);
  const material=world.componentTypes(object).find(c=>c.type==='render:material'),shapeObject=world.objectIds().find(id=>world.componentTypes(id).some(c=>c.type==='render:shape2d'));
  const shapeKey=world.componentTypes(shapeObject).find(c=>c.type==='render:shape2d').key,shape=world.observe([shapeKey]).components[0].component,extra={key:{object,component:'instance:dual-shape'},type:'render:shape2d'};
  let active,comparisons=0;
  const altered=new Proxy(world,{get(target,key){
   if(key==='objectPresentation')return id=>{const r=target.objectPresentation(id);if(id===object&&active?.presentation)active.presentation(r);return r;};
   if(key==='componentTypes')return id=>{const r=target.componentTypes(id);return id===object&&active?.extra?[...r,extra]:r;};
   if(key==='observe')return keys=>{const r=target.observe(keys.filter(k=>k.component!==extra.key.component));if(active?.extra&&keys.some(k=>k.component===extra.key.component))r.components.push({key:extra.key,component:structuredClone(shape)});if(active?.material)for(const c of r.components)if(c.key.object===object&&c.key.component===material.key.component)active.material(c.component.value);return r;};
   const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
  const fresh=()=>[new Old(scene,altered,resources,rendering),new NativeRenderProjection(scene,altered,resources,rendering)],changes={objects:[],components:[],objectStates:[object]};
  const compare=(pair,c=changes)=>{for(const part of pair)part.update(altered,c);assert.deepEqual(pair[0].error,pair[1].error);const snapshots=pair.map(part=>part.snapshot('session:check',1,1,world.tick));assert.deepEqual(...snapshots);comparisons++;return snapshots[1];};
  const pair=fresh();
  for(const edit of [s=>{s.matrix3d[9]+=3;},s=>{s.matrix3d[1]=-0;},s=>{s.metadata.effective.visible=false;},s=>{s.metadata.local.order=77;},s=>{s.metadata.effective.enabled=false;},()=>{}]){active={presentation:edit};const snap=compare(pair);assert(snap);deepFrozen(snap.payload);}
  active={extra:true};assert(compare(pair,{objects:[],components:[extra]}).payload.drawables.some(d=>d.objectId===object&&d.space==='2d'));
  active={extra:true,presentation:s=>{s.matrix3d[9]+=2;s.matrix[4]+=1;}};compare(pair);active=undefined;compare(pair,{objects:[],components:[{key:extra.key,type:null}]});
  for(const bad of [{presentation:s=>s.matrix3d.fill(0)},{presentation:s=>{s.matrix3d[0]=NaN;}},{presentation:s=>{s.matrix3d[9]=Infinity;}},{material:m=>{m.roughness=NaN;}},{material:m=>{m.extra=true;}}]){
   active=undefined;const parts=fresh();active=bad;assert.equal(compare(parts,bad.material?{objects:[],components:[material]}:changes),undefined);assert(parts[1].error);
   active=undefined;assert(compare(parts,{objects:[object],components:[]}));assert.equal(parts[1].error,undefined);
  }
  const recreated=pair[1].recreate(world);assert.equal(recreated.displayListWork.sortPasses,1);assert.equal(recreated.displayListWork.patchedDrawables,0);
  return{comparisons,sourceFailures:5,failedFramesSuppressed:true,recoveryEqual:true,recreatedOwnerFresh:true,sortFallbacks:pair[1].displayListWork.sortPasses};
 }},
 {id:'bounded-index-duplicate-and-full-capacity-fallback-from-current-source',run(){
  const rows=Array.from({length:4096},(_,i)=>({id:'draw:'+i})),index=drawableOrderIndices(rows);assert.equal(index.size,4096);assert.equal(index.get('draw:4095'),4095);
  assert.equal(drawableOrderIndices([...rows,{id:'draw:4096'}]),undefined);assert.equal(drawableOrderIndices([{id:'draw:a'},{id:'draw:a'}]),undefined);assert.equal(drawableOrderIndices([]).size,0);
  return{capacity:4096,oversizeFallback:true,duplicateFallback:true,emptyValid:true,sourceExportOnlyInstrumentation:true};
 }},
],[...Object.keys(deps.metafile.inputs),beforePath,frozen.snapshot,preparedPath,receipt,executable,...Object.keys(p.projectHashes),'docs/development/contracts/N08-RENDER-PROJECTION-OWNERSHIP.json'],()=>files);
