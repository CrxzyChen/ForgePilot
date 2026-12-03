import assert from 'node:assert/strict';
import { FullStateRelayOwner } from '../../studio/electron/full-state-relay-owner.ts';
import { runEngineGate } from './evidence.ts';
const version='full-state-relay/1';
function setup() {
  const messages: unknown[] = [], retired: Array<string | undefined> = [];
  const port = { onmessage:null as MessagePort['onmessage'],onmessageerror:null as MessagePort['onmessageerror'],starts:0,closes:0,throwSend:false,
    start(){this.starts++;},close(){this.closes++;},postMessage(value:unknown){if(this.throwSend)throw Error('clone');messages.push(value);} };
  const owner=new FullStateRelayOwner(port,reason=>retired.push(reason));
  const receive=(data:unknown)=>port.onmessage?.call(port as unknown as MessagePort,new MessageEvent('message',{data}));
  return {owner,port,messages,retired,receive};
}
await runEngineGate('R16','r16-full-state-relay/1','full-state-relay-owner','TARGETED_OWNER_INVARIANTS_NOT_RSS',[
 {id:'600-ordered-independent-snapshots-and-idempotent-retirement',run(){const a=setup(),b=setup();a.receive({version,kind:'ready'});b.receive({version,kind:'ready'});
  for(let i=1;i<=600;i++){a.owner.publish({tick:i});assert.deepEqual(a.messages.at(-1),{version,kind:'state',serial:i,value:{tick:i}});assert.equal(a.owner.work.pending,1);a.receive({version,kind:'ack',serial:i});assert.equal(a.owner.work.pending,0);}
  a.owner.close();a.owner.close();a.owner.publish({tick:601});assert.equal(a.messages.length,600);assert.equal(a.port.closes,1);assert.equal(a.retired.length,1);assert.equal(a.port.onmessage,null);assert.equal(a.port.onmessageerror,null);assert(b.owner.work.active);b.owner.close();return{callbacks:600,independentOwners:2};}},
 {id:'256-outstanding-states-overflow-without-extra-payload-queue',run(){const a=setup();for(let i=0;i<256;i++)a.owner.publish({tick:i});assert.equal(a.owner.work.pending,256);a.owner.publish({tick:256});assert.deepEqual(a.retired,['FULL_STATE_RELAY_OVERFLOW']);assert.equal(a.messages.length,256);assert.equal(a.port.closes,1);return{sent:256,rejected:1};}},
 {id:'exact-control-shape-sequence-clone-failure-and-message-error',run(){const invalid=[null,[],{}, {version,kind:'other'}, {version,kind:'ready',extra:1},Object.assign(Object.create({version}),{kind:'ready'}),{version,kind:'ack',serial:1},{version,kind:'ack',serial:NaN},{version,kind:'ack',serial:-1}];
  for(const value of invalid){const a=setup();a.receive(value);assert(!a.owner.work.active);assert.equal(a.port.closes,1);assert.equal(a.retired.length,1);}
  for(const value of [{version,kind:'ready'},{version,kind:'ack',serial:2},{version,kind:'ack',serial:1,extra:1}]){const a=setup();a.receive({version,kind:'ready'});a.owner.publish({tick:1});a.receive(value);assert(!a.owner.work.active);}
  const duplicate=setup();duplicate.receive({version,kind:'ready'});duplicate.owner.publish({tick:1});duplicate.receive({version,kind:'ack',serial:1});duplicate.receive({version,kind:'ack',serial:1});assert.deepEqual(duplicate.retired,['FULL_STATE_RELAY_ACK']);
  const send=setup();send.port.throwSend=true;send.owner.publish({tick:1});assert.deepEqual(send.retired,['FULL_STATE_RELAY_SEND_FAILED']);
  const malformed=setup();malformed.port.onmessageerror?.call(malformed.port as unknown as MessagePort,new MessageEvent('messageerror'));assert.deepEqual(malformed.retired,['FULL_STATE_RELAY_MESSAGE_ERROR']);return{negativeControls:13,sendFailure:1,messageError:1};}}
],[process.argv[1]!,'studio/electron/full-state-relay-owner.ts','docs/testing/R16-FULL-STATE-RELAY.json']);
