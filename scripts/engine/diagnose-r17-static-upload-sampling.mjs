import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {hashFile} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

// Fixed diagnostic design: do not retry until a nonempty sample arrives.
const root=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v10/run-0SvQyK/sprite-0/human-service');
const out=mkdtempSync(resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v10/sampling-diagnostic-'));
const record={identity:'r17-static-upload-sampling-diagnostic/1',scope:'DIAGNOSTIC_NOT_ACCEPTANCE',root,design:[25,0,0,25],readsPerBlock:64,rows:[],hashes:{}};
const bundle=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
for(const p of new Set([...Object.keys(bundle.metafile.inputs),...walk(root).filter(p=>!p.split(/[\\/]/u).includes('.aigame')),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe',process.execPath]))record.hashes[p]=hashFile(p);
const raw=join(out,'result.json'),flush=()=>writeFileSync(raw,JSON.stringify(record,null,2)+'\n');flush();
for(const intervalMs of record.design){
 const row={intervalMs,samples:[],timings:[],status:'RUNNING'};record.rows.push(row);
 const service=new PlayerDiagnosticService({projectRoot:root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 let state;
 try{
  state=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/10'});row.start=state;
  row.before=await service.execute('player.diagnostics.renderer',{sessionId:state.sessionId});
  for(let i=0;i<64;i++){
   const start=performance.now();
   const result=await service.execute('player.diagnostics.static-uploads',{sessionId:state.sessionId});
   const received=performance.now();row.samples.push(result);
   assert.equal(result.sample.status,'STATIC_UPLOADS_OBSERVED');
   row.timings.push({start,received,requestMs:received-start,flushMs:null});
   const flushStart=performance.now();flush();row.timings.at(-1).flushMs=performance.now()-flushStart;
   if(intervalMs)await new Promise(r=>setTimeout(r,intervalMs));
  }
  row.after=await service.execute('player.diagnostics.renderer',{sessionId:state.sessionId});
  row.decode=await service.execute('player.diagnostics.read',{sessionId:state.sessionId});
  row.close=await service.execute('player.diagnostics.stop',{sessionId:state.sessionId});
  assert(row.close.graceful&&!row.close.forced&&row.close.closeWitness.teardownComplete);
  row.status='DIAGNOSTIC_COMPLETE';
 }catch(error){row.status='FAIL';row.error=String(error.stack??error);}
 finally{if(state)row.cleanup=await service.execute('player.diagnostics.stop',{sessionId:state.sessionId,mode:'force'});service.dispose();flush();}
}
for(const[p,h]of Object.entries(record.hashes))assert.equal(hashFile(p),h,p);
record.status=record.rows.every(r=>r.status==='DIAGNOSTIC_COMPLETE')?'DIAGNOSTIC_COMPLETE':'FAIL';flush();
console.log(JSON.stringify({path:raw,status:record.status,rows:record.rows.map(r=>({intervalMs:r.intervalMs,reads:r.samples.length,events:r.samples.reduce((n,s)=>n+s.sample.data.events.length,0),attempts:r.samples.map(s=>s.sample.data.context.renderAttempt),before:r.before?.sample.data.staticWork,after:r.after?.sample.data.staticWork}))}));
