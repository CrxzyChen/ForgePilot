import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {ScriptDebugTransport} from './script-debug-transport.ts';
import type {NativeProcessTransport} from './native-runtime-client.ts';
import {admitScriptProgressCapture} from '../../contracts/script-debug-save.ts';
void test('progress capture malformed replies reject pending promise and retire transport',async()=>{
 for(const fault of ['identity','format','overflow']){
  const child=Object.assign(new EventEmitter(),{stdin:{write(_v:string){}},stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){killed=true;return true;}});let killed=false;
  const lane=new ScriptDebugTransport(child as unknown as NativeProcessTransport),command={session:'session:a',revision:'a'.repeat(64),stop:1};
  const capture={version:'native-debug-committed-progress/1',...command,committedTick:0,progress:{definition:{},values:{}}};
  const pending=lane.requestProgress(command),rejected=assert.rejects(pending);
  const result=fault==='identity'?{...capture,stop:2}:fault==='format'?{...capture,session:42}:capture;
  child.stdout.emit('data',Buffer.from(JSON.stringify({scriptProgress:{id:1,ok:true,result,...(fault==='overflow'?{pad:'x'.repeat(256*1024)}:{})}})+'\n'));
  await rejected;assert(killed);
 }
 assert.throws(()=>admitScriptProgressCapture({version:'native-debug-committed-progress/1',session:null,revision:'a'.repeat(64),stop:0,committedTick:0,progress:{definition:{},values:{}}}),e=>(e as {code:string}).code==='SCRIPT_DEBUG_PROGRESS_CAPTURE');
});
void test('progress lane has its own capacity and preserves original debug reply ceiling',async()=>{
 let id=0,killed=false;const child=Object.assign(new EventEmitter(),{stdin:{write(v:string){id=JSON.parse(v).scriptProgress?.id??JSON.parse(v).scriptDebug.id;}},stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){killed=true;return true;}});
 const lane=new ScriptDebugTransport(child as unknown as NativeProcessTransport),command={session:'session:a',revision:'a'.repeat(64),stop:1};
 const capture={version:'native-debug-committed-progress/1',...command,committedTick:0,progress:{definition:{},values:{text:'x'.repeat(40000)}}};
 const pending=lane.requestProgress(command);child.stdout.emit('data',Buffer.from(JSON.stringify({scriptProgress:{id,ok:true,result:capture}})+'\n'));assert.deepEqual(await pending,capture);assert(!killed);
 const debug=lane.request(command),rejected=assert.rejects(debug);child.stdout.emit('data',Buffer.from(JSON.stringify({scriptDebug:{id,ok:true,result:{version:'native-script-debug/1',...command,state:'ready',tick:0,pad:'x'.repeat(40000)}}})+'\n'));await rejected;assert(killed);
});
