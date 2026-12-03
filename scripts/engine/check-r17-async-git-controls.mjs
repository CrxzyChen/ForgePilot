import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdirSync,mkdtempSync,writeFileSync,readFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { WorkspaceSourceControlReads } from '../../studio/workspace/source-control-reads.ts';
import { runEngineGate } from './evidence.ts';
const parent=resolve('artifacts/engine-functional/r17-async-git-controls');mkdirSync(parent,{recursive:true});const out=mkdtempSync(join(parent,'run-')),root=join(out,'repository');mkdirSync(root);
const git=args=>{const r=childProcess.spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout;};
git(['init','-q','-b','main']);writeFileSync(join(root,'untracked.txt'),'untracked');
const readers={text:path=>readFileSync(join(root,path),'utf8'),files:()=>[]};
const originalSpawn=childProcess.spawn,originalTimer=globalThis.setTimeout;
const script=join(out,'fault-child.mjs');writeFileSync(script,"const mode=process.argv[2];if(mode==='stdout'||mode==='stderr'){process[mode].write(Buffer.alloc(4*1024*1024+1));}else if(mode==='exit'){process.stderr.write('controlled failure');process.exitCode=7;}else setInterval(()=>{},1000);");
const observations=[];let mode=null,accelerate=false;
childProcess.spawn=function(executable,args,options){
 if(executable!=='git'||mode===null)return originalSpawn.call(this,executable,args,options);
 const child=originalSpawn.call(this,mode==='missing'?join(out,'missing-executable.exe'):process.execPath,mode==='missing'?[]:[script,mode],options);
 const row={mode,args,pid:child.pid,closed:false,spawned:false,at:performance.now(),env:{optionalLocks:options.env.GIT_OPTIONAL_LOCKS,interactive:options.env.GIT_TERMINAL_PROMPT},hidden:options.windowsHide};observations.push(row);
 child.once('spawn',()=>row.spawned=true);child.once('close',()=>{row.closed=true;row.closedAt=performance.now();});return child;
};syncBuiltinESMExports();
globalThis.setTimeout=function(callback,delay,...args){return originalTimer(callback,accelerate&&[5000,10000].includes(delay)?50:delay,...args);};
const wait=async check=>{const deadline=performance.now()+10000;while(!check()){assert(performance.now()<deadline);await new Promise(r=>originalTimer(r,5));}};
try{await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-async-git-controls','REAL_GIT_SEMANTICS_AND_DECLARED_PROCESS_FAULTS',[
 {id:'unborn-and-missing-head-content-are-not-git-failure',async run(){
  const owner=new AbortController(),r=new WorkspaceSourceControlReads(root,owner.signal,readers);
  const unborn=await r.read('source-control.diff',{path:'untracked.txt'});assert.deepEqual(unborn.data,{path:'untracked.txt',before:'',after:'untracked',gitStatus:'untracked',tracked:false,staged:false,unstaged:true});
  git(['add','untracked.txt']);git(['-c','user.name=Neutral fixture','-c','user.email=fixture@localhost','commit','-qm','baseline']);writeFileSync(join(root,'new.txt'),'new');
  const fresh=await r.read('source-control.diff',{path:'new.txt'});assert.equal(fresh.data.before,'');assert.equal(fresh.data.tracked,false);
  const bad=join(out,'not-a-repository');mkdirSync(bad);const n=new WorkspaceSourceControlReads(bad,owner.signal,readers);
  // Stop Git discovering the real repository containing this owned fixture.
  const ceiling=process.env.GIT_CEILING_DIRECTORIES;process.env.GIT_CEILING_DIRECTORIES=out;
  try{await assert.rejects(n.read('source-control.diff',{path:'absent.txt'}),{code:'SOURCE_CONTROL_STATUS_FAILED'});}finally{if(ceiling===undefined)delete process.env.GIT_CEILING_DIRECTORIES;else process.env.GIT_CEILING_DIRECTORIES=ceiling;}
  return {unbornEmptyBefore:true,newFileEmptyBefore:true,realGitFailureRejected:true};
 }},
 {id:'invalid-path-and-preabort-do-not-spawn',async run(){
  const owner=new AbortController(),r=new WorkspaceSourceControlReads(root,owner.signal,readers);mode='hang';const start=observations.length;
  try{await assert.rejects(r.read('source-control.diff',{path:''}),{code:'WORKSPACE_ARGUMENT_INVALID'});await assert.rejects(r.read('source-control.diff',{path:'../escape.txt'}));const abort=new AbortController();abort.abort();await assert.rejects(r.read('source-control.history',{},abort.signal),{code:'SOURCE_CONTROL_CANCELLED'});assert.equal(observations.length,start);}finally{mode=null;}
  return {processesStarted:0};
 }},
 {id:'six-live-reads-no-seventh-queue-cancel-closes-and-recovers',async run(){
  const owner=new AbortController(),r=new WorkspaceSourceControlReads(root,owner.signal,readers),start=observations.length,aborts=Array.from({length:6},()=>new AbortController());mode='hang';
  try{
   const pending=aborts.map(a=>r.read('source-control.stash.list',{},a.signal));const rejected=pending.map(p=>assert.rejects(p,{code:'SOURCE_CONTROL_CANCELLED'}));
   await wait(()=>observations.slice(start).filter(r=>r.spawned).length===6);await assert.rejects(r.read('source-control.stash.list',{}),{code:'SOURCE_CONTROL_BUSY'});assert.equal(observations.length-start,6);
   let ticks=0;const ticker=setInterval(()=>ticks++,5);await new Promise(r=>originalTimer(r,75));clearInterval(ticker);assert(ticks>=2,'event loop did not service timers while children waited');
   const canceledAt=performance.now();aborts.forEach(a=>a.abort());await Promise.all(rejected);const settledAt=performance.now();assert(observations.slice(start).every(r=>r.closed&&r.closedAt<=settledAt));assert(settledAt-canceledAt<=2000);
   mode=null;assert.deepEqual((await r.read('source-control.stash.list',{})).data,[]);return {fault:'six actual Node processes replacing trusted git spawn',live:6,queued:0,timerTicks:ticks,cancelMs:settledAt-canceledAt,capacityRecovered:true};
  }finally{aborts.forEach(a=>a.abort());mode=null;owner.abort();}
 }},
 {id:'owner-dispose-closes-before-settlement-and-rejects-late-result',async run(){
  const owner=new AbortController(),r=new WorkspaceSourceControlReads(root,owner.signal,readers),start=observations.length;mode='hang';
  try{const pending=r.read('source-control.stash.list',{}),rejected=assert.rejects(pending,{code:'WORKSPACE_CLOSED'});await wait(()=>observations[start]?.spawned);owner.abort();await rejected;assert(observations[start].closed);await assert.rejects(r.read('source-control.stash.list',{}),{code:'WORKSPACE_CLOSED'});assert.equal(observations.length,start+1);return {closed:true,noLateSuccess:true};}finally{owner.abort();mode=null;}
 }},
 {id:'timeout-overflow-start-and-exit-failures-recover-slots',async run(){
  const owner=new AbortController(),r=new WorkspaceSourceControlReads(root,owner.signal,readers),results=[];
  try{for(const [fault,code]of [['hang','SOURCE_CONTROL_TIMEOUT'],['stdout','SOURCE_CONTROL_OUTPUT_LIMIT'],['stderr','SOURCE_CONTROL_OUTPUT_LIMIT'],['missing','SOURCE_CONTROL_PROCESS_FAILED'],['exit','SOURCE_CONTROL_STASH_FAILED']]){
   mode=fault;accelerate=fault==='hang';const start=observations.length;await assert.rejects(r.read('source-control.stash.list',{}),{code});assert.equal(observations.length,start+1);assert(observations[start].closed);mode=null;accelerate=false;assert.deepEqual((await r.read('source-control.stash.list',{})).data,[]);results.push({fault,code,closed:true});
  }return {results,timeout:'trusted timer fault maps unchanged 10s limit to50ms; not elapsed production qualification',streamLimitBytes:4*1024*1024};}finally{mode=null;accelerate=false;owner.abort();}
 }},
],[process.argv[1],script,'studio/workspace/source-control-reads.ts','studio/workspace/workspace-git-status.ts','studio/compiler/project-path.ts','studio/contracts/project.ts','docs/design/R17-ASYNC-GIT-READ-CONTRACT-v1.json',process.execPath],()=>{const path=join(out,'observations.json');writeFileSync(path,JSON.stringify(observations,null,2));return[path];});}
finally{childProcess.spawn=originalSpawn;syncBuiltinESMExports();globalThis.setTimeout=originalTimer;}
