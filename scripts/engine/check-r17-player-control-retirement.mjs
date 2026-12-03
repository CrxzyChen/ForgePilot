import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {EventEmitter} from 'node:events';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {readJson,hashFile,runEngineGate} from './evidence.ts';
const fixturePath='artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json',fixture=readJson(fixturePath),source=fixture.cases[0];
const base=resolve('artifacts/engine-functional/r17-player-control-retirement');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[];
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const inputs=new Set([process.argv[1],fixturePath,process.execPath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v2.json','target/debug/ai-game-player.exe']);
for(const e of readdirSync(source.root,{recursive:true,withFileTypes:true}))if(e.isFile()){const p=join(e.parentPath,e.name);assert.equal(hashFile(p),fixture.hashes[p]);inputs.add(p);}
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
const wait=async f=>{const until=performance.now()+15000;while(!f()){assert(performance.now()<until);await new Promise(r=>setTimeout(r,10));}};
const cases=['witness-exit0','witness-exit1','witness-signal','exit0-no-witness','witness-timeout-retry','dispose-failed-close-force'].map(mode=>({id:mode,async run(){
 const service=new PlayerDiagnosticService({projectRoot:source.root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 // Only main-thread spawn is replaced; package compilation/validation remains real in its Worker.
 // These are controlled host retirement states, not additional real window evidence.
 const original=childProcess.spawn;let child,witnessSent=false;
 const close=(code,signal=null)=>{child.exitCode=code;child.signalCode=signal;child.emit('close',code,signal);};
 childProcess.spawn=()=>{child=new EventEmitter();child.stdin=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.exitCode=null;child.signalCode=null;child.writes=[];child.kills=0;child.stdin.end=()=>{};child.kill=()=>{child.kills++;setImmediate(()=>close(null,'SIGTERM'));return true;};child.stdin.write=frame=>{const request=JSON.parse(frame);child.writes.push(request);setImmediate(()=>{if(mode==='exit0-no-witness'){close(0);return;}const reply={...structuredClone(source.close),requestId:request.requestId};if(mode==='dispose-failed-close-force')Object.assign(reply,{status:'FAILED',data:null,error:{code:'PLAYER_CONTROL_TEARDOWN_INCOMPLETE'}});child.stdout.emit('data',Buffer.from(JSON.stringify(reply)+'\n'));witnessSent=reply.status==='CLOSED';if(!['witness-timeout-retry','dispose-failed-close-force'].includes(mode))setImmediate(()=>close(mode==='witness-exit1'?1:mode==='witness-signal'?null:0,mode==='witness-signal'?'SIGTERM':null));});return true;};setImmediate(()=>child.stdout.emit('data',Buffer.from(JSON.stringify(source.attached)+'\n')));return child;};syncBuiltinESMExports();
 const row={id:mode,status:'FAIL',controlledProcess:true};rows.push(row);
 try{row.start=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/2'});
  if(mode==='dispose-failed-close-force'){service.dispose();await wait(()=>service.status().state==='CLOSED');row.final=service.status();assert.equal(row.final.forced,true);assert.equal(row.final.disposalFallback,true);assert.equal(row.final.graceful,false);assert.equal(child.kills,1);}
  else if(mode==='witness-timeout-retry'){await assert.rejects(service.execute('player.diagnostics.stop',{sessionId:row.start.sessionId}),{code:'PLAYER_DIAGNOSTIC_STOP_PENDING'});row.pending=service.status();assert.equal(row.pending.state,'STOPPING');assert.equal(row.pending.graceful,false);assert(witnessSent);assert.equal(child.writes.length,1);const retry=service.execute('player.diagnostics.stop',{sessionId:row.start.sessionId});close(0);row.final=await retry;assert.equal(child.writes.length,1);assert.equal(row.final.graceful,true);}
  else{const stopped=service.execute('player.diagnostics.stop',{sessionId:row.start.sessionId});if(mode==='witness-exit0')row.final=await stopped;else{await assert.rejects(stopped);await wait(()=>service.status().state==='CLOSED');row.final=service.status();}assert.equal(row.final.graceful,mode==='witness-exit0');assert.equal(row.final.forced,false);assert.equal(child.kills,0);}
  if(row.final.closeWitness){row.final.closeWitness.teardownComplete=false;assert.equal(service.status().closeWitness.teardownComplete,true);row.final=service.status();row.returnedWitnessIsolated=true;}row.writes=child.writes;row.kills=child.kills;row.status='PASS';return{controlledProcess:true,graceful:row.final.graceful,forced:row.final.forced,exitCode:row.final.exitCode,witness:row.final.closeWitness};
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)close(null,'SIGTERM');service.dispose();await wait(()=>service.status().state==='CLOSED');childProcess.spawn=original;syncBuiltinESMExports();flush();}
}}));
await runEngineGate('R17','r17-studio-ai-delivery/1','player-control-retirement','BASELINE',cases,[...inputs],()=>[raw]);
