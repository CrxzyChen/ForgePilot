import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {createNativeAccessFixture} from '../r10/native-access-fixture.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const contract='docs/testing/R18-STUDIO-COMMIT-LEDGER-v1.json';
const binding='artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json';
const binary=readJson(binding).executables.find(e=>e.name==='game-runtime');assert.equal(hashFile(binary.path),binary.sha256);
const base=resolve('artifacts/engine-functional/r18-studio-commit-ledger');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),root=join(out,'project');const fixtureFiles=createNativeAccessFixture(root);
const inputs=[contract,binding,binary.path,process.argv[1],'scripts/r10/native-access-fixture.ts','studio/workspace/runtime-session-worker.ts'];
inputs.push(...fixtureFiles.map(p=>join(root,p)));
const failingRoot=join(out,'failing-project');createNativeAccessFixture(failingRoot);
const work=join(failingRoot,'scripts/work.ts');writeFileSync(work,readFileSync(work,'utf8').replace('onFixedUpdate(ctx) {','onFixedUpdate(ctx) { if(ctx.tick===4)throw Error("controlled failed Tick");'));
inputs.push(...fixtureFiles.map(p=>join(failingRoot,p)));
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
inputs.push(...Object.keys(deps.metafile.inputs));
const artifacts=[];
const put=(name,d)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(d,null,2)+'\n');artifacts.push(p);return p;};
try {
await runEngineGate('R18','r18-engine-qualification/1','studio-commit-ledger',process.argv.includes('--baseline')?'BASELINE':'STUDIO_WORKER_LEDGER_NOT_FRAME_QUALIFICATION',[
  {id:'native-timing-to-continuous-ledger',async run(){
    const host=await NativeSessionHost.open(root,binary.path,{observe:true,collectCommitLedger:true});
    const row={receipts:[],frontiers:[]};
    try {
      for(let i=0;i<4;i++) {
        row.receipts.push(await host.advanceSummary(Array.from({length:8},()=>[])));
        row.frontiers.push(typeof host.commitFrontier==='function'?await host.commitFrontier():null);
      }
      assert.equal(row.receipts.at(-1).next_tick,32);
      assert(row.receipts.every(r=>r.failure===null&&r.timing.records.length===8));
      await host.close('retire-compiler');row.closed=true;row.ledger=host.commitLedger??null;
      assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
      assert(row.ledger,'MISSING_STUDIO_CONTINUOUS_LEDGER:32 native committed timings received, no final ledger');
      assert.equal(row.ledger.status,'COMPLETE');assert.equal(row.ledger.closed,true);
      assert.equal(row.ledger.beforeTick,0);assert.equal(row.ledger.afterTick,32);
      assert.equal(row.ledger.session,row.receipts[0].session);assert.equal(row.ledger.revision,row.receipts[0].revision);
      assert.deepEqual(row.ledger.commits,row.receipts.flatMap(r=>r.timing.records.map(t=>({tick:t.tick+1,simulationMs:t.elapsed_ms}))));
      assert.deepEqual(row.frontiers.map(f=>f.committedThrough),[8,16,24,32]);
      const copy=host.commitLedger;copy.commits[0].simulationMs=999;assert.notDeepEqual(copy,host.commitLedger);
      return {receipt:put('selected',row),commits:32,frontiers:4,closed:true};
    } finally {await host.close('retire-compiler');put('selected-final',row);}
  }},
  {id:'default-off-preserves-replies',async run(){
    const host=await NativeSessionHost.open(root,binary.path,{observe:true});
    try {const receipt=await host.advanceSummary([[]]);assert.equal(receipt.timing,undefined);assert.equal(host.commitLedger,undefined);await host.close();assert.equal(host.commitLedger,undefined);return {receipt:put('default',{receipt,closed:true}),noTiming:true,noLedger:true};}
    finally {await host.close();}
  }},
  {id:'restored-world-invalidates-ledger',async run(){
    const host=await NativeSessionHost.open(root,binary.path,{observe:true,collectCommitLedger:true});
    try {await host.advanceSummary(Array.from({length:8},()=>[]));await host.restore(await host.checkpoint());await host.advanceSummary([[]]);await host.close('retire-compiler');
      const ledger=host.commitLedger;assert.equal(ledger.status,'INVALID');assert.equal(ledger.failure,'WORLD_RESTORED');assert.equal(ledger.commits.length,8);
      return {receipt:put('restored',ledger),closed:true};
    }finally{await host.close('retire-compiler');}
  }},
  {id:'failed-native-tick-preserves-successful-prefix',async run(){
    const host=await NativeSessionHost.open(failingRoot,binary.path,{observe:true,collectCommitLedger:true});
    try {const receipt=await host.advanceSummary(Array.from({length:8},()=>[]));assert(receipt.failure);assert.equal(receipt.next_tick,4);await host.close('retire-compiler');
      const ledger=host.commitLedger;assert.equal(ledger.status,'INVALID');assert.equal(ledger.failure,'NATIVE_TICK_FAILED');assert.equal(ledger.commits.length,4);
      return {receipt:put('failed',{receipt,ledger}),closed:true};
    }finally{await host.close('retire-compiler');}
  }},
  {id:'pooled-worker-starts-fresh-ledger',async run(){
    const rows=[];
    for(let i=0;i<2;i++){
      const host=await NativeSessionHost.open(root,binary.path,{observe:true,collectCommitLedger:true});
      try {await host.advanceSummary([[]]);await host.close();const ledger=host.commitLedger;assert.equal(ledger.status,'COMPLETE');assert.equal(ledger.beforeTick,0);assert.equal(ledger.commits.length,1);rows.push(ledger);}
      finally{await host.close();}
    }
    return {receipt:put('reused',rows),leases:2};
  }},
  {id:'busy-forced-retirement-does-not-fabricate-report',async run(){
    const host=await NativeSessionHost.open(root,binary.path,{observe:true,collectCommitLedger:true});
    const advancing=host.advanceSummary(Array.from({length:8},()=>[])).then(()=>({resolved:true}),e=>({code:e.code}));
    await host.close('retire-compiler');const result=await advancing;assert.equal(result.code,'NATIVE_LIFECYCLE_CLOSED');assert.equal(host.commitLedger,undefined);
    return {receipt:put('forced',{result,closed:true,ledgerAvailable:false})};
  }},
  {id:'projection-failure-retains-native-commit-prefix',async run(){
    const ports={...sessionProjectionFactories,preparedWorld(...args){
      const world=sessionProjectionFactories.preparedWorld(...args);
      world.applyTransferredRecords=()=>{throw Error('CONTROLLED_PROJECTION_FAILURE');};return world;
    }};
    const session=await NativeProjectSession.open(root,binary.path,{observe:true,collectCommitLedger:true},ports);
    try {
      await assert.rejects(session.advanceForHost(Array.from({length:8},()=>[])),/CONTROLLED_PROJECTION_FAILURE/);
      assert.equal(session.tick,0);assert.equal(session.commitFrontier().committedThrough,8);
      await assert.rejects(session.advance([[]]),{code:'NATIVE_LIFECYCLE_FAILED'});
      await session.close();const ledger=session.commitLedger;
      assert.equal(ledger.status,'INVALID');assert.equal(ledger.failure,'ADVANCE_FAILED');assert.equal(ledger.commits.length,8);
      return {receipt:put('projection-failure',ledger),nativeCommitsPreserved:8,failedSessionContinuationRejected:true};
    }finally {await session.close();}
  }}
],inputs,()=>artifacts);
}finally {await NativeSessionHost.shutdownIdleWorkers();}
console.log(JSON.stringify({raw:out}));
