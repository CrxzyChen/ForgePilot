/** Diagnostic-only subdivision of the actual ordinary host/worker/native round trip. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-REQUEST-STAGES.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const source=resolve('scripts/engine-product/input-stage-refresh.mjs');
const hook='(globalThis as any).__n08RequestStage?.';
const transforms=[
 {file:'studio/runtime-host/native-session-host.ts',append:`
const n08Requests:any[]=[],n08Sent=new Map<number,{at:number,op:string}>();let n08RequestOverflow=0;
(globalThis as any).__n08RequestReport=()=>({identity:'n08-input-request-stages/1',rows:n08Requests,overflow:n08RequestOverflow,clock:'main performance.now; worker intervals independently timed'});
`,edits:[
 ["      this.#worker!.postMessage({ kind: 'request', id, op, args });","      if(op==='advanceSummary'||op==='advancePersistent')n08Sent.set(id,{at:performance.now(),op});\n      this.#worker!.postMessage({ kind: 'request', id, op, args });"],
 ["      case 'reply': {","      case 'reply': {const n08Received=performance.now();"],
 ['            pending.resolve(value);',`            const n08SentRow=n08Sent.get(message.id);if(n08SentRow){n08Sent.delete(message.id);if(n08Requests.length<8192)n08Requests.push({id:message.id,op:n08SentRow.op,tick:message.tick,session:message.presentation?.identity.session,sent:n08SentRow.at,received:n08Received,finished:performance.now(),worker:(message as any).n08Request});else n08RequestOverflow++;}\n            pending.resolve(value);`],
 ]},
 {file:'studio/workspace/runtime-session-worker.ts',append:`
let n08Active=false,n08Started=0,n08Rows:any[]=[];let n08Overflow=0;
(globalThis as any).__n08RequestStage=(stage:string,start:number,end:number)=>{if(!n08Active)return;if(n08Rows.length<32)n08Rows.push({stage,start,end});else n08Overflow++;};
`,edits:[
 ['  const { id, op, args } = message;',"  const { id, op, args } = message; if(op==='advanceSummary'||op==='advancePersistent'){n08Active=true;n08Started=performance.now();n08Rows=[];n08Overflow=0;}"],
 ['function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {','function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {const n08Pack=performance.now();'],
 ['  port.postMessage(message, buffer ? [buffer] : []);',`  if(n08Active){${hook}('reply-pack',n08Pack,performance.now());message={...message,n08Request:{started:n08Started,finished:performance.now(),rows:n08Rows,overflow:n08Overflow}};n08Active=false;}\n  port.postMessage(message, buffer ? [buffer] : []);`],
 ["      presentation: op === 'commitFrontier' ? undefined : presentation(),",`      presentation: op === 'commitFrontier' ? undefined : (()=>{const start=performance.now();try{return presentation();}finally{${hook}('presentation',start,performance.now());}})(),`],
 ]},
 {file:'studio/runtime-host/native-project-session.ts',edits:[
 ['    let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;','    const n08RequestStarted=performance.now();let envelope: ReturnType<typeof nativeAdvanceControllerEnvelope> | undefined;'],
 ['    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);',`    } else result = await this.#client.request<NativeAdvance>(command, captureReplyFrame);\n    ${hook}('native-request',n08RequestStarted,performance.now());const n08AdmissionStarted=performance.now();`],
 ['    this.#commitLedger?.record(result);',`    this.#commitLedger?.record(result);${hook}('admission',n08AdmissionStarted,performance.now());const n08ProjectionStarted=performance.now();`],
 ['      if (envelope && combined) {',`      ${hook}('projection',n08ProjectionStarted,performance.now());const n08PoseStarted=performance.now();\n      if (envelope && combined) {`],
 ['        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});',`        await this.#refreshControllerPoses(this.#render, this.#projection!, {...current,tick:result.next_tick});\n      ${hook}('pose-admission',n08PoseStarted,performance.now());`],
 ]},
 {file:'studio/runtime-host/adapters/native-runtime-client.ts',edits:[
 ['    this.#child.stdin.write(next.frame);',`    (this as any).__n08Dispatch=performance.now();this.#child.stdin.write(next.frame);`],
 ['    let rawFrame: string;',`    ${hook}('native-wait', (this as any).__n08Dispatch,performance.now());const n08Parse=performance.now();let rawFrame: string;`],
 ['    const active = this.#active;',`    ${hook}('native-parse',n08Parse,performance.now());\n    const active = this.#active;`],
 ]},
];
const requestHook=`for(const item of ${JSON.stringify(transforms)})if(resolve(file)===resolve(item.file)){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of item.edits){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}if(item.append){edits.push({path:resolve(file),append:item.append});code+=item.append;}return code;}\n`;
let code=readFileSync(source,'utf8');
const marker="const host=derive('host.mjs','scripts/engine-product/input-host-stages.mjs',replace=>{";assert.equal(code.split(marker).length,2);
const flushBefore="__n08WriteInputStages(out+'/input-host-stages.json'";
const flushAfter="__n08WriteInputStages(out+'/input-host-requests.json',JSON.stringify((globalThis as any).__n08RequestReport()));__n08WriteInputStages(out+'/input-host-stages.json'";
code=code.replace(marker,marker+'\n'+`replace('  const hostHook=',${JSON.stringify('  const requestHook='+JSON.stringify(requestHook)+';\n  const hostHook=requestHook+')});\nreplace(${JSON.stringify(flushBefore)},${JSON.stringify(flushAfter)});\n`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-request-stages-adapter-')),generated=join(out,'run.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),transforms,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
