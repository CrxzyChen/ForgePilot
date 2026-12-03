import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {createNativeAccessFixture} from './native-worker-current-fixture.ts';
import {equalParsedJson} from '../r10/equal-parsed-json.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate,hashFile} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-worker-release',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-worker-release/run-'));
const files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
const options={observe:true,componentObservation:'presentation-components/1' as const};
function fixture(name:string){const root=join(out,name);createNativeAccessFixture(root);
 files.push(...readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return root;}
function absent(pid:number|undefined){assert(pid);assert.throws(()=>process.kill(pid,0),(e:any)=>e.code==='ESRCH');}
const currentRoot=fixture('current');
try { await runEngineGate('R15','r15-render-animation/1','studio-execution-worker-release','ACTUAL_NATIVE_CLOSE_POLICY_AND_ORIGINAL_UNCHANGED_IDLE_ASSERTIONS_NOT_MEMORY_QUALIFICATION',[
 {id:'original-worker-pool-reuse-key-eviction-crash-shutdown-expiry-and-active-lease-assertions',run(){
  const r=spawnSync(process.execPath,['scripts/check-r10-native-worker-pool.ts'],{encoding:'utf8',timeout:20000});
  const log=join(out,'original-pool.json');writeFileSync(log,JSON.stringify({exit:r.status,stdout:r.stdout,stderr:r.stderr}));files.push(log);
  assert.equal(r.status,0,r.stdout+r.stderr);return {original:'scripts/check-r10-native-worker-pool.ts',assertions:'UNCHANGED',log};
 }},
 {id:'original-actual-host-30s-idle-deadline-active-session-checkpoint-restore-and-observed-updates-assertions',run(){
  const original='scripts/check-r10-native-worker-idle.ts',source=readFileSync(original,'utf8');
  assert.equal(source.split("resolve('target/release/game-runtime.exe')").length,2);
  const generated=source.replace(/from '(\.\.?\/[^']+)'/g,(_match,p:string)=>{
   const target=p==='./r10/native-access-fixture.ts'?resolve('scripts/engine/native-worker-current-fixture.ts'):resolve(dirname(original),p);
   return 'from '+JSON.stringify(pathToFileURL(target).href);
  }).replace("resolve('target/release/game-runtime.exe')",JSON.stringify(runtime));
  assert.equal(generated.slice(generated.indexOf('try {')),source.slice(source.indexOf('try {')));
  const entry=join(out,'original-idle-current.ts');writeFileSync(entry,generated);files.push(entry);
  const r=spawnSync(process.execPath,[entry],{encoding:'utf8',timeout:95000});
  const log=join(out,'original-idle.json');writeFileSync(log,JSON.stringify({exit:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message}));files.push(log);
  assert.equal(r.status,0,r.stdout+r.stderr);
  const match=r.stdout.match(/Idle policy integration: (.+)/);assert(match);
  const result=join(match[1]!.trim(),'result.json');files.push(result);
  const report=JSON.parse(readFileSync(result,'utf8'));assert.equal(report.status,'PASS');assert(report.retiredAfterMs>=30000);
  return {original,originalHash:hashFile(original),generated:entry,currentFixture:'game-project/9 SDK2',assertions:'UNCHANGED_ORIGINAL_TRY_FINALLY_BODY',retiredAfterMs:report.retiredAfterMs,result};
 }},
 {id:'default-retain-first-close-policy-reopen-and-explicit-retire-idempotence-child-release',async run(){
  const host=await NativeSessionHost.open(currentRoot,runtime,options);const pid=host.pid;
  try{await host.advance([[]]);const saved=await host.checkpoint();
   const closing=host.close();assert.equal(host.close('retire-compiler'),closing);await closing;absent(pid);
   assert.deepEqual(NativeSessionHost.poolResidency,{idle:1,retiring:0});
   const next=await NativeSessionHost.open(currentRoot,runtime,options);const nextPid=next.pid;
   try{await next.restore(saved);assert(equalParsedJson(await next.checkpoint(),saved));
    const retiring=next.close('retire-compiler');assert.equal(next.close(),retiring);assert.equal(next.close('retire-compiler'),retiring);
    await retiring;absent(nextPid);assert.deepEqual(NativeSessionHost.poolResidency,{idle:0,retiring:0});
   }finally{await next.close('retire-compiler');}
   return {defaultIdle:1,explicitRetireIdle:0,childGone:true,firstPolicyOwnsPromise:true};
  }finally{await host.close();}
 }},
 {id:'invalid-policy-preserves-active-session-and-pending-advance-is-rejected-before-owned-child-exit',async run(){
  const host=await NativeSessionHost.open(currentRoot,runtime,options),pid=host.pid;
  try{assert.throws(()=>host.close('unknown' as any),(e:any)=>e.code==='NATIVE_HOST_CLOSE_POLICY');
   assert.equal((await host.advance([[]])).failure,null);const tick=host.tick;
   const pending=host.advance([[]]);const rejection=assert.rejects(pending,(e:any)=>e.code==='NATIVE_LIFECYCLE_CLOSED');
   const closing=host.close('retire-compiler');assert.equal(host.close(),closing);await Promise.all([closing,rejection]);absent(pid);
   assert.deepEqual(NativeSessionHost.poolResidency,{idle:0,retiring:0});return {tickAfterInvalid:tick,pending:'REJECTED',childGone:true};
  }finally{await host.close('retire-compiler');}
 }},
 {id:'retire-owned-worker-keeps-other-live-lease-and-disposed-idle-cache',async run(){
  const first=await NativeSessionHost.open(currentRoot,runtime,options),second=await NativeSessionHost.open(currentRoot,runtime,options);
  try{const otherPid=second.pid;await first.close();assert.deepEqual(NativeSessionHost.poolResidency,{idle:1,retiring:0});
   assert.equal((await second.advance([[]])).failure,null);assert.equal(second.pid,otherPid);
   await second.close('retire-compiler');absent(otherPid);assert.deepEqual(NativeSessionHost.poolResidency,{idle:1,retiring:0});
   const reopened=await NativeSessionHost.open(currentRoot,runtime,options);try{assert.equal((await reopened.advance([[]])).failure,null);}finally{await reopened.close('retire-compiler');}
   assert.deepEqual(NativeSessionHost.poolResidency,{idle:0,retiring:0});return {otherLeaseUnaffected:true,otherIdleCacheRetained:true};
  }finally{await Promise.all([first.close(),second.close('retire-compiler')]);}
 }}
],['scripts/engine/check-r15-studio-execution-worker-release.ts','scripts/engine/native-worker-current-fixture.ts','scripts/r10/native-access-fixture.ts','scripts/r10/equal-parsed-json.ts','scripts/check-r10-native-worker-idle.ts','scripts/check-r10-native-worker-pool.ts','docs/design/R15-STUDIO-EXECUTION-WORKER-RELEASE-CONTRACT.json','docs/design/R15-STUDIO-WORKER-IDLE-CURRENT-FIXTURE-ADDENDUM.json','docs/design/R15-STUDIO-WORKER-RELEASE-TEST-LIFECYCLE-ADDENDUM.json',...nativeRuntimeEvidenceSources(),runtime],()=>files); }
finally { await NativeSessionHost.shutdownIdleWorkers(); }
