import assert from 'node:assert/strict';
import { WorkerNativeProcess } from '../../studio/runtime-host/worker-native-process.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { runEngineGate } from './evidence.ts';

await runEngineGate('R16','r16-game-ui-audio/1','deferred-native-start','INTERNAL_TRANSPORT_LIFECYCLE_NOT_WINDOW_QUALIFICATION',[
 {id:'compiler-failure-disposes-without-starting-an-OS-child',async run(){
  const sent:unknown[]=[];const transport=new WorkerNativeProcess(m=>sent.push(m));
  const client=new NativeRuntimeClient({transport,projectRoot:process.cwd(),executable:'unreachable.exe'});
  assert.equal(client.residency.childProcesses,0);
  let closes=0;transport.on('close',()=>closes++);
  await client.dispose();await client.dispose();
  assert.deepEqual(sent,[]);assert.equal(closes,1);assert.equal(client.residency.childProcesses,0);
  assert.equal(transport.stdin.write('late'),false);assert.deepEqual(sent,[]);
 }},
 {id:'first-admitted-request-starts-once-and-preserves-wire-order',async run(){
  const sent:unknown[]=[];const transport=new WorkerNativeProcess(m=>sent.push(m));
  const client=new NativeRuntimeClient({transport,projectRoot:process.cwd(),executable:'owned-by-host.exe'});
  assert.deepEqual(sent,[]);const first=client.request({op:'first'}),second=client.request({op:'second'});
  assert.equal(client.residency.childProcesses,1);
  assert.equal((sent[0] as {kind:string}).kind,'native-start');assert.equal(sent.length,2);
  transport.stdout.emit('data',Buffer.from('{"ok":true,"result":{"index":1}}\n'));
  assert.deepEqual(await first,{index:1});assert.equal(sent.length,3);
  assert.equal((sent[2] as {kind:string}).kind,'native-write');
  transport.stdout.emit('data',Buffer.from('{"ok":true,"result":{"index":2}}\n'));
  assert.deepEqual(await second,{index:2});
  const kinds=()=>sent.map(m=>(m as {kind:string}).kind);
  const closed=client.dispose();assert.equal(kinds().at(-1),'native-kill');
  transport.emit('close',0,null);await closed;
  assert.equal(sent.filter(m=>(m as {kind:string}).kind==='native-start').length,1);
 }},
 {id:'started-transport-waits-for-real-close-and-rejects-pending-work',async run(){
  const sent:unknown[]=[];const transport=new WorkerNativeProcess(m=>sent.push(m));
  const client=new NativeRuntimeClient({transport,projectRoot:process.cwd(),executable:'owned-by-host.exe'});
  const request=assert.rejects(client.request({op:'pending'}),{code:'NATIVE_CLIENT_DISPOSED'});
  let settled=false;const closed=client.dispose().then(()=>settled=true);await Promise.resolve();
  assert.equal(settled,false);assert.equal(transport.kill(),false);assert.equal(transport.stdin.write('late'),false);
  assert.equal(sent.filter(m=>(m as {kind:string}).kind==='native-kill').length,1);
  transport.emit('close',null,'SIGTERM');await closed;await request;
  assert.equal(client.residency.childProcesses,0);
 }},
 {id:'host-start-error-remains-failed-and-awaits-native-close',async run(){
  const transport=new WorkerNativeProcess(()=>{});
  const client=new NativeRuntimeClient({transport,projectRoot:process.cwd(),executable:'missing.exe'});
  const request=assert.rejects(client.request({op:'open'}),{code:'NATIVE_CLIENT_START'});
  transport.emit('error',Error('ENOENT'));transport.emit('close',-1,null);await request;await client.dispose();
  assert.equal(client.residency.childProcesses,0);
 }}
],[process.argv[1]!,'studio/runtime-host/worker-native-process.ts','studio/workspace/runtime-session-worker.ts','studio/runtime-host/adapters/native-runtime-client.ts','docs/testing/R16-UI-INSPECTOR-STARTUP.json']);
