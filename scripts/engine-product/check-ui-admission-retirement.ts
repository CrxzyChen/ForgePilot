import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { setImmediate as immediate } from 'node:timers/promises';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { NativeUiSessionOwnerV2 } from '../../studio/runtime-host/native-ui-session-owner-v2.ts';
mkdirSync('artifacts/engine-product/N02', {recursive:true});
const out=mkdtempSync('artifacts/engine-product/N02/ui-admission-retirement-');
const root=resolve(out,'project');
cpSync('artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',root,{recursive:true});
const runtime=new NativeStudioRuntime(root,resolve('target/debug/game-runtime.exe'),()=>{});
const cases: {name:string;status:string;detail?:string}[]=[];
// Observe actual process admission; call the original unchanged if reached.
// oxlint-disable-next-line typescript/unbound-method
const original=NativeUiSessionOwnerV2.prototype.openWithResources;
let opens=0;
NativeUiSessionOwnerV2.prototype.openWithResources=function(...args){opens++;return Reflect.apply(original,this,args);};
try {
  await runtime.execute('runtime.start',{continuous:false});
  const document=runtime.uiDocuments().documents[0]!;
  const first=runtime.openUiDocument(document.id,[1280,720]);
  const firstResult=first.then(()=>({code:'UNEXPECTED_SUCCESS'}), (e:unknown)=>({code:(e as {code:string}).code}));
  await assert.rejects(runtime.openUiDocument(document.id,[1280,720]),(e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_SESSION_BUSY');
  cases.push({name:'second-UI-open-rejected-without-queue',status:'PASS'});
  await immediate();
  await runtime.stop();
  assert.deepEqual(await firstResult,{code:'NATIVE_UI_SESSION_STALE'});
  assert.equal(opens,0,'Retired preparation reached native UI process admission');
  assert.equal(runtime.uiCurrent(),null);
  cases.push({name:'stop-during-admission-cannot-spawn-or-publish-old-UI',status:'PASS'});
} catch(error) {
  cases.push({name:'runtime-UI-admission-retirement',status:'FAIL',detail:String(error)});
} finally {
  await runtime.stop();NativeUiSessionOwnerV2.prototype.openWithResources=original;
  await NativeSessionHost.shutdownIdleWorkers();
}
const paths=['scripts/engine-product/check-ui-admission-retirement.ts','studio/workspace/runtime-control-service.ts','studio/compiler/native-ui-session-source-v2.ts','studio/compiler/native-ui-backend-v2.ts','studio/runtime-host/native-ui-session-owner-v2.ts'];
const result={version:'engine-ui-admission-scheduling/1',status:cases.length===2&&cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,opens,
  sourceHashes:Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))};
writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify({out,...result}));if(result.status!=='PASS')process.exitCode=1;
