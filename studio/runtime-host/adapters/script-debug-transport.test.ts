import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {ScriptDebugTransport} from './script-debug-transport.ts';
const snapshot={version:'native-script-debug/1',session:'session:test',revision:'a'.repeat(64),state:'paused',tick:0,stop:1};
function setup(){const writes:string[]=[];let killed=0;const child=Object.assign(new EventEmitter(),{stdin:Object.assign(new EventEmitter(),{write:(s:string)=>{writes.push(s);return true;}}),stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){killed++;return true;}});return{child,lane:new ScriptDebugTransport(child),writes,killed:()=>killed};}
void test('source control demultiplexes fragmented JSON, binary poses and stop notifications on one process',async()=>{
 const {child,lane,writes}=setup(),normal:Buffer[]=[],events:unknown[]=[];
 lane.stdout.on('data',b=>normal.push(b));lane.onSnapshot=v=>events.push(v);
 const pending=lane.request({action:'read',session:'session:test',revision:snapshot.revision});assert.equal(writes.length,1);
 const header=Buffer.alloc(12);header.write('NBF1');header.writeUInt32LE(2,4);header.writeUInt32LE(8,8);const binary=Buffer.concat([header,Buffer.from('{}'),Buffer.alloc(8,42)]);
 const event=Buffer.from(JSON.stringify({scriptDebug:{event:snapshot}})+'\n');
 const response=Buffer.from(JSON.stringify({scriptDebug:{id:1,ok:true,result:snapshot}})+'\n');
 const bytes=Buffer.concat([binary,event,Buffer.from('{"ok":true}\n'),response]);
 for(let i=0;i<bytes.length;i+=3)child.stdout.emit('data',bytes.subarray(i,i+3));
 assert.deepEqual(await pending,snapshot);assert.deepEqual(events,[snapshot]);assert.deepEqual(normal,[binary,Buffer.from('{"ok":true}\n')]);
 child.emit('close',0,null);
});
void test('stale response retires selected transport and rejects pending controls; ordinary parser is never fed it',async()=>{
 const {child,lane,killed}=setup();const pending=lane.request({action:'read'});const rejection=assert.rejects(pending,/SCRIPT_DEBUG_REPLY_ID/);
 child.stdout.emit('data',Buffer.from(JSON.stringify({scriptDebug:{id:99,ok:true,result:snapshot}})+'\n'));await rejection;assert.equal(killed(),1);
 await assert.rejects(lane.request({action:'read'}),/retired/);
});
for(const fault of ['snapshot','error'] as const){
 void test(`malformed matching-ID ${fault} reply rejects its request before retiring all controls`,{timeout:1000},async()=>{
  const {child,lane,killed}=setup();
  const pending=lane.request({action:'read'}),other=lane.request({action:'read'});
  const expected=fault==='snapshot'?/SCRIPT_DEBUG_SNAPSHOT/:/SCRIPT_DEBUG_REPLY/;
  const rejected=assert.rejects(pending,expected),otherRejected=assert.rejects(other,expected);
  const reply=fault==='snapshot'?{id:1,ok:true,result:{...snapshot,state:'invalid'}}:{id:1,ok:false,error:{detail:'missing code'}};
  child.stdout.emit('data',Buffer.from(JSON.stringify({scriptDebug:reply})+'\n'));
  child.emit('close',1,null);
  await Promise.all([rejected,otherRejected]);assert.equal(killed(),1);
  await assert.rejects(lane.request({action:'read'}),/retired/);
 });
}
void test('a valid native rejection settles only its control and leaves the debug lane usable',async()=>{
 const {child,lane,killed}=setup();
 const rejected=assert.rejects(lane.request({action:'step'}),error=>(error as {code:string}).code==='SCRIPT_DEBUG_STALE_STOP');
 child.stdout.emit('data',Buffer.from(JSON.stringify({scriptDebug:{id:1,ok:false,error:{code:'SCRIPT_DEBUG_STALE_STOP',detail:'Stop changed.'}}})+'\n'));
 await rejected;assert.equal(killed(),0);
 const next=lane.request({action:'read'});
 child.stdout.emit('data',Buffer.from(JSON.stringify({scriptDebug:{id:2,ok:true,result:snapshot}})+'\n'));
 assert.deepEqual(await next,snapshot);assert.equal(killed(),0);
 child.emit('close',0,null);
});
