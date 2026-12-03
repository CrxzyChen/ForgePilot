import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setImmediate as immediate } from 'node:timers/promises';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync('artifacts/engine-product/N02/decoder-retirement-');
const root=resolve(out,'project');
cpSync('artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',root,{recursive:true});
const runtime=new NativeStudioRuntime(root,resolve('target/debug/game-runtime.exe'),()=>{});
const deferred=()=>{let resolve!:()=>void;return {promise:new Promise<void>(yes=>{resolve=yes}),release:()=>resolve()}};
const spawned=deferred(),closed=deferred();
const original=cp.spawn;
let releaseClose:(()=>void)|undefined;
let heldClose=false,stopped=false;
let pending:Promise<unknown>|undefined,stopping:Promise<unknown>|undefined;
const cases:{name:string;status:string;detail?:string}[]=[];
try {
  await runtime.execute('runtime.start',{continuous:false});
  cp.spawn=((...args:Parameters<typeof cp.spawn>)=>{
    const child=Reflect.apply(original,cp,args);
    if(Array.isArray(args[1])&&args[1].includes('--inspect-ui-image-v2-stdin')) {
      // Restore the original receiver through Reflect.apply below.
      // oxlint-disable-next-line typescript/unbound-method
      const emit=child.emit;
      child.emit=function(event:string|symbol,...values:unknown[]){
        if(event==='close') {
          heldClose=true;releaseClose=()=>{heldClose=false;Reflect.apply(emit,child,[event,...values])};closed.release();return true;
        }
        return Reflect.apply(emit,this,[event,...values]);
      };
      spawned.release();
    }
    return child;
  }) as typeof cp.spawn;
  syncBuiltinESMExports();
  pending=runtime.openUiDocument(runtime.uiDocuments().documents[0]!.id,[1280,720]).then(()=>({code:'UNEXPECTED_SUCCESS'}),(e:unknown)=>({code:(e as {code?:string}).code}));
  await spawned.promise;
  stopping=runtime.stop().then(()=>{stopped=true});
  await closed.promise;
  for(let i=0;i<20;i++)await immediate();
  // Other real hosts must have time to complete their independent OS exits;
  // otherwise a still-closing simulation host can hide a missing decoder join.
  await Promise.race([stopping,new Promise<void>(yes=>setTimeout(yes,250))]);
  const acknowledgedBeforeDecoderRetired=stopped;
  releaseClose!();await stopping;
  assert.deepEqual(await pending,{code:'NATIVE_UI_SESSION_STALE'});
  assert.equal(acknowledgedBeforeDecoderRetired,false,'Stop acknowledged while decoder close was still unconsumed');
  assert.equal(runtime.uiCurrent(),null);
  cases.push({name:'actual-decoder-close-is-included-in-runtime-stop-barrier',status:'PASS'});
} catch(error) {
  cases.push({name:'actual-decoder-close-is-included-in-runtime-stop-barrier',status:'FAIL',detail:String(error)});
} finally {
  if(heldClose)releaseClose?.();await Promise.allSettled([pending,stopping]);
  cp.spawn=original;syncBuiltinESMExports();await runtime.stop();await NativeSessionHost.shutdownIdleWorkers();
}
const paths=['studio/workspace/runtime-control-service.ts','studio/compiler/native-ui-session-source-v2.ts','studio/compiler/native-ui-images-v2.ts','studio/compiler/native-ui-image-inspection-v2.ts',import.meta.filename];
const result={status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,sourceHashes:Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))};
writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify({out,...result}));if(result.status!=='PASS')process.exitCode=1;
