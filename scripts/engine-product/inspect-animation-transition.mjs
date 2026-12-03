import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {Session} from 'node:inspector/promises';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

// Read-only diagnosis of the unchanged neutral project. No qualification claim.
const preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/prepared.json');
const prepared=JSON.parse(readFileSync(preparedPath,'utf8')),executable=resolve('target/release/game-runtime.exe');
for(const [path,hash] of Object.entries(prepared.projectHashes))assert.equal(hashFile(path),hash);
const receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json');
assert.equal(hashFile(executable),JSON.parse(readFileSync(receipt,'utf8')).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-transition-'));
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'}),files=[];
await runEngineGate('N08','engine-product-development/1','animation-transition','HEADLESS_CHANGED_PAYLOAD_DIAGNOSIS_NOT_PERFORMANCE_QUALIFICATION',[
 {id:'unchanged-32actor-scene-through-150-ordered-ticks',async run(){
  const session=await NativeProjectSession.open(prepared.project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true});
  const inspector=new Session();inspector.connect();let previous=session.renderSnapshot(1,0).payload;const samples=[];let profiling=false;
  try{
   for(let tick=1;tick<=150;tick++){
    if(tick===100){await inspector.post('Profiler.enable');await inspector.post('Profiler.setSamplingInterval',{interval:100});await inspector.post('Profiler.start');profiling=true;}
    const before=session.transportWork,start=performance.now();await session.advanceForHost([[]]);const advanceMs=performance.now()-start,payload=session.renderSnapshot(1,tick).payload;
    const row={tick,advanceMs,bytes:session.transportWork.receivedBytes-before.receivedBytes,kinds:{}};
    assert.equal(session.tick,tick);assert.equal(session.transportWork.dispatchedRequests-before.dispatchedRequests,1);
    for(const kind of ['cameras','drawables','lights','resources']){
     const old=new Map(previous[kind].map(v=>[v.id,v])),fields={},examples={};let changed=0;
     for(const entry of payload[kind])if(entry!==old.get(entry.id)){
      changed++;for(const key of Object.keys(entry))if(!Object.is(entry[key],old.get(entry.id)?.[key])){
       fields[key]=(fields[key]??0)+1;
       if(!examples[key])examples[key]={id:entry.id,before:old.get(entry.id)?.[key],after:entry[key]};
      }
     }
     row.kinds[kind]={total:payload[kind].length,changed,fields,...([119,120,121,122].includes(tick)?{examples}:{})};
    }
    previous=payload;samples.push(row);
   }
  }finally{
   if(profiling){const {profile}=await inspector.post('Profiler.stop');const path=join(out,'host.cpuprofile');writeFileSync(path,JSON.stringify(profile));files.push(path);}
   inspector.disconnect();await session.close();
  }
  assert.equal(samples.length,150);assert(Object.values(session.transportResidency).every(v=>v===0));
  const path=join(out,'samples.json');writeFileSync(path,JSON.stringify({scope:'Headless JavaScript session; includes diagnostic comparisons; not ordinary-window qualification.',samples},null,2));files.push(path);
  return {path,ticks:150,qualification:'NOT_RUN',selected:samples.filter(v=>[100,119,120,121,122,130,150].includes(v.tick)).map(({kinds,...v})=>({...v,kinds:Object.fromEntries(Object.entries(kinds).map(([k,{examples:_examples,...data}])=>[k,data]))}))};
 }}],[...Object.keys(deps.metafile.inputs),preparedPath,receipt,executable,...Object.keys(prepared.projectHashes)],()=>files);
