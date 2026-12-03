import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as backend from '../../studio/compiler/native-ui-backend-v2.ts';
const out = (mkdirSync('artifacts/engine-product/N02', {recursive:true}), mkdtempSync('artifacts/engine-product/N02/ui-admission-'));
const paths = ['studio/compiler/native-ui-backend-v2.ts', 'studio/compiler/native-ui-session-source-v2.ts', 'studio/workspace/runtime-control-service.ts', 'scripts/engine-product/check-ui-admission-scheduling.ts', 'docs/development/contracts/N02-UI-ADMISSION-SCHEDULING.md'];
const cases: {name:string;status:string;detail?:string}[] = [];
const asyncIdentity = (backend as typeof backend & {nativeUiBackendIdentityAsyncV2?: (paths?:backend.NativeUiCompilerBackendV2, assertCurrent?:()=>void)=>Promise<string>}).nativeUiBackendIdentityAsyncV2;
const test = async(name:string, run:()=>Promise<void>)=>{try {await run();cases.push({name,status:'PASS'});}catch(e){cases.push({name,status:'FAIL',detail:String(e)});}};
await test('actual-installed-backend-full-identity-and-event-loop-progress', async()=>{
  const expected=backend.nativeUiBackendIdentityV2();
  let pulses=0; const timer=setInterval(()=>pulses++,1);
  try {
    const actual=asyncIdentity ? await asyncIdentity() : backend.nativeUiBackendIdentityV2();
    assert.equal(actual,expected); assert(pulses>0,'Installed backend hashing blocks every event-loop pulse');
  } finally {clearInterval(timer);}
});
await test('cancel-between-chunks-propagates-exact-failure',async()=>{
  assert(asyncIdentity);let checks=0;const cancelled=Error('retired epoch');
  await assert.rejects(asyncIdentity(undefined,()=>{if(++checks===4)throw cancelled;}),e=>e===cancelled);
  assert.equal(checks,4);
});
await test('missing-installed-backend-is-structured-failure',async()=>{
  assert(asyncIdentity);
  await assert.rejects(asyncIdentity({imageInspectorExecutable:resolve(out,'missing.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}), (e:unknown)=>(e as {code?:string}).code==='NATIVE_UI_BACKEND_UNAVAILABLE');
});
const result={version:'engine-ui-admission-scheduling/1',status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,sourceHashes:Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))};
writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify({out,...result}));if(result.status!=='PASS')process.exitCode=1;
