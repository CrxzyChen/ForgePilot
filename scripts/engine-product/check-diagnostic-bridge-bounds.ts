import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {dispatchPlayerDiagnostic} from '../../studio/electron/player-diagnostic-bridge.ts';

mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-product/N02/diagnostic-bridge-'));
const cases:{id:string;status:string;error?:string}[]=[];
const root=resolve('.');
const held=()=>{let release!:(v:unknown)=>void;const promise=new Promise<unknown>(r=>{release=r;});return{promise,release};};
const call=(owner:Parameters<typeof dispatchPlayerDiagnostic>[0],command='read',input:unknown={},current=()=>true)=>dispatchPlayerDiagnostic(owner,root,root,'player.diagnostics.'+command,input,current);
async function check(id:string,fn:()=>Promise<void>){try{await fn();cases.push({id,status:'PASS'});}catch(error){cases.push({id,status:'FAIL',error:String(error)});}}
await check('one-operation-per-owner-stop-and-status-independent-no-queue',async()=>{
  const op=held(),stop=held(),status=held();const calls:string[]=[];
  const owner={executeNativeLive:async(c:string)=>{calls.push(c);return c.endsWith('.stop')?stop.promise:c.endsWith('.status')?status.promise:op.promise;}};
  const first=call(owner),closing=call(owner,'stop'),reading=call(owner,'status');
  try{
    const attempts=Array.from({length:100},()=>call(owner).then(()=> 'unexpected-success',e=>e.code));
    await new Promise<void>(r=>setImmediate(r));
    assert.equal(calls.length,3);
    const rejected=await Promise.all(attempts);assert(rejected.every(c=>c==='PLAYER_DIAGNOSTIC_BRIDGE_BUSY'));
    await assert.rejects(call(owner,'stop'),{code:'PLAYER_DIAGNOSTIC_BRIDGE_BUSY'});
    await assert.rejects(call(owner,'status'),{code:'PLAYER_DIAGNOSTIC_BRIDGE_BUSY'});
  }finally{op.release({});stop.release({});status.release({});await Promise.all([first,closing,reading]);}
});
await check('failure-release-workspace-and-byte-admission-preserved',async()=>{
  let count=0;const owner={executeNativeLive:()=>{count++;throw Error('sync-failure');}};
  await assert.rejects(call(owner),/sync-failure/);await assert.rejects(call(owner),/sync-failure/);assert.equal(count,2);
  await assert.rejects(call(owner,'read',{},()=>false),{code:'WORKSPACE_CHANGED'});
  await assert.rejects(call(owner,'read',{blob:'x'.repeat(9000)}),{code:'PLAYER_DIAGNOSTIC_RETURN_LIMIT'});assert.equal(count,2);
  const big={executeNativeLive:async()=>({blob:'x'.repeat(1048576)})};await assert.rejects(call(big),{code:'PLAYER_DIAGNOSTIC_RETURN_LIMIT'});
  let current=true;const wait=held();const late={executeNativeLive:async()=>wait.promise};const old=call(late,'read',{},()=>current);current=false;wait.release({});await assert.rejects(old,{code:'WORKSPACE_CHANGED'});
  assert.deepEqual(await call({executeNativeLive:async()=>({newOwner:true})}),{newOwner:true});
});
// The failing baseline lacks admission bounds. Do not hang it for a timeout
// that it cannot enforce; the corrected source must exercise the real deadline.
if(cases.every(c=>c.status==='PASS'))await check('real-75-second-timeout-retains-slot-until-underlying-completion',async()=>{
  const wait=held();let calls=0;const owner={executeNativeLive:async()=>{calls++;return wait.promise;}};
  const started=performance.now();await assert.rejects(call(owner),{code:'PLAYER_DIAGNOSTIC_BRIDGE_TIMEOUT'});
  assert(performance.now()-started>=75000);await assert.rejects(call(owner),{code:'PLAYER_DIAGNOSTIC_BRIDGE_BUSY'});assert.equal(calls,1);
  wait.release({late:true});await new Promise<void>(r=>setImmediate(r));assert.deepEqual(await call(owner),{late:true});assert.equal(calls,2);
});
const files=[import.meta.filename,'studio/electron/player-diagnostic-bridge.ts','docs/development/contracts/N02-DIAGNOSTIC-BRIDGE-BOUNDS.md'];
const report={status:cases.every(c=>c.status==='PASS')&&cases.length===3?'PASS':'FAIL',cases,hashes:Object.fromEntries(files.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')])),scope:'Production bridge with controlled blocked owner; real monotonic timer. Ordinary Electron/Player service verified separately.'};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,...report,hashes:undefined}));assert.equal(report.status,'PASS');
