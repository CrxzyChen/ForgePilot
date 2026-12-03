import assert from 'node:assert/strict';
import { NativeCommitLedger } from '../../studio/runtime-host/native-commit-ledger.ts';
import { runEngineGate } from './evidence.ts';
const identity = {session:'session:ledger',revision:'revision:ledger',tick:0};
const receipt = (start: number, count = 8) => ({session:identity.session,revision:identity.revision,
  start_tick:start,next_tick:start+count,failure:null,
  timing:{format:'native-tick-timing/1' as const,records:Array.from({length:count},(_,i)=>({tick:start+i,elapsed_ms:(start+i)/100,committed:true}))}});
const cases: Array<{id:string;run():unknown}> = [];
cases.push({id:'initial-and-detached-reports',run(){
  const l=new NativeCommitLedger(identity);assert.equal(l.frontier().committedThrough,0);assert.equal(l.frontier().status,'OPEN');
  l.record(receipt(0));const r=l.report();r.commits[0]!.tick=99;r.session='foreign';assert.equal(l.report().commits[0]!.tick,1);
  l.close();assert.equal(l.report().status,'COMPLETE');assert.equal(l.report().afterTick,8);
  return {records:8,detached:true};
}});
cases.push({id:'exact-capacity-and-overflow-preserve-prefix',run(){
  const l=new NativeCommitLedger(identity);for(let i=0;i<43200;i+=8)l.record(receipt(i));
  assert.equal(l.report().commits.length,43200);assert.equal(l.report().omitted,0);assert.equal(l.frontier().status,'OPEN');
  l.record(receipt(43200));l.close();const r=l.report();assert.equal(r.status,'TRUNCATED');assert.equal(r.omitted,8);
  assert.equal(r.afterTick,43208);assert.equal(r.commits.at(-1)!.tick,43200);return {capacity:43200,omitted:8};
}});
for(const [name,change] of Object.entries({
  'gap':(r:ReturnType<typeof receipt>)=>{r.start_tick++;},
  'duplicate':(r:ReturnType<typeof receipt>)=>{r.start_tick=0;r.next_tick=8;},
  'foreign-session':(r:ReturnType<typeof receipt>)=>{r.session='session:other';},
  'foreign-revision':(r:ReturnType<typeof receipt>)=>{r.revision='revision:other';},
  'missing-record':(r:ReturnType<typeof receipt>)=>{r.timing.records.pop();},
  'nonfinite-duration':(r:ReturnType<typeof receipt>)=>{r.timing.records[0]!.elapsed_ms=NaN;},
  'negative-duration':(r:ReturnType<typeof receipt>)=>{r.timing.records[0]!.elapsed_ms=-1;},
  'wrong-commit':(r:ReturnType<typeof receipt>)=>{r.timing.records[0]!.committed=false;},
})) cases.push({id:name,run(){const l=new NativeCommitLedger(identity);l.record(receipt(0));const r=receipt(8);change(r);l.record(r);l.close();assert.equal(l.report().status,'INVALID');assert.equal(l.report().commits.length,8);assert.equal(l.frontier().committedThrough,8);return {invalid:true,preserved:8};}});
cases.push({id:'partial-commit-then-failed-tick',run(){
  const l=new NativeCommitLedger(identity),r=receipt(0,3);l.record({...r,failure:{code:'FAILED',detail:'controlled'},timing:{...r.timing,records:[...r.timing.records,{tick:3,elapsed_ms:9,committed:false}]}});
  l.close();assert.equal(l.report().status,'INVALID');assert.equal(l.report().failure,'NATIVE_TICK_FAILED');assert.equal(l.report().commits.length,3);assert.equal(l.report().afterTick,3);return {committed:3,failedNotRecorded:true};
}});
cases.push({id:'restore-and-failure-sticky',run(){const l=new NativeCommitLedger(identity);l.record(receipt(0));l.invalidate('WORLD_RESTORED');l.invalidate('ADVANCE_FAILED');l.record(receipt(8));l.close();assert.equal(l.report().failure,'WORLD_RESTORED');assert.equal(l.report().commits.length,8);return {invalid:true};}});
cases.push({id:'record-after-close-invalid',run(){const l=new NativeCommitLedger(identity);l.close();l.record(receipt(0));assert.equal(l.report().status,'INVALID');assert.equal(l.report().commits.length,0);return {invalid:true};}});
await runEngineGate('R18','r18-engine-qualification/1','studio-commit-ledger-controls','CONTROLLED_COLLECTOR_NOT_QUALIFICATION',cases,[process.argv[1]!, 'docs/testing/R18-STUDIO-COMMIT-LEDGER-v1.json','studio/runtime-host/native-commit-ledger.ts','studio/contracts/native-commit-ledger.ts','studio/runtime-host/native-tick-timing.ts']);
