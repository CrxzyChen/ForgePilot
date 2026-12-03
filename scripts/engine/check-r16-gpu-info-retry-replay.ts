import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { runEngineGate } from './evidence.ts';

const failPath='artifacts/engine-functional/r16-gpu-info-policy/run-d7lldT/sample-128.json';
const goodPath='artifacts/engine-functional/r16-gpu-info-policy/run-d7lldT/sample-129.json';
const helperPath='artifacts/engine-functional/r16-delayed-gpu-info/run-622irT/sample-62.json';
type Raw={exit:number;stdout:string;stderr:string};
type RecordRow={observation:number;label:string;attempts:Array<{attempt:number;stdout:string;error:string|null}>};
const failed=JSON.parse(readFileSync(failPath,'utf8')) as Raw;
const good=JSON.parse(readFileSync(goodPath,'utf8')) as Raw;
const helper=JSON.parse(readFileSync(helperPath,'utf8')) as Raw;
const base=resolve('artifacts/engine-functional/r16-gpu-info-retry');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'replay-'));
const fixture=(rows:Raw[])=>{
  let calls=0;const writes:RecordRow[][]=[];
  // eslint-disable-next-line typescript/no-implied-eval -- Execute the exact repository-owned generated probe with controlled test dependencies.
  const factory=new Function('assert','execFile','write','performance','process',ownedProcessObserverSource('REPLAY_ONLY_NOT_A_PROCESS')+'return {tree,processObservations};');
  const invoke=(_command:string,_args:string[],_options:unknown,callback:(error:(Error&{code:number})|null,stdout:string,stderr:string)=>void)=>{
    const r=rows[calls++];assert(r,'Unexpected extra read');
    callback(r.exit?Object.assign(new Error('Recorded read failed'),{code:r.exit}):null,r.stdout,r.stderr);
  };
  const observer=factory(assert,invoke,(_name:string,records:RecordRow[])=>writes.push(structuredClone(records)),performance,{pid:60660}) as {tree:(label:string)=>Promise<{rootBirth:string}>;processObservations:RecordRow[]};
  return {observer,writes,calls:()=>calls};
};
const receipts:string[]=[];
const save=(name:string,f:ReturnType<typeof fixture>)=>{
  const path=join(out,name+'.json');writeFileSync(path,JSON.stringify({calls:f.calls(),writes:f.writes,records:f.observer.processObservations,scope:'CONTROLLED_CALLBACK_REPLAY_NOT_LIVE_MEASUREMENT'},null,2));receipts.push(path);return {receipt:path};
};
await runEngineGate('R16','r16-gpu-info-retry/1','gpu-info-retry-replay','SHARED_OBSERVER_CONTROLLED_FAILURE_REPLAY',[
  {id:'successful-read-does-not-retry',async run(){const f=fixture([good]);await f.observer.tree('good');assert.equal(f.calls(),1);assert.equal(f.writes.length,1);return save('good',f);}},
  {id:'failed-owned-child-read-is-preserved-before-recovery',async run(){const f=fixture([failed,good]);await f.observer.tree('retry');assert.equal(f.calls(),2);const a=f.observer.processObservations[0]!.attempts;assert.equal(a[0]!.stdout,failed.stdout);assert(a[0]!.error);assert.equal(a[1]!.stdout,good.stdout);assert.equal(a[1]!.error,null);assert.deepEqual(f.writes[0]![0]!.attempts,[a[0]]);return save('retry',f);}},
  {id:'three-failed-reads-exhaust-without-fabricated-result',async run(){const f=fixture([failed,failed,failed]);await assert.rejects(f.observer.tree('exhaust'),/OWNED_PROCESS_OBSERVATION_UNAVAILABLE/);assert.equal(f.calls(),3);assert.equal(f.observer.processObservations[0]!.attempts.length,3);assert(f.observer.processObservations[0]!.attempts.every(a=>a.error));return save('exhaust',f);}},
  {id:'root-birth-change-is-rejected-without-retry',async run(){const value=JSON.parse(good.stdout);value.rootBirth=String(BigInt(value.rootBirth)+BigInt(1));const f=fixture([good,{...good,stdout:JSON.stringify(value)}]);await f.observer.tree('first');await assert.rejects(f.observer.tree('changed'),assert.AssertionError);assert.equal(f.calls(),2);return save('identity',f);}},
  {id:'positive-helper-in-partial-attempt-survives-later-success',async run(){
    const partial=JSON.parse(helper.stdout);partial.status='NOT_RUN';partial.rssBytes=null;partial.privateBytes=null;
    const f=fixture([{exit:1,stdout:JSON.stringify(partial),stderr:''},good]);await f.observer.tree('partial-helper');
    const first=JSON.parse(f.observer.processObservations[0]!.attempts[0]!.stdout);
    assert(first.processes.some((p:{diagnosticCommandLine?:{value:string}})=>['--type=gpu-process','--disable-gpu-sandbox','--use-gl=disabled'].every(flag=>p.diagnosticCommandLine?.value.includes(flag))));
    assert.equal(f.calls(),2);return save('partial-helper',f);
  }},
],[process.argv[1]!,'scripts/engine/owned-process-observer-source.ts','docs/testing/R16-GPU-INFO-RETRY.json',failPath,goodPath,helperPath],()=>receipts);
