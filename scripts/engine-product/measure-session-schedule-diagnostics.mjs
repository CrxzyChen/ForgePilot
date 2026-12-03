import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {hashFile} from '../engine/evidence.ts';
const preparedPath=resolve(process.argv[2]),p=JSON.parse(readFileSync(preparedPath,'utf8'));
assert.equal(hashFile(p.runtime.path),p.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/session-schedule-diagnostics-')),root=join(out,'fixture');
cpSync(p.project,root,{recursive:true});
const rows=[],ledgers=[];
const runtime=new NativeStudioRuntime(root,p.runtime.path,value=>{
 if(value.status==='running')rows.push({tick:value.tick,durationMs:value.durationMs,codes:value.diagnostics.map(d=>d.code)});
},()=>{}, {imageInspectorExecutable:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')},()=>{},
{version:'studio-commit-collection/1',retired:value=>ledgers.push(value)});
try{
 await runtime.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
 await runtime.execute('runtime.resume',{});
 for(let i=0;i<1000&&runtime.summary().tick<181;i++){assert.equal(runtime.summary().status,'running');await delay(5);}
 assert(runtime.summary().tick>=181);await runtime.execute('runtime.pause',{});await runtime.stop();
 assert.equal(ledgers.length,1);assert.equal(ledgers[0]?.status,'COMPLETE');
 let flips=0;for(let i=1;i<rows.length;i++)if(JSON.stringify(rows[i].codes)!==JSON.stringify(rows[i-1].codes))flips++;
 const result={identity:'n08-session-schedule-diagnostics/1',status:'MEASURED',scope:'Actual ordinary native service; no renderer or input-latency qualification.',
  rows,diagnosticCountChanges:flips,warningRows:rows.filter(r=>r.codes.includes('NATIVE_ADVANCE_OVER_BUDGET')).length,
  hashes:Object.fromEntries([import.meta.filename,preparedPath,p.runtime.path,'studio/workspace/runtime-control-service.ts','studio/runtime-host/native-session-schedule.ts',
   'studio/electron/renderer/workbench-panel-runtime-source.ts'].map(f=>[resolve(f),hashFile(f)]))};
 writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({result:join(out,'result.json'),rows:rows.length,diagnosticCountChanges:flips,warningRows:result.warningRows}));
}finally{await runtime.stop();await NativeSessionHost.shutdownIdleWorkers();}
