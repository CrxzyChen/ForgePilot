// Exercise ordinary process termination against overlapping status reads.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativePreviewService} from '../../studio/workspace/native-preview-service.ts';
import {hashFile} from '../engine/evidence.ts';
const prepared=JSON.parse(readFileSync(process.argv[2],'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/preview-terminal-race-'));
const files=['studio/workspace/native-preview-service.ts','studio/runtime-host/adapters/native-game-host-client.ts',import.meta.filename,'target/release/ai-game-player.exe'];
const report={identity:'native-preview-terminal-race/1',status:'RUNNING',hashes:Object.fromEntries(files.map(p=>[resolve(p),hashFile(p)])),cases:[],scope:'High-frequency status contention at finite window close; lifecycle diagnostic, not performance.'};
try {
 for(let i=0;i<12;i++){
  const directory=join(out,String(i));mkdirSync(directory);
  const service=new NativePreviewService({projectRoot:prepared.project,executable:resolve('target/release/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),observation:{version:'native-game-host-observation/1',frames:12,directory}});
  try {
   await service.execute('player.preview.start',{});
   let current=service.snapshot(),reads=0;
   const until=performance.now()+15000;
   while(!current.processRetired&&performance.now()<until){current=await service.execute('player.preview.status',{});reads++;await delay(1);}
   const capture=join(directory,current.owner.replace(':','-')+'.json');
   const observation=JSON.parse(readFileSync(capture,'utf8'));
   const released=current.terminal&&['workerReleased','audioReleased','rendererReleased','windowReleased'].every(k=>current.terminal[k]===true);
   const row={index:i,reads,terminal:current,capture,sha256:hashFile(capture),frames:observation.framesPresented,failure:observation.failure,status:current.processRetired&&current.status==='stopped'&&!current.error&&!current.forced&&released&&observation.framesPresented===12&&observation.failure===null?'PASS':'FAIL'};
   report.cases.push(row);writeFileSync(join(out,'progress.json'),JSON.stringify(report,null,2));
   console.log(JSON.stringify(row));
   if(row.status!=='PASS')break;
  } finally {await service.dispose();}
 }
 for(const [p,h]of Object.entries(report.hashes))assert.equal(hashFile(p),h,p);
 report.status=report.cases.length===12&&report.cases.every(c=>c.status==='PASS')?'PASS_DIAGNOSTIC_WINDOWS':'FAIL_REPRODUCED_TERMINAL_STATE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);}
finally {writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,error:report.error}));}
if(!report.status.startsWith('PASS'))process.exitCode=1;
