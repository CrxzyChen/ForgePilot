/** Extend the isolated scalar diagnostic into the worker/receiver boundary. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-query-trace.mjs');
const contract=resolve('docs/development/contracts/N08-WORKER-RECEIVE-PHASES.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receive-trace-adapter-'));
let code=readFileSync(source,'utf8');
const hook='(globalThis as unknown as {__n08QueryTrace:(kind:string,start:number,end:number,tick:number,debt?:number)=>void}).__n08QueryTrace';
const workerHook='(globalThis as unknown as {__n08WorkerTrace:(kind:string,start:number,end:number,tick:number)=>void}).__n08WorkerTrace';
const edits=[
  {file:'studio/runtime-host/adapters/native-animation-pose-transport.ts',edits:[
    ['  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity) {',`  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity) {const n08PoseStarted=performance.now();try{`],
    ['    const inflated = inflateRawSync(', '    const n08InflateStarted=performance.now();const inflated = inflateRawSync('],
    ['    values = inflated.buffer.buffer.slice(inflated.buffer.byteOffset,inflated.buffer.byteOffset+inflated.buffer.byteLength);',`    values = inflated.buffer.buffer.slice(inflated.buffer.byteOffset,inflated.buffer.byteOffset+inflated.buffer.byteLength);${workerHook}("worker-pose-inflate",n08InflateStarted,performance.now(),identity.tick);`],
    ['  const packet = ownTransferredPresentationNativeControllerRender(', '  const n08AdmissionStarted=performance.now();const packet = ownTransferredPresentationNativeControllerRender('],
    ['  const observation = packet.observation;',`${workerHook}("worker-pose-admission",n08AdmissionStarted,performance.now(),identity.tick);\n  const observation = packet.observation;`],
    ['  return packet;\n}',`  return packet;\n}finally{${workerHook}("worker-pose-decode",n08PoseStarted,performance.now(),identity.tick);}}`],
  ]},
  {file:'studio/workspace/studio-command-registry.ts',edits:[
    ['      return { ...structuredClone(metadata), runtime };',`      const n08MetadataStarted=performance.now();try{return { ...structuredClone(metadata), runtime };}finally{${hook}("query-metadata-clone",n08MetadataStarted,performance.now(),runtime.tick);}`],
  ]},
  {file:'studio/workspace/runtime-session-worker.ts',edits:[
    ['let commitCutId = 0;',`let commitCutId = 0;let n08Rows:Array<{kind:string,start:number,end:number,tick:number}>=[];let n08Dropped=0;${workerHook}=(kind,start,end,tick)=>{if(n08Rows.length<64)n08Rows.push({kind,start,end,tick});else n08Dropped++;};`],
    ['function presentation(): NativeHostPresentation | undefined {','function presentation(): NativeHostPresentation | undefined {const n08Started=performance.now();try{'],
    ['function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {',`function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {message={...message,n08Phases:{timeOrigin:performance.timeOrigin,rows:n08Rows,dropped:n08Dropped}};n08Rows=[];n08Dropped=0;`],
    ['    work: session.renderWork,\n  };\n}',`    work: session.renderWork,\n  };\n}finally{${workerHook}("worker-presentation",n08Started,performance.now(),session?.tick??0);}}`],
  ]},
  {file:'studio/runtime-host/native-project-session.ts',edits:[
    ['    const requests = copyNativeAnimationPoseRequests(port.poseRequests(world));','    const n08PoseRoundtripStarted=performance.now();const requests = copyNativeAnimationPoseRequests(port.poseRequests(world));'],
    ["    if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before controller publication.');\n    return () => {",`${workerHook}("worker-pose-roundtrip",n08PoseRoundtripStarted,performance.now(),current.tick);\n    if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before controller publication.');\n    return () => {`],
    ['    const result = await this.#advance(\n      frames,','    const n08AdvanceStarted=performance.now();const result = await this.#advance(\n      frames,'],
    ['    const { ticks, ...fields } = result;\n    const summary: NativeAdvanceSummary = {',`${workerHook}("worker-advance",n08AdvanceStarted,performance.now(),result.next_tick);\n    const { ticks, ...fields } = result;\n    const summary: NativeAdvanceSummary = {`],
    ['    const result = await this.#client.request<NativeAdvance>(', '    const n08RequestStarted=performance.now();const result = await this.#client.request<NativeAdvance>('],
    ['      captureReplyFrame,\n    );\n    if (',`      captureReplyFrame,\n    );\n    ${workerHook}("worker-native-request",n08RequestStarted,performance.now(),result.next_tick);\n    if (`],
    ['    this.#commitLedger?.record(result);','    this.#commitLedger?.record(result);const n08ProjectionStarted=performance.now();'],
    ['      if (poses) {',`      ${workerHook}("worker-projection",n08ProjectionStarted,performance.now(),result.next_tick);const n08PosesStarted=performance.now();\n      if (poses) {`],
    ['        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});',`        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});\n      ${workerHook}("worker-pose-completion",n08PosesStarted,performance.now(),result.next_tick);`],
  ]},
  {file:'studio/runtime-host/native-session-host.ts',edits:[
    ["      case 'reply': {",`      case 'reply': {const n08ReplyStarted=performance.now();const n08Phases=(message as unknown as {n08Phases?:{timeOrigin:number;rows:Array<{kind:string;start:number;end:number;tick:number}>;dropped:number}}).n08Phases;if(n08Phases){if(n08Phases.dropped)throw Error('N08_WORKER_TRACE_DROPPED');const offset=n08Phases.timeOrigin-performance.timeOrigin;for(const row of n08Phases.rows)${hook}(row.kind,row.start+offset,row.end+offset,row.tick);}`],
    ['              this.#render.apply(message.presentation.render,message.presentation.identity);',`              const n08RenderStarted=performance.now();this.#render.apply(message.presentation.render,message.presentation.identity);${hook}("main-render-accept",n08RenderStarted,performance.now(),message.tick);`],
    ['            pending.resolve(value);',`${hook}("main-reply-accept",n08ReplyStarted,performance.now(),message.tick);\n            pending.resolve(value);`],
  ]},
];
const marker='const extra=`';assert.equal(code.split(marker).length,2);
// Merge edits into an existing entry: the original transform returns after its
// first matching file, so duplicate entries would silently miss later edits.
code=code.replace(marker,`for(const item of ${JSON.stringify(edits)}){const existing=transforms.find(x=>x.file===item.file);if(existing)existing.edits.push(...item.edits);else transforms.push(item);}\n${marker}`);
assert.equal(code.split('queryRows.length<4096').length,2);code=code.replace('queryRows.length<4096','queryRows.length<65536');
const binding='bindings[${JSON.stringify(source)}]=hashFile(${JSON.stringify(source)});';
assert.equal(code.split(binding).length,2);
const self=import.meta.filename.replaceAll('\\','/'), contractBinding=contract.replaceAll('\\','/');
const poseContract='docs/development/contracts/N08-POSE-DECODE-PHASES.json';
code=code.replace(binding,`bindings[${JSON.stringify(self)}]=hashFile(${JSON.stringify(self)});bindings[${JSON.stringify(contractBinding)}]=hashFile(${JSON.stringify(contractBinding)});bindings[resolve('${poseContract}')]=hashFile('${poseContract}');`+binding);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
