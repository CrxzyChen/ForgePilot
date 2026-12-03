import {admitScriptProgressCapture,SCRIPT_PROGRESS_CAPTURE,type ScriptProgressCapture} from '../../contracts/script-debug-save.ts';
import {EventEmitter} from 'node:events';
import type {NativeProcessTransport} from './native-runtime-client.ts';
import {ProjectError} from '../../contracts/project.ts';
import {SCRIPT_DEBUG_VERSION,type ScriptDebugSnapshot} from '../../contracts/script-debug.ts';

/** One existing process, two framed lanes. Does not create or advance a World. */
export class ScriptDebugTransport extends EventEmitter implements NativeProcessTransport {
 readonly stdin:NativeProcessTransport['stdin'];readonly stdout=new EventEmitter();readonly stderr:EventEmitter;
 readonly #child:NativeProcessTransport;#bytes:Buffer=Buffer.alloc(0);#id=0;#closed=false;
 readonly #pending=new Map<number,{resolve(v:ScriptDebugSnapshot):void;reject(e:unknown):void;timer:ReturnType<typeof setTimeout>}>();
 readonly #progress=new Map<number,{command:Record<string,unknown>;resolve(v:ScriptProgressCapture):void;reject(e:unknown):void;timer:ReturnType<typeof setTimeout>}>();
 onSnapshot:(value:ScriptDebugSnapshot)=>void=()=>{};
 constructor(child:NativeProcessTransport){
  super();this.#child=child;this.stdin=child.stdin;this.stderr=child.stderr;
  child.stdout.on('data',(chunk:Buffer)=>{try{this.#receive(chunk);}catch(e){this.#fail(e);}});
  child.on('error',e=>this.emit('error',e));child.on('close',(...args)=>{this.#closed=true;this.#rejectAll(new ProjectError('SCRIPT_DEBUG_CLOSED','Debug process retired.'));this.emit('close',...args);});
 }
 get pid(){return this.#child.pid;}get started(){return this.#child.started;}
 kill(){return this.#child.kill();}
 request(command:Record<string,unknown>):Promise<ScriptDebugSnapshot>{
  if(this.#closed)return Promise.reject(new ProjectError('SCRIPT_DEBUG_CLOSED','Debug session retired.'));
  if(this.#pending.size>=16)return Promise.reject(new ProjectError('SCRIPT_DEBUG_QUEUE','Debug control queue full.'));
  const id=++this.#id;const frame=JSON.stringify({scriptDebug:{...command,version:SCRIPT_DEBUG_VERSION,id}})+'\n';
  if(Buffer.byteLength(frame)>(command.modules?4*1024*1024:256*1024))return Promise.reject(new ProjectError('SCRIPT_DEBUG_FRAME','Debug control exceeds capacity.'));
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.#pending.delete(id);reject(new ProjectError('SCRIPT_DEBUG_TIMEOUT','Debug control acknowledgment timed out.'));this.#fail(Error('SCRIPT_DEBUG_TIMEOUT'));},5000);this.#pending.set(id,{resolve,reject,timer});this.stdin.write(frame);});
 }
 requestProgress(command:Record<string,unknown>):Promise<ScriptProgressCapture>{
  if(this.#closed||this.#progress.size)return Promise.reject(new ProjectError('SCRIPT_DEBUG_PROGRESS_BUSY','Capture unavailable or already pending.'));
  const id=++this.#id;
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.#progress.delete(id);reject(new ProjectError('SCRIPT_DEBUG_PROGRESS_TIMEOUT','Capture timed out.'));},5000);this.#progress.set(id,{command,resolve,reject,timer});this.stdin.write(JSON.stringify({scriptProgress:{...command,version:SCRIPT_PROGRESS_CAPTURE,id}})+'\n');});
 }
 #receive(chunk:Buffer){
  if(this.#closed)return;
  if(this.#bytes.length+chunk.length>268435456)throw Error('SCRIPT_DEBUG_FRAME_LIMIT');
  this.#bytes=this.#bytes.length?Buffer.concat([this.#bytes,chunk]):chunk;
  while(this.#bytes.length){
   const binary=this.#bytes.length>=4&&this.#bytes.subarray(0,4).toString()==='NBF1';
   if(binary&&this.#bytes.length<12)return;
   const length=binary?12+this.#bytes.readUInt32LE(4)+this.#bytes.readUInt32LE(8):this.#bytes.indexOf(10)+1;
   if(!length||this.#bytes.length<length)return;
   const frame=this.#bytes.subarray(0,length);this.#bytes=this.#bytes.subarray(length);
   if(!binary&&frame.subarray(0,18).toString().startsWith('{"scriptProgress":')){
    if(frame.length>256*1024)throw Error('SCRIPT_DEBUG_PROGRESS_REPLY_LIMIT');
    const d=JSON.parse(frame.toString()).scriptProgress,p=this.#progress.get(d.id);if(!p)throw Error('SCRIPT_DEBUG_PROGRESS_REPLY_ID');
    if(d.ok===true){const capture=admitScriptProgressCapture(d.result);if(capture.session!==p.command.session||capture.revision!==p.command.revision||capture.stop!==p.command.stop)throw Error('SCRIPT_DEBUG_PROGRESS_REPLY_IDENTITY');p.resolve(capture);}else if(d.ok===false&&typeof d.error?.code==='string')p.reject(new ProjectError(d.error.code,d.error.detail??d.error.code));else throw Error('SCRIPT_DEBUG_PROGRESS_REPLY');
    this.#progress.delete(d.id);clearTimeout(p.timer);
   }else if(!binary&&frame.subarray(0,15).toString().startsWith('{"scriptDebug":')){
    if(frame.length>32768)throw Error('SCRIPT_DEBUG_REPLY_LIMIT');
    const d=JSON.parse(frame.toString()).scriptDebug;
    if(d.event){this.#validate(d.event);this.onSnapshot(d.event);continue;}
    const pending=this.#pending.get(d.id);if(!pending)throw Error('SCRIPT_DEBUG_REPLY_ID');
    if(d.ok===true){this.#validate(d.result);pending.resolve(d.result);}else if(d.ok===false&&typeof d.error?.code==='string')pending.reject(new ProjectError(d.error.code,d.error.detail??d.error.code));else throw Error('SCRIPT_DEBUG_REPLY');
    this.#pending.delete(d.id);clearTimeout(pending.timer);
   }else this.stdout.emit('data',frame);
  }
 }
 #validate(v:ScriptDebugSnapshot){if(v?.version!==SCRIPT_DEBUG_VERSION||typeof v.session!=='string'||typeof v.revision!=='string'||!['ready','running','paused','failed','aborted'].includes(v.state)||!Number.isSafeInteger(v.tick)||!Number.isSafeInteger(v.stop))throw Error('SCRIPT_DEBUG_SNAPSHOT');}
 #rejectAll(e:unknown){for(const p of this.#progress.values()){clearTimeout(p.timer);p.reject(e);}this.#progress.clear();for(const p of this.#pending.values()){clearTimeout(p.timer);p.reject(e);}this.#pending.clear();this.#bytes=Buffer.alloc(0);}
 #fail(e:unknown){this.#closed=true;this.#rejectAll(e);this.#child.kill();}
}
