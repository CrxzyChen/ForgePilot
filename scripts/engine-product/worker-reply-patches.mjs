import {resolve} from 'node:path';
const o='(globalThis as any).__n08WorkerWait';
const observer=resolve('scripts/engine-product/worker-wait-observer.mjs').replaceAll('\\','/');
export const workerReplyPatches={
 'runtime-session-worker.ts':[
  ["const port = parentPort;",`const port = parentPort;\nimport {WorkerWaitObserver} from ${JSON.stringify(observer)};\n${o}=new WorkerWaitObserver();`],
  ['  const { id, op, args } = message;',`  const { id, op, args } = message;if(op==='advanceSummary')${o}.beginRequest(id,session?.tick);`],
  ['        value = (await session.advanceForHost(args[0], false, args[1], args[2]))\n          .summary;',
   `        ${o}.mark(31);value = (await session.advanceForHost(args[0], false, args[1], args[2]))\n          .summary;${o}.identify(value);${o}.mark(32);`],
  ["    postReply({\n      kind: 'reply',\n      id,",
   `    if(op==='advanceSummary')${o}.mark(33);const n08Presentation=op==='commitFrontier'?undefined:presentation();if(op==='advanceSummary')${o}.mark(34);\n    postReply({\n      kind: 'reply',\n      id,`],
  ["      presentation: op === 'commitFrontier' ? undefined : presentation(),","      presentation: n08Presentation,"],
  ['  if (message.presentation) message = { ...message, presentation: { ...message.presentation,',
   `  const n08Reply=${o}.requestId!==0&&${o}.requestId===message.id;if(n08Reply)${o}.mark(35);\n  if (message.presentation) message = { ...message, presentation: { ...message.presentation,`],
  ['  const buffer = nativeWorkerRenderBuffer(message.presentation?.render);',
   `  if(n08Reply)${o}.mark(36);const buffer = nativeWorkerRenderBuffer(message.presentation?.render);`],
  ['  port.postMessage(message, buffer ? [buffer] : []);',
   `  if(n08Reply)${o}.mark(37);port.postMessage(message, buffer ? [buffer] : []);if(n08Reply)${o}.mark(38);`],
  ['    replyError(id, error);\n  }\n});',`    replyError(id, error);\n  }finally{if(op==='advanceSummary')${o}.finishRequest(id);}\n});`],
  ['        uiStateEncoder = new NativeUiStateEncoder();\n        break;',
   `        uiStateEncoder = new NativeUiStateEncoder();${o}.sealToFile();\n        break;`],
 ],
 'native-runtime-client.ts':[
  ['type Pending = {\n  frame: string;','type Pending = {\n  n08Request?:number;\n  frame: string;'],
  ['    let frame: string;\n    let bytes: number;',`    const n08Request=${o}?.nativeRequest(command)??0;\n    let frame: string;\n    let bytes: number;`],
  ['      this.#queue.push({\n        frame,',`      this.#queue.push({\n        n08Request,\n        frame,`],
  ['      this.#dispatch();\n    }) as Promise<T>;',`      ${o}?.markRequest(n08Request,41);this.#dispatch();\n    }) as Promise<T>;`],
  ['    this.#child.stdin.write(next.frame);',`    ${o}?.markRequest(next.n08Request,42);this.#child.stdin.write(next.frame);${o}?.markRequest(next.n08Request,43);`],
  ['    let rawFrame: string;',`    const n08Request=this.#active.n08Request??0;${o}?.markRequest(n08Request,44,this.#outputBytes);\n    let rawFrame: string;`],
  ['      scanned =\n',`      ${o}?.markRequest(n08Request,45);scanned =\n`],
  ['      reply = scanned ? { ok: true } : JSON.parse(rawFrame);',`      reply = scanned ? { ok: true } : JSON.parse(rawFrame);${o}?.markRequest(n08Request,46);`],
  ['      active.resolve(active.frameOnly ? rawFrame : result);',`      ${o}?.markRequest(active.n08Request,47);active.resolve(active.frameOnly ? rawFrame : result);`],
 ],
 'native-project-session.ts':[
  ["    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);\n    if (",
   `    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);${o}?.mark(48);\n    if (`],
  ['    this.#commitLedger?.record(result);',`    ${o}?.mark(49);this.#commitLedger?.record(result);`],
  ['      if (!envelope && result.failure === null && this.#render &&',`      ${o}?.mark(50);if (!envelope && result.failure === null && this.#render &&`],
  ['      if (envelope && combined) {',`      ${o}?.mark(51);if (envelope && combined) {`],
  ['    this.#identity = { ...current, tick: result.next_tick };',`    ${o}?.mark(52);this.#identity = { ...current, tick: result.next_tick };`],
  ['    this.#failed = result.failure !== null;\n    return result;',`    this.#failed = result.failure !== null;${o}?.mark(53);\n    return result;`],
 ],
};
