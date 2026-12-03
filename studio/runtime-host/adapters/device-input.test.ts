import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import type {ChildProcessWithoutNullStreams} from 'node:child_process';
import {validWindowResult} from '../../contracts/window-control.ts';
import {decodeNativeGameReply} from '../../contracts/native-game-host.ts';
import {NativeGameHostClient} from './native-game-host-client.ts';
const tape={version:'semantic-input/1' as const,mappingRevision:1,mappingIdentity:'a'.repeat(64),entries:[{tick:1,action:'go',value:0}],truncated:false};
const snapshot={version:'device-input/1',backend:'xinput',devices:[{id:1,generation:1}],activeRumbles:0,polls:2,stopErrors:0,physicalQualification:'NOT_RUN'};
const state={version:'player-host-dispatch/1',tick:1,paused:false,overloaded:false,failed:false,inFlight:false,queuedDeliveries:0,pendingInputs:0,cancelled:false,ended:false};
const reply=(sequence:number,status:string,window?:unknown)=>Buffer.from(JSON.stringify({protocol:'native-game-host/1',owner:'test',sequence,status,state:{...state,...(window?{window}:{})},error:null})+'\n');
await test('input replies pass the actual Host decoder while malformed variants remain rejected',()=>{
 for(const r of [snapshot,{version:'device-output/1',accepted:true},{tape},{tape:{...tape,truncated:true}}])assert.equal(decodeNativeGameReply(reply(1,'STATE',r),'test').status,'STATE');
 for(const r of [{...snapshot,devices:[{id:0,generation:1}]},{...snapshot,activeRumbles:5},{...snapshot,physicalQualification:'PASS'},{...snapshot,devices:[{id:1,generation:1},{id:1,generation:2}]},{version:'device-output/1',accepted:false},{tape:{...tape,mappingIdentity:'bad'}},{tape:{...tape,entries:Array(64).fill({tick:1,action:'中'.repeat(80),value:0})}},{windows:[snapshot]}])assert(!validWindowResult(r));
});
await test('oversize requests reject before write or sequence mutation and leave the session usable',async()=>{
 const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough()});
 const client=new NativeGameHostClient(child as unknown as ChildProcessWithoutNullStreams,'test');
 try {
  child.stdout.write(reply(0,'READY'));await client.ready;
  await assert.rejects(client.request('window',{version:'window-control/1',window:1,command:{kind:'input-rebind',revision:1,bindings:Array(100).fill(['go',['中'.repeat(96)]])}}),{code:'NATIVE_GAME_HOST_REQUEST_LIMIT'});
  assert.equal(child.stdin.readableLength,0);assert.equal(client.busy,false);
  const next=client.request('read-state');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(JSON.parse(child.stdin.read().toString()).sequence,1);
  child.stdout.write(reply(1,'STATE'));await next;
 } finally {client.detach();}
});
