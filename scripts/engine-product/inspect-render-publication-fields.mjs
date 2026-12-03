import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRenderEncoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeWorkerRenderFieldEncoder} from '../../studio/presentation/native-worker-render-fields.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-OArjdj/prepared.json'),p=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h);
const executable=resolve('target/release/game-runtime.exe'),receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json');assert.equal(hashFile(executable),JSON.parse(readFileSync(receipt,'utf8')).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-publication-fields-before-')),files=[];
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','render-publication-fields-before','ACTUAL_SCENE_FIELD_REPETITION_BYTES_NOT_RUNTIME_QUALIFICATION',[
 {id:'150ticks-original-patch-versus-existing-field-representation',async run(){
  const session=await NativeProjectSession.open(p.project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'}),render=new NativeRenderEncoder(),fields=new NativeWorkerRenderFieldEncoder(),rows=[];
  try{
   for(let tick=0;tick<=150;tick++){
    if(tick)await session.advanceForHost([[]]);
    const snapshot=session.renderSnapshot(1,tick),{controller:_controller,...patch}=render.encode(snapshot.payload);
    const encoded=fields.encode(patch,{session:snapshot.sessionId,revision:snapshot.payload.controller.observation.revision,tick});
    rows.push({tick,changed:patch.drawables.changed.length,updates:encoded.updates.drawables.length,fullBytes:Buffer.byteLength(JSON.stringify(patch)),fieldBytes:Buffer.byteLength(JSON.stringify(encoded))});
   }
  }finally{await session.close();}
  const dynamic=rows.filter(r=>r.tick>=122);assert.equal(dynamic.length,29);assert(dynamic.every(r=>r.changed===128&&r.updates===128&&r.fieldBytes<r.fullBytes));
  const path=join(out,'rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);
  const counts=dynamic.reduce((n,r)=>[n[0]+r.fullBytes,n[1]+r.fieldBytes],[0,0]);
  return{path,ticks:150,scope:'JSON representation of non-controller render patches only; does not estimate Electron postMessage latency or full message bytes.',dynamicTicks:29,fullBytes:counts[0],fieldBytes:counts[1]};
 }}],[...Object.keys(deps.metafile.inputs),preparedPath,receipt,executable,...Object.keys(p.projectHashes)],()=>files);
