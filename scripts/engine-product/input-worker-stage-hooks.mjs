/** Isolated-build instrumentation; all timestamps stay in their owning clock. */
export function workerStageHook() {
  const edits = {};
  const add = (file, before, after) => (edits[file] ??= []).push([before, after]);
  const host = 'studio/runtime-host/native-session-host.ts';
  add(host, 'export class NativeSessionHost {', `export class NativeSessionHost {
  #n08Requests = new Map<number, any>();`);
  add(host, "      this.#worker!.postMessage({ kind: 'request', id, op, args });", `      if(op==='advanceSummary' && (args[0] as unknown[][]).some(f=>f.length))this.#n08Requests.set(id,{id,tick:this.tick,main:[['send',performance.now()]]});
      this.#worker!.postMessage({ kind: 'request', id, op, args });`);
  add(host, "      case 'reply': {", `      case 'reply': {
        const n08=this.#n08Requests.get(message.id);n08?.main.push(['receive',performance.now()]);`);
  add(host, '            const value = decodeNativeHostReply(pending.op, message);', `            const value = decodeNativeHostReply(pending.op, message);
            n08?.main.push(['decoded',performance.now()]);`);
  add(host, '              this.#render.apply(message.presentation.render,message.presentation.identity);', `              n08?.main.push(['render-start',performance.now()]);
              this.#render.apply(message.presentation.render,message.presentation.identity);
              n08?.main.push(['render-end',performance.now()]);`);
  add(host, '            pending.resolve(value);', `            if(n08){n08.main.push(['resolved',performance.now()]);n08.worker=(message as any).__n08WorkerTrace;this.#n08Requests.delete(message.id);(globalThis as any).__n08RpcTrace.add(n08);}
            pending.resolve(value);`);
  const helper = `
import {writeFileSync as __n08WriteRpc} from 'node:fs';
import {threadId as __n08RpcThread} from 'node:worker_threads';
if(!(globalThis as any).__n08RpcTrace){const rows:any[]=[];let overflow=0;
(globalThis as any).__n08RpcTrace={add(row:any){if(rows.length>=256)overflow++;else rows.push(row);},flush(){if(rows.length)__n08WriteRpc(process.env.N08_WINDOW_OUTPUT+'/input-worker-stages.json',JSON.stringify({identity:'n08-input-worker-stages/1',pid:process.pid,threadId:__n08RpcThread,rows,overflow}));}};}
`;
  const worker = 'studio/workspace/runtime-session-worker.ts';
  add(worker, '  const { id, op, args } = message;', `  const { id, op, args } = message;
  const n08=op==='advanceSummary'&&args[0].some((f:unknown[])=>f.length)?{id,tick:session!.tick,pid:process.pid,threadId:__n08WorkerThread,stages:[['received',performance.now()]],native:undefined as any}:undefined;`);
  add(worker, '    const framed = op === \'advance\' || op === \'checkpoint\';', `    n08?.stages.push(['session-returned',performance.now()]);
    const framed = op === 'advance' || op === 'checkpoint';`);
  add(worker, "      presentation: op === 'commitFrontier' ? undefined : presentation(),", `      presentation: op === 'commitFrontier' ? undefined : presentation(),
      ...(n08?{__n08WorkerTrace:(n08.stages.push(['presentation-built',performance.now()]),n08.native=(globalThis as any).__n08NativeStages.get(n08.tick),(globalThis as any).__n08NativeStages.delete(n08.tick),n08)}:{}),`);
  add(worker, '  const buffer = nativeWorkerRenderBuffer(message.presentation?.render);', `  (message.__n08WorkerTrace as any)?.stages.push(['encoded',performance.now()]);
  const buffer = nativeWorkerRenderBuffer(message.presentation?.render);`);
  const native = 'studio/runtime-host/native-project-session.ts';
  add(native, '    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;', `    const n08=inputs.some(f=>f.length)?[['native-request',performance.now()]]:undefined;
    if(n08){(globalThis as any).__n08NativeStages??=new Map();(globalThis as any).__n08NativeStages.set(current.tick,n08);}
    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;`);
  add(native, '    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);', `    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);
    n08?.push(['native-returned',performance.now()]);`);
  add(native, '    this.#commitLedger?.record(result);', `    n08?.push(['validated',performance.now()]);
    this.#commitLedger?.record(result);`);
  add(native, '      // The complete world delta is now committed.', `      n08?.push(['projected',performance.now()]);
      // The complete world delta is now committed.`);
  add(native, '      if (envelope && combined) {', `      n08?.push(['rendered',performance.now()]);
      if (envelope && combined) {`);
  add(native, '    this.#identity = { ...current, tick: result.next_tick };', `    n08?.push(['poses-accepted',performance.now()]);
    this.#identity = { ...current, tick: result.next_tick };`);
  return `{
const extraEdits=${JSON.stringify(edits)};const selected=Object.entries(extraEdits).find(([path])=>resolve(path)===resolve(file));
if(selected){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of selected[1]){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}
if(resolve(file)===resolve(${JSON.stringify(host)})){edits.push({path:resolve(file),append:${JSON.stringify(helper)}});code+=${JSON.stringify(helper)};}
if(resolve(file)===resolve(${JSON.stringify(worker)})){const append="\\nimport {threadId as __n08WorkerThread} from 'node:worker_threads';\\n";edits.push({path:resolve(file),append});code+=append;}
return code;}}
`;
}
