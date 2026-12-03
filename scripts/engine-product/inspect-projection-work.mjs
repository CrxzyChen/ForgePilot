import assert from 'node:assert/strict';
import {Session} from 'node:inspector/promises';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8')),preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-OArjdj/prepared.json'),p=read(preparedPath),executable=resolve('target/release/game-runtime.exe');
for(const[path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h);
const receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json');assert.equal(hashFile(executable),read(receipt).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/projection-work-')),files=[],rows=[];let current;
const factories=Object.fromEntries(Object.entries(sessionProjectionFactories).map(([name,create])=>[name,(...args)=>{
 const port=create(...args),method=['preparedWorld','transferredWorld'].includes(name)?'applyTransferredRecords':'update',original=port[method];
 if(original)port[method]=function(...values){const start=performance.now();try{return original.apply(this,values);}finally{if(current)current[name]=(current[name]??0)+performance.now()-start;}};
 return port;
}]));
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','projection-work','HEADLESS_PROJECTION_OWNER_BREAKDOWN_NOT_WINDOW_QUALIFICATION',[
 {id:'180committed-ticks-actual-world-render-audio-ui-projection-owners',async run(){
  const session=await NativeProjectSession.open(p.project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'},factories),inspector=new Session();inspector.connect();let profiling=false;
  try{for(let tick=1;tick<=180;tick++){
   if(tick===121){await inspector.post('Profiler.enable');await inspector.post('Profiler.setSamplingInterval',{interval:100});await inspector.post('Profiler.start');profiling=true;}
   current={tick};const start=performance.now();await session.advanceForHost([[]]);current.advanceMs=performance.now()-start;assert.equal(session.tick,tick);rows.push(current);current=undefined;
  }}finally{
   if(profiling){const {profile}=await inspector.post('Profiler.stop');const path=join(out,'dynamic.cpuprofile');writeFileSync(path,JSON.stringify(profile));files.push(path);}inspector.disconnect();await session.close();
  }
  assert.equal(rows.length,180);assert(Object.values(session.transportResidency).every(v=>v===0));
  const path=join(out,'rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);return{path,ticks:180,qualification:'NOT_RUN',scope:'Headless owner wall breakdown and CPU samples; no ordinary-window speed or exclusive CPU claim.'};
 }}],[...Object.keys(deps.metafile.inputs),preparedPath,receipt,executable,...Object.keys(p.projectHashes)],()=>files);
