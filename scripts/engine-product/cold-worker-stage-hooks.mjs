const hook='(globalThis as unknown as {__n08WorkerStage:(kind:number,start:number,end:number,tick:number)=>void}).__n08WorkerStage';
const optional='(globalThis as unknown as {__n08WorkerStage?:(kind:number,start:number,end:number,tick:number)=>void}).__n08WorkerStage?.';
const main='(globalThis as unknown as {__n08ScheduleTrace:(kind:number,start:number,end:number,tick:number)=>void}).__n08ScheduleTrace';
export const kinds={10:'worker-native-request',11:'worker-projection',12:'worker-pose-completion',13:'worker-presentation',14:'worker-reply-prepare',15:'worker-native-parse',16:'worker-native-dispatch',17:'worker-pipe-write',18:'worker-pipe-arrival'};
export const transforms=[
 {file:'studio/workspace/runtime-session-worker.ts',edits:[
  ['let commitCutId = 0;',`let commitCutId = 0;let n08WorkerRows:number[][]=[];let n08WorkerDropped=0;${hook}=(kind,start,end,tick)=>{if(n08WorkerRows.length<64)n08WorkerRows.push([kind,start,end,tick]);else n08WorkerDropped++;};`],
  ['function presentation(): NativeHostPresentation | undefined {','function presentation(): NativeHostPresentation | undefined {const n08Started=performance.now();try{'],
  ['    work: session.renderWork,\n  };\n}',`    work: session.renderWork,\n  };\n}finally{${hook}(13,n08Started,performance.now(),session?.tick??0);}}`],
  ['function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {','function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {const n08PrepareStarted=performance.now();'],
  ['  port.postMessage(message, buffer ? [buffer] : []);',`${hook}(14,n08PrepareStarted,performance.now(),Number(message.tick??0));message={...message,n08WorkerStages:{origin:performance.timeOrigin,rows:n08WorkerRows,dropped:n08WorkerDropped}};n08WorkerRows=[];n08WorkerDropped=0;port.postMessage(message, buffer ? [buffer] : []);`],
 ]},
 {file:'studio/runtime-host/native-project-session.ts',edits:[
  ['    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;','    const n08RequestStarted=performance.now();let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;'],
  ['    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);',`    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);${hook}(10,n08RequestStarted,performance.now(),result.next_tick);`],
  ['    this.#commitLedger?.record(result);','    this.#commitLedger?.record(result);const n08ProjectionStarted=performance.now();'],
  ['      if (envelope && combined) {',`${hook}(11,n08ProjectionStarted,performance.now(),result.next_tick);const n08PoseStarted=performance.now();\n      if (envelope && combined) {`],
  ['        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});',`        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});\n      ${hook}(12,n08PoseStarted,performance.now(),result.next_tick);`],
 ]},
 {file:'studio/runtime-host/adapters/native-runtime-client.ts',edits:[
  ['    this.#child.stdin.write(next.frame);',`    const n08DispatchStarted=performance.now();this.#child.stdin.write(next.frame);${optional}(16,n08DispatchStarted,performance.now(),this.#work.dispatchedRequests);`],
  ['    let rawFrame: string;','    const n08ParseStarted=performance.now();let rawFrame: string;'],
  ['    const active = this.#active;',`${optional}(15,n08ParseStarted,performance.now(),this.#work.dispatchedRequests);\n    const active = this.#active;`],
 ]},
 {file:'studio/runtime-host/worker-native-pipe-process.ts',edits:[
  ['  #pid: number | undefined;','  #pid: number | undefined;\n  #n08Ordinal=0;'],
  ['    try { return this.#io!.write(frame); }',`    try {const start=performance.now(),ordinal=++this.#n08Ordinal;const result=this.#io!.write(frame);${hook}(17,start,performance.now(),ordinal);return result;}`],
  ["          socket.on('data', (chunk: Buffer) => {",`          socket.on('data', (chunk: Buffer) => {if(index===0){const now=performance.now();${hook}(18,now,now,this.#n08Ordinal);}`],
 ]},
 {file:'studio/runtime-host/native-session-host.ts',edits:[
  ["      case 'reply': {const n08ReplyStart=performance.now();",`      case 'reply': {const n08ReplyStart=performance.now();const n08Phases=(message as unknown as {n08WorkerStages?:{origin:number,rows:number[][],dropped:number}}).n08WorkerStages;if(n08Phases){if(n08Phases.dropped||n08Phases.rows.length>64||!Number.isFinite(n08Phases.origin))throw Error('N08_WORKER_STAGE_BOUND');const offset=n08Phases.origin-performance.timeOrigin;for(const row of n08Phases.rows){if(row.length!==4||!row.every(Number.isFinite))throw Error('N08_WORKER_STAGE_ROW');${main}(row[0]!,row[1]!+offset,row[2]!+offset,row[3]!);}}`],
 ]},
];
