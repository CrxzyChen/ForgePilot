import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {resolve, join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeRunLoopClient} from '../../studio/runtime-host/adapters/native-run-loop-client.ts';
import {hashFile, runEngineGate} from '../engine/evidence.ts';

const buildPath = resolve(process.argv[2]), build = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(build.status, 'PASS');
for (const [p,h] of Object.entries({...build.hashes, ...build.binaries})) assert.equal(hashFile(p),h,p);
const executable = Object.keys(build.binaries).find(p => p.endsWith('game-runtime.exe')); assert(executable);
const output = mkdtempSync(resolve('artifacts/engine-product/N08/native-run-loop-cases-'));
const artifacts = [];
const open = {op:'open', input_actions:{'fixture:axis':'number','fixture:button':'boolean'},
  project_revision:'a'.repeat(64), registry:{schemaVersion:'2.0.0-alpha.1',components:[]},
  objects:[], components:[], modules:[], systems:[], seed:123, observe_timing:true};
function persist(name,value) {
  const p = join(output, `${name}.json`); writeFileSync(p, JSON.stringify(value,null,2)); artifacts.push(p);
}
async function eventually(predicate, client, timeout = 6000) {
  const start = performance.now();
  while (!predicate()) {
    if (client.failure) throw new Error(`${client.failure.message}\n${client.stderr}`);
    if (performance.now() - start > timeout) throw new Error('Run-loop condition timed out.');
    await delay(2);
  }
}
async function fixture(name, run, {source=open, autoAck=true} = {}) {
  const events = [], commands = [];
  const client = new NativeRunLoopClient({projectRoot:resolve('.'), executable, event:event => {
    assert(events.length < 1024, 'Bounded test event collector');
    events.push(event);
    // Demonstrate cumulative receipt credit; no per-Tick continuation message.
    if (autoAck && event.event === 'commit' && event.serial % 16 === 0) client.ack(event.serial);
  }});
  const command = value => {commands.push(value.op); return client.request(value);};
  const identity = await command({op:'execute', request:{protocol:'native-session/6',command:source}});
  const ids = {session:identity.session, revision:identity.revision};
  const advance = (tick=0, sequence=tick) => ({protocol:'native-session/6',...ids,sequence,expected_tick:tick,ticks:1,inputs:[[]]});
  const configure = (tick=0, sequence=tick, extra={}) => command({op:'configure',advance:{...advance(tick,sequence),...extra},actors:null});
  const control = op => command({op,...ids});
  let naturalExit;
  try {
    return await run({client, events, commands, identity, ids, command, advance, configure, control,
      close: async () => {const receipt=await control('close');naturalExit=await client.closed;assert.equal(naturalExit.code,0,client.stderr);return receipt;}});
  } finally {
    if (!naturalExit) await client.dispose();
    const exit = await client.closed;
    persist(name,{pid:client.pid,commands,events,exit,stderr:client.stderr});
    if (client.pid) assert.throws(() => process.kill(client.pid,0), /ESRCH/, 'Native process retired');
  }
}
const committed = events => events.filter(e => e.event === 'commit');
function receipt(e) {assert(e.ok,JSON.stringify(e.error));return e.result.advance ?? e.result;}
function bounds(values) {
  const sorted=[...values].sort((a,b)=>a-b);
  return {count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p95:sorted[Math.ceil(.95*sorted.length)-1],max:sorted.at(-1)};
}
async function rawFailure(name, bytes) {
  const child=spawn(executable,['--run-loop'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let stderr='',stdout=0;child.stdout.on('data',b=>{stdout+=b.length;});
  child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-65536);});child.stdin.on('error',()=>{});
  const closed=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
  const timer=setTimeout(()=>child.kill(),3000);
  if (bytes.endsWith('\n')) child.stdin.write(bytes);
  else child.stdin.end(bytes);
  const exit=await closed;clearTimeout(timer);
  assert.notEqual(exit.code,0);assert.equal(exit.signal,null);assert(stderr.includes('RUN_'),stderr);
  persist(name,{pid:child.pid,exit,stderr,stdout});
  assert.throws(()=>process.kill(child.pid,0),/ESRCH/);
  return {exit,stderr};
}
await runEngineGate('N08','engine-product-development/1','native-run-loop',
  'EXPLICIT_NATIVE_PORT_LIFECYCLE_NOT_ORDINARY_STUDIO_OR_PERFORMANCE_QUALIFICATION',[
  {id:'native-autonomous-180-ticks-with-cumulative-credit-and-no-per-tick-requests',run:()=>fixture('autonomous',async s=>{
    await s.configure();await s.control('resume');
    await eventually(()=>committed(s.events).length>=180,s.client);
    const pause=await s.control('pause');const count=committed(s.events).length;
    await delay(50);assert.equal(committed(s.events).length,count);
    const rows=committed(s.events).map(receipt);
    rows.forEach((r,i)=>{assert.equal(r.sequence,i);assert.equal(r.start_tick,i);assert.equal(r.next_tick,i+1);assert.equal(r.failure,null);});
    assert.equal(pause.tick,count);assert.deepEqual(s.commands,['execute','configure','resume','pause']);
    const ns=rows.map(r=>Number(r.timing.records[0].completed_at_ns));
    const gaps=ns.slice(1).map((n,i)=>(n-ns[i])/1e6);
    const close=await s.close();assert.equal(close.tick,count);assert.deepEqual(close.cancelled,[]);
    return {committed:count,requestOperations:s.commands,cumulativeCreditEvery:16,
      nativeGapMs:bounds(gaps),scope:'empty native fixture; no ordinary-window qualification'};
  })},
  {id:'input-enters-native-deadline-wait-and-actual-applied-tick-is-recorded',run:()=>fixture('late-input',async s=>{
    await s.configure();
    // Serial port drains this queued input immediately after resume's receipt.
    const started=s.control('resume');
    const input=s.command({op:'input',...s.ids,token:1,input:{action:'fixture:axis',phase:'value',value:0.75}});
    await started;const accepted=await input;assert.equal(accepted.input.tick,0);
    await eventually(()=>committed(s.events).length>=2,s.client);await s.control('pause');
    const e=committed(s.events).find(e=>e.inputs.some(i=>i.token===1));assert(e);
    assert.deepEqual(e.inputs,[{token:1,tick:0}]);assert.equal(receipt(e).start_tick,0);
    const checkpoint=await s.command({op:'execute',request:{protocol:'native-session/6',command:{op:'checkpoint',...s.ids}}});
    assert.equal(checkpoint.state.inputs['fixture:axis'],0.75);
    await s.close();return {accepted,applied:e.inputs,inputCheckpointValue:0.75};
  })},
  {id:'pause-step-resume-and-explicit-configured-scheduler-ownership',run:()=>fixture('pause-step',async s=>{
    await s.configure();await s.control('resume');await eventually(()=>committed(s.events).length>=4,s.client);
    const paused=await s.control('pause');await delay(35);const before=committed(s.events).length;assert.equal(before,paused.tick);
    await assert.rejects(()=>s.command({op:'execute',request:{protocol:'native-session/6',command:{op:'advance',request:s.advance(before)}}}),e=>e.code==='RUN_SCHEDULE_OWNERSHIP');
    await s.control('step');assert.equal(committed(s.events).length,before+1);await delay(35);assert.equal(committed(s.events).length,before+1);
    await s.control('resume');await eventually(()=>committed(s.events).length>=before+3,s.client);
    await s.control('pause');await s.close();
    return {pauseStable:true,manualExactlyOne:true,noSecondSchedule:true};
  })},
  {id:'stale-identities-unknown-actions-invalid-values-and-frontiers-reject-before-mutation',run:()=>fixture('invalid-requests',async s=>{
    await s.configure();
    await assert.rejects(()=>s.command({op:'resume',...s.ids,session:'session:stale'}),e=>e.code==='SDK_SESSION_IDENTITY_CONFLICT');
    await assert.rejects(()=>s.configure(1,0),e=>e.code==='SDK_TICK_CONFLICT');
    await assert.rejects(()=>s.configure(0,1),e=>e.code==='SDK_SEQUENCE_CONFLICT');
    const input=(token,action,value)=>s.command({op:'input',...s.ids,token,input:{action,phase:'value',value}});
    await assert.rejects(()=>input(1,'fixture:unknown',1),e=>e.code==='SDK_INPUT_DECLARATION');
    await assert.rejects(()=>input(1,'fixture:axis',true),e=>e.code==='SDK_INPUT_DECLARATION');
    await assert.rejects(()=>input(1,'fixture:axis',Number.MAX_SAFE_INTEGER+1),e=>e.code==='SDK_INPUT_INVALID');
    await input(1,'fixture:axis',2);
    await assert.rejects(()=>input(1,'fixture:axis',3),e=>e.code==='RUN_INPUT_TOKEN');
    await s.control('step');assert.equal(receipt(committed(s.events)[0]).next_tick,1);
    await s.close();return {negativeControls:7,validInputAppliedOnce:true};
  })},
  {id:'ordinary-mailbox-full-retains-release-reserve-and-close-cancels-every-accepted-token',run:()=>fixture('release-reserve',async s=>{
    await s.configure();
    const input=(op,token,value)=>s.command({op,...s.ids,token,input:{action:'fixture:axis',phase:'value',value}});
    for(let i=1;i<=256;i++)assert.equal((await input('input',i,1)).input.tick,0);
    await assert.rejects(()=>input('input',257,1),e=>e.code==='RUN_INPUT_CAPACITY');
    await assert.rejects(()=>input('release',257,1),e=>e.code==='RUN_RELEASE_VALUE');
    for(let i=257;i<=512;i++)assert.equal((await input('release',i,0)).input.tick,1);
    await assert.rejects(()=>s.command({op:'execute',request:{protocol:'native-session/6',command:{op:'checkpoint',...s.ids}}}),e=>e.code==='RUN_INPUTS_PENDING');
    const close=await s.close();assert.equal(close.cancelled.length,512);
    assert.deepEqual(close.cancelled.map(i=>i.token),Array.from({length:512},(_,i)=>i+1));
    assert.equal(committed(s.events).length,0);
    return {ordinary:256,reservedRelease:256,explicitCancelled:512};
  })},
  {id:'release-reserve-exhaustion-retires-without-advancing',run:()=>fixture('release-overflow',async s=>{
    await s.configure();
    for(let i=1;i<=256;i++)await s.command({op:'release',...s.ids,token:i,input:{action:'fixture:button',phase:'released',value:false}});
    await assert.rejects(()=>s.command({op:'release',...s.ids,token:257,input:{action:'fixture:button',phase:'released',value:false}}),e=>e.code==='RUN_RELEASE_CAPACITY');
    const exit=await s.client.closed;assert.notEqual(exit.code,0);assert.equal(committed(s.events).length,0);
    return {exit,reserveExhaustionFailsClosed:true};
  })},
  {id:'unacknowledged-commit-credit-stops-before-the-65th-tick',run:()=>fixture('credit-overflow',async s=>{
    await s.configure();await s.control('resume');
    const exit=await s.client.closed;assert.notEqual(exit.code,0);assert.equal(committed(s.events).length,64);
    assert.equal(receipt(committed(s.events).at(-1)).next_tick,64);assert(s.client.stderr.includes('RUN_OUTPUT_CREDIT'));
    return {exit,committed:64,noUnreceipted65thTick:true};
  },{autoAck:false})},
  {id:'paused-unacknowledged-receipts-expire-and-do-not-live-forever',run:()=>fixture('credit-timeout',async s=>{
    await s.configure();await s.control('step');assert.equal(committed(s.events).length,1);
    const exit=await s.client.closed;assert.notEqual(exit.code,0);assert(s.client.stderr.includes('RUN_CREDIT_TIMEOUT'));
    return {exit,pendingReceiptTimeoutMs:5000};
  },{autoAck:false})},
  {id:'failed-guest-requires-world-replacement-and-stale-inputs-cannot-cross-session',run:()=>fixture('failed-guest',async s=>{
    await s.configure();await s.control('resume');await eventually(()=>committed(s.events).length===1,s.client);
    assert.equal(receipt(committed(s.events)[0]).next_tick,0);assert(receipt(committed(s.events)[0]).failure);
    await assert.rejects(()=>s.control('resume'),e=>e.code==='RUN_FAILED');
    await assert.rejects(()=>s.configure(),e=>e.code==='RUN_FAILED');
    await s.control('cancel_inputs');
    await s.command({op:'execute',request:{protocol:'native-session/6',command:{op:'close',...s.ids}}});
    const replacement=await s.command({op:'execute',request:{protocol:'native-session/6',command:open}});
    assert.notEqual(replacement.session,s.identity.session);
    await assert.rejects(()=>s.control('resume'),e=>e.code==='SDK_SESSION_IDENTITY_CONFLICT');
    await s.command({op:'configure',advance:{...s.advance(),session:replacement.session,revision:replacement.revision},actors:null});
    await s.command({op:'step',session:replacement.session,revision:replacement.revision});
    assert.equal(receipt(committed(s.events).at(-1)).next_tick,1);
    await s.command({op:'close',session:replacement.session,revision:replacement.revision});
    assert.equal((await s.client.closed).code,0);
    return {failedTickNotCommitted:true,failedResumeRejected:true,replacementNewIdentity:true};
  },{source:{...open,modules:[{id:'fixture:module',source:'scripts/fail.ts',code:"exports.run={onFixedUpdate(){throw Error('expected guest failure')}};"}],
    systems:[{id:'fixture:run',module:'fixture:module',export:'run',writable:[]}]}})},
  {id:'persistence-boundary-holds-following-tick-until-explicit-disk-outcome',run:()=>fixture('persistence',async s=>{
    await s.configure(0,0,{persistence_boundary:'yield/1'});await s.control('resume');
    await eventually(()=>s.events.some(e=>e.event==='paused'&&e.result.status==='persistence'),s.client);
    assert.equal(committed(s.events).length,1);await delay(40);assert.equal(committed(s.events).length,1);
    const pending=s.events.find(e=>e.event==='paused').result.pending;assert.equal(pending.length,1);
    await s.configure(1,1,{persistence_boundary:'yield/1',persistence_inputs:[{id:pending[0].id,outcome:{status:'saved',tick:1}}]});
    await s.control('step');assert.equal(receipt(committed(s.events).at(-1)).next_tick,2);
    assert.equal(receipt(committed(s.events).at(-1)).failure,null);
    await s.close();return {pending:pending[0].id,heldAtTick:1,explicitOutcomeCommittedAt:2};
  },{source:{...open,persistence:'native-persistence-mailbox/1',
    modules:[{id:'fixture:module',source:'scripts/save.ts',code:"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestSave('campaign')});else{const s=ctx.getState();ctx.setState({id:s.id,result:ctx.takePersistenceResult(s.id)})}}};"}],
    systems:[{id:'fixture:run',module:'fixture:module',export:'run',writable:[]}]}})},
  {id:'restore-requires-explicit-input-cancellation-and-resets-only-replaced-world-frontier',run:()=>fixture('restore',async s=>{
    await s.configure();await s.control('step');
    const checkpoint=await s.command({op:'execute',request:{protocol:'native-session/6',command:{op:'checkpoint',...s.ids}}});
    const restore={op:'restore',expected_session:s.ids.session,expected_revision:s.ids.revision,
      registry:open.registry,input_actions:open.input_actions,project_revision:open.project_revision,
      modules:[],systems:[],checkpoint,observe_timing:true};
    await s.command({op:'input',...s.ids,token:1,input:{action:'fixture:axis',phase:'value',value:0.5}});
    await assert.rejects(()=>s.command({op:'execute',request:{protocol:'native-session/6',command:restore}}),e=>e.code==='RUN_INPUTS_PENDING');
    assert.deepEqual((await s.control('cancel_inputs')).inputs,[{token:1,tick:1}]);
    const restored=await s.command({op:'execute',request:{protocol:'native-session/6',command:restore}});
    assert.notEqual(restored.session,s.identity.session);assert.equal(restored.tick,1);
    const ids={session:restored.session,revision:restored.revision};
    await assert.rejects(()=>s.control('step'),e=>e.code==='SDK_SESSION_IDENTITY_CONFLICT');
    await s.command({op:'configure',advance:{...s.advance(1,0),...ids},actors:null});
    await s.command({op:'step',...ids});const last=receipt(committed(s.events).at(-1));
    assert.equal(last.sequence,0);assert.equal(last.start_tick,1);assert.equal(last.next_tick,2);
    await s.command({op:'close',...ids});assert.equal((await s.client.closed).code,0);
    return {cancelledInputs:1,restoredTick:1,newSessionSequence:0,oldSessionRejected:true};
  })},
  {id:'broken-native-output-retires-without-an-indefinite-writer-join',run:async()=>{
    const child=spawn(executable,['--run-loop'],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    let stderr='';child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-65536);});child.stdin.on('error',()=>{});
    const closed=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
    const timeout=setTimeout(()=>child.kill(),3000);
    child.stdout.destroy();
    child.stdin.write(JSON.stringify({version:'native-run-loop/1',id:1,command:{op:'execute',request:{protocol:'native-session/6',command:open}}})+'\n');
    const exit=await closed;clearTimeout(timeout);assert.notEqual(exit.code,0);assert.equal(exit.signal,null);
    assert(stderr.includes('RUN_OUTPUT_CLOSED'),stderr);
    assert.throws(()=>process.kill(child.pid,0),/ESRCH/);
    persist('broken-output',{pid:child.pid,exit,stderr});return {exit,boundedRetirement:true};
  }},
  {id:'truncated-malformed-version-and-eof-close-native-transport',run:async()=>{
    const results=[];
    for(const [name,bytes,code] of [['truncated','{"version":"native-run-loop/1"','RUN_INPUT_CLOSED_OR_OVERFLOW'],['malformed','[]\n','RUN_REQUEST_INVALID'],
      ['version',JSON.stringify({version:'foreign/1',id:1,command:{op:'ack',through:1}})+'\n','RUN_REQUEST_IDENTITY'],
      ['bad-credit',JSON.stringify({version:'native-run-loop/1',id:1,command:{op:'ack',through:1}})+'\n','RUN_CREDIT_ACK'],
      ['eof','','RUN_INPUT_CLOSED_OR_OVERFLOW']]) {
      const result=await rawFailure(name,bytes);
      assert(result.stderr.includes(code) || (code==='RUN_INPUT_CLOSED_OR_OVERFLOW' && result.stderr.includes('"RUN_INPUT_CLOSED"')),result.stderr);
      results.push(result);
    }
    return {negativeControls:5,results};
  }},
],[import.meta.filename,buildPath,executable,'studio/runtime-host/adapters/native-run-loop-client.ts',
  'studio/runtime-host/adapters/native-binary-pose-frame.ts','docs/development/contracts/N08-NATIVE-RUN-LOOP.json',
  'docs/development/contracts/N08-NATIVE-RUN-LOOP-WAIT.json'],()=>artifacts);
