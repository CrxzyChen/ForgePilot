import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {hostTraceTransform as mainTransform} from './host-input-trace-transform.mjs';
export function hostTraceTransform(code,file,edits){
  code=mainTransform(code,file,edits);
  const names=['studio/runtime-host/native-session-host.ts','studio/workspace/runtime-session-worker.ts','studio/runtime-host/native-project-session.ts','studio/runtime-host/adapters/native-runtime-client.ts'];
  const index=names.findIndex(p=>resolve(p)===resolve(file));if(index<0)return code;
  code=code.replaceAll('\r\n','\n');
  function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
  const mark=name=>`(globalThis as any).__n08WorkerMark?.('${name}',performance.now());`;
  if(index===0){
    replace("event('replyEnter',this,{id:message.id,tick:message.tick});", "event('replyEnter',this,{id:message.id,tick:message.tick,worker:(message as any).__n08WorkerTrace});");
  }
  if(index===1){
    code+=`\n(globalThis as any).__n08WorkerMark=(name:string,t:number)=>{const trace=(globalThis as any).__n08WorkerActive;if(trace){if(trace.stages.length>=128)throw Error('WORKER_TRACE_OVERFLOW');trace.stages.push([name,t]);}};\n`;
    replace('  const { id, op, args } = message;',`  const { id, op, args } = message;
  const traced=op.startsWith('advance')&&args[0].some((f:unknown[])=>f.length);
  if(traced){if((globalThis as any).__n08WorkerActive)throw Error('WORKER_TRACE_OVERLAP');(globalThis as any).__n08WorkerActive={id,tick:session?.tick,stages:[['received',performance.now()]]};}`);
    replace("    const framed = op === 'advance' || op === 'checkpoint';",mark('sessionReturned')+"\n    const framed = op === 'advance' || op === 'checkpoint';");
    replace("      presentation: op === 'commitFrontier' ? undefined : presentation(),", "      presentation: op === 'commitFrontier' ? undefined : presentation(),\n      ...(traced?{__n08WorkerTrace:(globalThis as any).__n08WorkerActive}:{}),");
    replace('function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {','function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {\n'+mark('presentationBuilt'));
    replace('  const buffer = nativeWorkerRenderBuffer(message.presentation?.render);',mark('encoded')+'\n  const buffer = nativeWorkerRenderBuffer(message.presentation?.render);');
    replace('  port.postMessage(message, buffer ? [buffer] : []);',mark('beforePost')+'\n  port.postMessage(message, buffer ? [buffer] : []);\n  if(message.__n08WorkerTrace)(globalThis as any).__n08WorkerActive=undefined;');
  }
  if(index===2){
    const pairs=[['    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;','nativeRequest',false],['    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);','nativeReturned',true],['    this.#commitLedger?.record(result);','validated',false],['      // The complete world delta is now committed.','projected',false],['      if (envelope && combined) {','rendered',false],['    this.#identity = { ...current, tick: result.next_tick };','posesAccepted',false]];
    for(const [anchor,name,after]of pairs)replace(anchor,after?anchor+'\n'+mark(name):mark(name)+'\n'+anchor);
  }
  if(index===3){
    replace('        const envelope = { protocol: this.#protocol, command };',mark('serializeBegin')+'\n        const envelope = { protocol: this.#protocol, command };');
    replace('        bytes = Buffer.byteLength(frame);','        bytes = Buffer.byteLength(frame);\n'+mark('serializeEnd'));
    replace('      rawFrame = (this.#parts.length === 1',mark('utf8Begin')+'\n      rawFrame = (this.#parts.length === 1');
    replace('      reply = scanned ? { ok: true } : JSON.parse(rawFrame);',mark('parseBegin')+'\n      reply = scanned ? { ok: true } : JSON.parse(rawFrame);\n'+mark('parseEnd'));
  }
  edits.push({path:resolve(file),diagnostic:'n08-worker-input-trace/1'});
  return code;
}
