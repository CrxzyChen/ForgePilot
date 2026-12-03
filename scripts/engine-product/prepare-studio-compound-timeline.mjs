/** Source-bound diagnostic for the combined commit/pose path. */
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/prepare-studio-schedule-timeline.mjs');
const workerSource = resolve('scripts/engine-product/prepare-studio-receive-trace.mjs');
const contract = resolve('docs/development/contracts/N08-COMPOUND-TIMELINE.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/compound-timeline-adapter-'));
const workerText = readFileSync(workerSource, 'utf8');
const start = workerText.indexOf('const hook='), end = workerText.indexOf("const marker='const extra=`';", start);
assert(start > 0 && end > start);
const extracted = join(out, 'worker-hooks.mjs');
writeFileSync(extracted, workerText.slice(start, end) + '\nexport {edits};\n');
const edits = (await import(pathToFileURL(extracted).href)).edits.filter(item => !['studio/workspace/studio-command-registry.ts', 'studio/runtime-host/native-project-session.ts'].includes(item.file));
const hook = '(globalThis as unknown as {__n08WorkerTrace:(kind:string,start:number,end:number,tick:number)=>void}).__n08WorkerTrace';
// The same adapter also serves main-process UI clients; only the session Worker
// installs the bounded trace sink.
const optionalHook = '(globalThis as unknown as {__n08WorkerTrace?:(kind:string,start:number,end:number,tick:number)=>void}).__n08WorkerTrace?.';
const mainHook = '(globalThis as unknown as {__n08ScheduleTrace:(kind:number,start:number,end:number,id:number,aux?:number)=>void}).__n08ScheduleTrace';
edits.push({file: 'studio/runtime-host/native-project-session.ts', edits: [
  ['    const result = await this.#advance(\n      frames,', '    const n08AdvanceStarted=performance.now();const result = await this.#advance(\n      frames,'],
  ['    const { ticks, ...fields } = result;\n    const summary: NativeAdvanceSummary = {', `${hook}("worker-advance",n08AdvanceStarted,performance.now(),result.next_tick);\n    const { ticks, ...fields } = result;\n    const summary: NativeAdvanceSummary = {`],
  ['    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;', '    const n08RequestStarted=performance.now();let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;'],
  ['    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);', `    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);\n    ${hook}("worker-native-request",n08RequestStarted,performance.now(),result.next_tick);`],
  ['    this.#commitLedger?.record(result);', '    this.#commitLedger?.record(result);const n08ProjectionStarted=performance.now();'],
  ['      if (envelope && combined) {', `      ${hook}("worker-projection",n08ProjectionStarted,performance.now(),result.next_tick);const n08PoseCompletionStarted=performance.now();\n      if (envelope && combined) {`],
  ['        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});', `        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});\n      ${hook}("worker-pose-completion",n08PoseCompletionStarted,performance.now(),result.next_tick);`],
]});
edits.push({file: 'studio/runtime-host/adapters/native-runtime-client.ts', edits: [
  ['    this.#child.stdin.write(next.frame);', `    const n08DispatchStarted=performance.now();this.#child.stdin.write(next.frame);${optionalHook}("worker-native-dispatch",n08DispatchStarted,performance.now(),this.#work.dispatchedRequests);`],
  ['    let rawFrame: string;', '    const n08ParseStarted=performance.now();let rawFrame: string;'],
  ['    const active = this.#active;', `    ${optionalHook}("worker-native-parse",n08ParseStarted,performance.now(),this.#work.dispatchedRequests);\n    const active = this.#active;`],
]});
const worker = edits.find(item => item.file === 'studio/workspace/runtime-session-worker.ts');
const post = worker.edits.findIndex(([before]) => before.startsWith('function postReply('));
assert(post >= 0);
worker.edits[post][1] = worker.edits[post][0] + 'const n08ReplyPrepareStarted=performance.now();';
worker.edits.push(['  port.postMessage(message, buffer ? [buffer] : []);', `${hook}("worker-reply-prepare",n08ReplyPrepareStarted,performance.now(),Number(message.tick??0));message={...message,n08Phases:{timeOrigin:performance.timeOrigin,rows:n08Rows,dropped:n08Dropped}};n08Rows=[];n08Dropped=0;const n08PostStarted=performance.now();port.postMessage(message, buffer ? [buffer] : []);${hook}("worker-post-message",n08PostStarted,performance.now(),Number(message.tick??0));`]);
const main = edits.find(item => item.file === 'studio/runtime-host/native-session-host.ts');
main.edits.push(
  ['  #bridgeBytes = 0;', '  #bridgeBytes = 0;\n  #n08NativeOrdinal = 0;'],
  ['        this.#child?.stdin.write(message.frame);', `        {const n08Started=performance.now(),n08Ordinal=++this.#n08NativeOrdinal;this.#child?.stdin.write(message.frame);${mainHook}(23,n08Started,performance.now(),n08Ordinal,message.frame.length);}`],
  ["          child[stream].on('data', (chunk: Buffer) => {", "          child[stream].on('data', (chunk: Buffer) => {const n08ForwardStarted=performance.now(),n08Bytes=chunk.byteLength;"],
  ['                [data.buffer],\n              );', `                [data.buffer],\n              );if(stream==='stdout')${mainHook}(24,n08ForwardStarted,performance.now(),this.#n08NativeOrdinal,n08Bytes);`],
);
const kinds = {'worker-pose-inflate': 7, 'worker-pose-admission': 8, 'worker-pose-decode': 9, 'worker-presentation': 10,
  'worker-advance': 12, 'worker-native-request': 13, 'worker-projection': 14, 'worker-pose-completion': 15,
  'main-render-accept': 16, 'main-reply-accept': 17, 'worker-reply-prepare': 20, 'worker-post-message': 21,
  'worker-native-parse': 22, 'worker-native-dispatch': 26};
let code = readFileSync(source, 'utf8');
function replace(before, after) {assert.equal(code.split(before).length, 2, before); code = code.replace(before, after);}
replace('const init=', 'let init=');
replace('let n08seen=0;', 'let n08seen=0,n08Frozen=false;');
replace('=>{const sequence=n08seen++,at=', '=>{if(n08Frozen)return;const sequence=n08seen++,at=');
replace('n08ring[at+5]=aux;};', 'n08ring[at+5]=aux;if(kind===5)n08Frozen=true;};');
replace('capacity:n08cap,seen:n08seen,', 'capacity:n08cap,seen:n08seen,frozenAtOverload:n08Frozen,');
const marker = 'const extra=`';
replace(marker, `for(const item of ${JSON.stringify(edits)}){const existing=transforms.find(x=>x.file===item.file);if(existing)existing.edits.push(...item.edits);else transforms.push(item);}\ninit+=${JSON.stringify(`const n08WorkerKinds=${JSON.stringify(kinds)};globalThis.__n08QueryTrace=(kind,start,end,tick)=>{const code=n08WorkerKinds[kind];if(!code)throw Error('N08_WORKER_KIND');globalThis.__n08ScheduleTrace(code,start,end,tick);};`)};\n` + marker);
replace("6:'pulse-gap'}", "6:'pulse-gap'," + Object.entries({...kinds, 'main-native-stdin-write': 23, 'main-native-stdout-forward': 24}).map(([name, id]) => id + ':' + JSON.stringify(name)).join(',').replaceAll('"', "'") + '}');
replace('[source,contract,import.meta.filename]', '[source,contract,import.meta.filename,' + [workerSource, contract, import.meta.filename].map(p => JSON.stringify(p.replaceAll('\\', '/'))).join(',') + ']');
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, prefix, _q, path) => prefix + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const generated = join(out, 'prepare.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({source, sourceSha256: hashFile(source), workerSource, workerSourceSha256: hashFile(workerSource), contract, contractSha256: hashFile(contract), generated, generatedSha256: hashFile(generated), extracted, extractedSha256: hashFile(extracted), kinds, edits}, null, 2));
await import(pathToFileURL(generated).href);
