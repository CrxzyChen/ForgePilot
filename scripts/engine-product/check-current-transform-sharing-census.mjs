import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRenderEncoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeWorkerRenderFieldEncoder} from '../../studio/presentation/native-worker-render-fields.ts';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const contractPath=resolve('docs/development/contracts/N08-CURRENT-RENDER-FIELD-CENSUS.json'),contract=JSON.parse(readFileSync(contractPath,'utf8'));
assert.equal(hashFile(contract.prepared),contract.preparedSha256);for(const[p,h]of Object.entries(contract.sourceHashes))assert.equal(hashFile(p),h,p);
const prepared=JSON.parse(readFileSync(contract.prepared,'utf8'));for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-transform-sharing-census-')),root=join(out,'fixture');cpSync(prepared.project,root,{recursive:true});
const player=Object.keys(prepared.artifactHashes).find(p=>p.endsWith('ai-game-player.exe'));assert(player);assert.equal(hashFile(player),prepared.artifactHashes[player]);const font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});const artifacts=[];
await runEngineGate('N08','engine-product-development/1','current-transform-sharing-census','ACTUAL624TICK_ADJACENT_TRANSFORM_CENSUS_NOT_PERFORMANCE',[
 {id:'current32actors600warm24changes-field-subtree-census',async run(){
  const session=await NativeProjectSession.open(root,prepared.runtime.path,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1',compilerBackend:{imageInspectorExecutable:player,uiFontPath:font}});
  const encoder=new NativeRenderEncoder(),fields=new NativeWorkerRenderFieldEncoder(),samples=[];let previous,closed=false;
  try{
   previous=session.renderSnapshot(0,0).payload;fields.encode(encoder.encode(previous),session.observe([]));
   for(let tick=1;tick<=624;tick++){
    const reply=await session.advanceForHost([[]]);assert.equal(reply.summary.failure,null);assert.equal(session.tick,tick);
    const next=session.renderSnapshot(0,0).payload,patch=encoder.encode(next);const delivery=fields.encode(patch,session.observe([]));
    if(tick>600){
     assert.equal(next.controller.observation.actors.length,32);
     const row={tick,changed:0,fields:0,identical:0,equalButNew:0,newUnequal:0,objectNodes:0,arrays:0,scalarObjects:0,numericTupleObjects:0,uniqueNumericTupleValues:0,byField:{}};
     let lastWorld,lastTransform;row.worldRows=0;row.adjacentEqualWorldAndTransform=0;
     const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
     const visited=new WeakSet(),tuples=new Set();const visit=(v,key)=>{
      if(!v||typeof v!=='object'||visited.has(v))return;visited.add(v);row.objectNodes++;if(Array.isArray(v))row.arrays++;
      const values=Object.values(v);if(values.every(x=>x===null||typeof x!=='object'))row.scalarObjects++;
      if(Array.isArray(v)&&[3,4].includes(v.length)&&v.every(x=>typeof x==='number'&&Number.isFinite(x))){row.numericTupleObjects++;tuples.add(v.length+':'+v.map(x=>Object.is(x,-0)?'-0':String(x)).join(','));}
      const metric=row.byField[key]??={newObjects:0,fields:0,equalButNew:0};metric.newObjects++;for(const child of values)visit(child,key);
     };
     for(const kind of ['cameras','drawables','lights','resources']){
      const old=new Map(previous[kind].map(v=>[v.id,v]));
      for(const entry of patch[kind].changed){row.changed++;const before=old.get(entry.id);if(!before)continue;if(kind==='drawables'&&entry.worldMatrix&&entry.transform3d){row.worldRows++;const t=entry.transform3d;if(same(lastWorld,entry.worldMatrix)&&lastTransform&&same(lastTransform.position,t.position)&&same(lastTransform.rotation,t.rotation)&&same(lastTransform.scale,t.scale))row.adjacentEqualWorldAndTransform++;lastWorld=entry.worldMatrix;lastTransform=t;}for(const[key,value]of Object.entries(entry)){
       row.fields++;const same=Object.is(value,before[key]);const equal=!same&&JSON.stringify(value)===JSON.stringify(before[key]);if(same)row.identical++;else if(equal)row.equalButNew++;else row.newUnequal++;
       const label=kind+'.'+key;const metric=row.byField[label]??={newObjects:0,fields:0,equalButNew:0};metric.fields++;if(equal)metric.equalButNew++;
      }}
      for(const update of delivery.updates[kind])for(const[key,value]of Object.entries(update.values))visit(value,kind+'.'+key);
      const actual=!('version' in delivery.delivery)?delivery.delivery:delivery.delivery.version==='native-worker-controller-layout/1'?delivery.delivery.delivery.patch:delivery.delivery.patch;
      for(const entry of actual[kind].changed)for(const[key,value]of Object.entries(entry))visit(value,kind+'.'+key);
     }
     row.uniqueNumericTupleValues=tuples.size;samples.push(row);
    }
    previous=next;
   }
  }finally{await session.close();closed=true;}
  assert.equal(samples.length,24);assert(closed);const path=join(out,'census.json');writeFileSync(path,JSON.stringify({identity:'n08-current-transform-sharing-census/1',qualification:'NOT_RUN',samples,closed},null,2));artifacts.push(path);
  return{ticks:624,warmup:600,samples:24,actors:32,closed,first:samples[0],last:samples.at(-1),path};
 }},
],[...Object.keys(deps.metafile.inputs),contractPath,contract.prepared,...Object.keys(prepared.projectHashes),prepared.runtime.path,player,font],()=>artifacts);
