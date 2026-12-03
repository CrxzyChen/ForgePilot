import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {NativeRunLoopSessionClient} from '../../studio/runtime-host/adapters/native-run-loop-session-client.ts';
import {runEngineGate} from '../engine/evidence.ts';

const identity={session:'session:test',revision:'test',tick:0};
const frontier=(status,extra={})=>({session:identity.session,revision:identity.revision,tick:0,sequence:0,commit_serial:0,status,queued_inputs:0,debt_ns:0,...extra});
function frame(event,result,id=0,serial=0,inputs=[]){const json=Buffer.from(JSON.stringify({version:'native-run-loop/1',event,id,serial,ok:true,result,inputs}));
  const prefix=Buffer.alloc(12);prefix.write('NBF1');prefix.writeUInt32LE(json.length,4);return Buffer.concat([prefix,json]);}
function setup(){const child=new EventEmitter(),writes=[];let kills=0;
  child.stdin=Object.assign(new EventEmitter(),{write(s){writes.push(JSON.parse(s));return true;}});
  child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{kills++;queueMicrotask(()=>child.emit('close',null,'SIGTERM'));return true;};
  const client=new NativeRunLoopSessionClient({projectRoot:'.',executable:'never-spawned.exe',transportFactory:()=>child});
  const reply=result=>child.stdout.emit('data',frame('reply',result,writes.at(-1).id));
  return{client,child,writes,reply,get kills(){return kills;}};
}
async function configure(s){const p=s.client.configure({protocol:'native-session/6',...identity,expected_tick:0,sequence:0,ticks:1,inputs:[[]]},null);
  s.reply(frontier('configured'));await p;}
async function resume(s){const p=s.client.resume(identity);s.reply(frontier('running'));await p;}
function empty(s){assert(Object.values(s.client.residency).every(v=>v===0));assert(Object.values(s.client.streamResidency).every(v=>v===0));}
await runEngineGate('N08','engine-product-development/1','run-loop-session-client','BASELINE',[
  {id:'explicit-target-and-release-ownership-survive-cancellation-without-retargeting',async run(){
    const s=setup();await configure(s);
    const p=s.client.input(identity,{action:'input:a',phase:'value',value:0},true,12);
    assert.equal(s.writes.at(-1).command.target_tick,12);assert.equal(s.writes.at(-1).command.op,'release');
    s.reply({status:'accepted',input:{token:1,tick:12}});const accepted=await p;assert.equal(accepted.release,true);
    const cancel=s.client.cancelInputs(identity);s.reply({status:'cancelled',inputs:[{token:1,tick:12}]});
    assert.deepEqual(await cancel,[accepted]);await s.client.dispose();empty(s);
    return{target:12,releaseOwnership:true,exactCancellation:true};
  }},
  {id:'explicit-target-mismatch-retires-and-invalid-target-is-never-dispatched',async run(){
    const s=setup();await configure(s);const count=s.writes.length;
    for(const target of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,null])
      await assert.rejects(s.client.input(identity,{action:'input:a',phase:'value',value:1},false,target),e=>e.code==='RUN_INPUT_TARGET');
    assert.equal(s.writes.length,count);
    const p=s.client.input(identity,{action:'input:a',phase:'value',value:1},false,12);
    s.reply({status:'accepted',input:{token:1,tick:11}});await assert.rejects(p,e=>e.code==='NATIVE_RUN_LOOP_RECEIPT');
    await s.client.closed;empty(s);return{localRejections:6,mismatchedNativeTargetRetired:true};
  }},
  {id:'native-identity-only-control-and-coalesced-pause-survive-resume-continuation',async run(){
    const s=setup();await configure(s);const pending=s.client.resume(identity);
    assert.deepEqual(s.writes.at(-1).command,{op:'resume',session:identity.session,revision:identity.revision});
    s.child.stdout.emit('data',Buffer.concat([frame('reply',frontier('running'),s.writes.at(-1).id),frame('paused',{status:'persistence',pending:[]})]));
    await pending;assert.equal(s.client.paused,true);assert.equal(await s.client.next(),undefined);
    assert.equal(s.client.pauseEvent.result.status,'persistence');await s.client.dispose();empty(s);
    return{extraTickNotSent:true,coalescedPauseRetained:true};
  }},
  {id:'malformed-control-frontier-and-input-acceptance-retire-owner',async run(){
    for(const mutate of [r=>r.extra=1,r=>r.session='stale',r=>r.commit_serial=1,r=>r.tick=-1]){
      const s=setup(),p=s.client.configure({session:identity.session,revision:identity.revision,expected_tick:0,sequence:0},null);
      const r=frontier('configured');mutate(r);s.reply(r);await assert.rejects(p,e=>e.code==='NATIVE_RUN_LOOP_RECEIPT');
      await s.client.closed;assert.equal(s.kills,1);empty(s);
    }
    const s=setup();await configure(s);const p=s.client.input(identity,{action:'input:a',phase:'value',value:1});
    s.reply({status:'accepted',input:{token:99,tick:0}});await assert.rejects(p,e=>e.code==='NATIVE_RUN_LOOP_RECEIPT');
    await s.client.closed;empty(s);return{malformedFrontiers:4,malformedInputs:1,failClosed:true};
  }},
  {id:'coalesced-input-acceptance-and-commit-retain-owned-source-and-native-target',async run(){
    const s=setup();await configure(s);await resume(s);
    const waiting=s.client.next(),input={action:'input:a',phase:'value',value:0.5},accepted=s.client.input(identity,input);input.value=9;
    s.child.stdout.emit('data',Buffer.concat([frame('reply',{status:'accepted',input:{token:1,tick:0}},s.writes.at(-1).id),
      frame('commit',{},0,1,[{token:1,tick:0}])]));
    const a=await accepted,lease=await waiting;assert.deepEqual(s.client.inputReceipts(lease),[a]);assert.equal(a.input.value,0.5);
    s.client.admitted(lease);assert.equal(s.client.streamResidency.inputs,0);s.client.flushCredit();
    assert.deepEqual(s.writes.at(-1).command,{op:'ack',through:1});await s.client.dispose();empty(s);
    return{actualTick:0,ownedInput:0.5,creditOnlyAfterAdmission:true};
  }},
  {id:'one-lease-and-mailbox-limit-include-the-active-consumer',async run(){
    const s=setup();await configure(s);await resume(s);
    s.child.stdout.emit('data',frame('commit',{},0,1));await s.client.next();
    await assert.rejects(s.client.next(),e=>e.code==='NATIVE_RUN_LOOP_BUSY');
    for(let serial=2;serial<=64;serial++)s.child.stdout.emit('data',frame('commit',{},0,serial));
    assert.equal(s.client.streamResidency.commits,64);s.child.stdout.emit('data',frame('commit',{},0,65));
    await s.client.closed;empty(s);assert.equal(s.kills,1);return{boundedIncludingLease:64,overflowRetired:true};
  }},
  {id:'peer-exit-wakes-pending-consumer-and-does-not-report-a-paused-success',async run(){
    const s=setup();await configure(s);await resume(s);const pending=s.client.next();s.child.emit('close',1,null);
    await assert.rejects(pending,e=>e.code==='RUN_CLIENT_CLOSED');await s.client.closed;empty(s);
    return{unconfirmedOutcomeRejected:true,pendingConsumerWoken:true};
  }},
],[import.meta.filename,'studio/runtime-host/adapters/native-run-loop-session-client.ts','studio/runtime-host/adapters/native-run-loop-client.ts',
  'studio/runtime-host/adapters/native-binary-pose-frame.ts','studio/runtime-host/native-json-number.ts','studio/compiler/native-prepared-request.ts',
  'docs/development/contracts/N08-RUN-LOOP-SESSION-ADMISSION.json']);
