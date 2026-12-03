import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeGameHostClient } from '../../studio/runtime-host/adapters/native-game-host-client.ts';
import { decodeNativeGameReply } from '../../studio/contracts/native-game-host.ts';
const binary=resolve(process.argv[2]??'target/release/ai-game-player.exe');
const content=resolve(process.argv[3]??'artifacts/engine-product/N08/player-commit-endpoint-B7HBsa/fixture/mixed/engine-profile.player.json');
const output=mkdtempSync(resolve('artifacts/engine-product/N08/native-game-host-lifecycle-'));
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const report={status:'RUNNING',binary,binarySha256:sha(binary),content,contentSha256:sha(content),cases:[]};
let current;
async function run(name,body){
  const owner=`preview:${name}`,child=spawn(binary,['--package',content,'--native-host-stdio','native-game-host/1','--native-host-owner',owner],{cwd:dirname(content),windowsHide:true});
  current=child;
  const row={name,pid:child.pid,status:'RUNNING',stdout:'',stderr:'',forced:false};report.cases.push(row);
  const exited=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));
  child.stdout.on('data',v=>{row.stdout+=v.toString();assert(row.stdout.length<65536);});
  child.stderr.on('data',v=>{row.stderr=(row.stderr+v.toString()).slice(-65536);});
  const client=new NativeGameHostClient(child,owner);
  const timeout=setTimeout(()=>{row.forced=true;child.kill();},45000);
  try{
    await client.ready;
    await body({child,client,owner,row});
    row.exit=await exited;
    assert.deepEqual(row.exit,{code:0,signal:null});assert.equal(row.forced,false);
    row.replies=row.stdout.trim().split('\n').map(s=>decodeNativeGameReply(Buffer.from(s),owner));
    const terminal=row.replies.at(-1);assert.equal(terminal.status,'CLOSED');assert.equal(terminal.state.workerReleased,true);
    assert.equal(terminal.state.audioReleased,true);assert.equal(terminal.state.rendererReleased,true);assert.equal(terminal.state.windowReleased,true);
    row.status='PASS';
  }finally{clearTimeout(timeout);if(child.exitCode===null&&child.signalCode===null){row.forced=true;child.kill();await exited;}client.detach();current=undefined;}
}
try{
  await run('ordinary',async({client,row})=>{
    await delay(800);await client.request('pause');const tick=client.lastState.tick;assert(tick>0);assert(client.lastState.paused);assert(!client.lastState.inFlight);assert.equal(client.lastState.queuedDeliveries,0);
    await delay(200);await client.request('read-state');assert.equal(client.lastState.tick,tick);
    await client.request('step');assert.equal(client.lastState.tick,tick+1);assert(client.lastState.paused);
    await delay(150);await client.request('read-state');assert.equal(client.lastState.tick,tick+1);
    await client.request('resume');await delay(250);await client.request('read-state');assert(client.lastState.tick>tick+1);assert(!client.lastState.failed);row.pauseTick=tick;row.resumeTick=client.lastState.tick;
    const waits=client.lastState.executionWait;assert.equal(waits.version,'native-host-wait/2');
    assert.equal(waits.dispatchToReceipt.length,3);assert(waits.dispatchToReceipt[0].count>=row.resumeTick);
    assert(waits.dispatchToReceipt[0].totalMs>0);assert(waits.dispatchToReceipt[0].maxMs>0);row.executionWait=waits;
    await client.request('close');assert(client.terminal);
  });
  await run('eof',async({child})=>{await delay(250);child.stdin.end();});
  await run('wrong-owner',async({child,owner})=>{child.stdin.write(JSON.stringify({protocol:'native-game-host/1',owner:owner+'-wrong',sequence:1,operation:{op:'pause'}})+'\n');});
  await run('unknown-field',async({child,owner})=>{child.stdin.write(JSON.stringify({protocol:'native-game-host/1',owner,sequence:1,operation:{op:'pause',extra:true}})+'\n');});
  await run('replay',async({child,client,owner})=>{await client.request('read-state');child.stdin.write(JSON.stringify({protocol:'native-game-host/1',owner,sequence:1,operation:{op:'pause'}})+'\n');});
  await run('oversize',async({child})=>{child.stdin.write(' '.repeat(4097)+'\n');});
  for(const row of report.cases.slice(2))assert(row.replies.some(r=>r.status==='FAILED'&&r.state===null));
  report.status='PASS_LIFECYCLE_NOT_PERFORMANCE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{if(current)current.kill();writeFileSync(join(output,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({output,status:report.status,error:report.error}));}
