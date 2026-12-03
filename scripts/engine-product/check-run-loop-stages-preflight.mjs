import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {NativeRunLoopClient} from '../../studio/runtime-host/adapters/native-run-loop-client.ts';
import {prepareNativeSessionDefinition} from '../../studio/compiler/native-project-loader.ts';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const buildPath=resolve(process.argv[2]),built=JSON.parse(readFileSync(buildPath,'utf8'));assert.equal(built.status,'PASS');
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);assert.equal(hashFile(executable),built.binaries[executable]);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-a3Vgyb/prepared.json'),p=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[file,h]of Object.entries(p.projectHashes))assert.equal(hashFile(file),h);
const backend={imageInspectorExecutable:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const definition=prepareNativeSessionDefinition(p.project,'scripts/runtime.json','presentation-audio2-components/1',backend);
const source={...structuredClone(definition.command),seed:1801,component_observation:'presentation-audio2-components/1',observe_timing:true};
const sourceHash=source.components.find(([,c])=>c.component_type==='animation:root-state')[1].value.sourceHash;
const actors=source.animation.roots.bindings.map(b=>({instance:b.instance,sourceHash})),files=[];
await runEngineGate('N08','engine-product-development/1','run-loop-stages-preflight','ACTUAL_NATIVE_PAUSE_FLUSH_BEFORE_ANY_LONG_DIAGNOSTIC',[
 {id:'pause-emits-the-owned-process-stage-record-before-kill-retirement',async run(){
  const events=[],client=new NativeRunLoopClient({projectRoot:p.project,executable,event:e=>{events.push(e);}});
  try{
   const id=await client.request({op:'execute',request:{protocol:'native-session/6',command:source}});
   await client.request({op:'configure',advance:{protocol:'native-session/6',session:id.session,revision:id.revision,sequence:0,expected_tick:0,ticks:1,inputs:[[]]},actors});
   for(let i=0;i<4;i++){await client.request({op:'step',session:id.session,revision:id.revision});const e=events.at(-1);assert.equal(e.event,'commit');assert(e.ok);assert.equal(e.result.advance.next_tick,i+1);assert.equal(e.result.advance.failure,null);assert.equal(e.result.presentation_failure,null);client.ack(e.serial);}
   await client.request({op:'pause',session:id.session,revision:id.revision});
   const tracePath=join(dirname(buildPath),'trace-'+client.pid+'.json');assert(existsSync(tracePath),'PAUSE_TRACE_MISSING');files.push(tracePath);
   const trace=JSON.parse(readFileSync(tracePath,'utf8'));assert.equal(trace.pid,client.pid);assert.equal(trace.reason,'pause');
   for(const stage of ['admit','execution','encode','send'])assert.equal(trace.rows.filter(r=>r.stage===stage).length,4,stage);
   assert(trace.rows.every(r=>Number.isSafeInteger(r.wallNs)&&r.wallNs>=0&&Number.isSafeInteger(r.cpu100ns)&&r.cpu100ns>=0&&Number.isSafeInteger(r.cycles)&&r.cycles>=0));
   const pid=client.pid;await client.dispose();assert.throws(()=>process.kill(pid,0),/ESRCH/);
   assert.equal(trace.count,trace.rows.length);return{pid,tracePath,rows:trace.count,ticks:4,pauseFlushBeforeRetirement:true};
  }finally{await client.dispose();}
 }}
],[import.meta.filename,buildPath,executable,preparedPath,'docs/development/contracts/N08-RUN-LOOP-STAGES-PAUSE-FLUSH.json',...Object.keys(p.projectHashes)],()=>files);
