/** Passive diagnostics on the current ordinary renderer. Production is unchanged. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {installCadenceObserver} from './cadence-observer.mjs';
const contract=resolve('docs/development/contracts/N08-CADENCE-BROWSER-WINDOW.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
let code=readFileSync(source,'utf8');
const event="(globalThis as any).__n08Cadence";
const patches={
  'viewport-presentation-scheduler.ts':[
    ['  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;',`  let traceFrame=0,traceTask=0;let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;`],
    ['    if (task !== undefined) clock.cancelTask(task);',`    if (task !== undefined){${event}?.event('task-cancel',traceTask);clock.cancelTask(task);}`],
    ['    task = clock.task(() => {',`    traceTask=${event}?.next()??0;${event}?.event('task-queue',traceTask,attempts===0?0:4);task = clock.task(() => {const currentTask=traceTask;${event}?.event('task-start',currentTask);`],
    ["      try { if (callbacks.prepare() === 'pending') prepare(); }",`      try { const result=callbacks.prepare();${event}?.event('prepare-result',currentTask,result==='pending'?0:result==='ready'?1:2);if(result==='pending')prepare(); }`],
    ['      catch (error) { callbacks.failed(error); }',`      catch (error) { callbacks.failed(error); }finally{${event}?.event('task-end',currentTask);}`],
    ['    frame = clock.frame(() => {',`    traceFrame=${event}?.next()??0;${event}?.event('raf-queue',traceFrame);frame = clock.frame(() => {const currentFrame=traceFrame;${event}?.event('raf-start',currentFrame);`],
    ['      if (callbacks.needsFrame()) { request(); prepare(); }',`      if (callbacks.needsFrame()) { request(); prepare(); }${event}?.frameEnd(currentFrame);`],
    ['      if (frame !== undefined) clock.cancelFrame(frame);',`      if (frame !== undefined){${event}?.event('raf-cancel',traceFrame);clock.cancelFrame(frame);}`],
  ],
  'viewport-draw-observation.ts':[
    ['    const started = performance.now();',`    const traceDraw=${event}?.next()??0;${event}?.event('draw-begin',traceDraw,candidate.tick);const started = performance.now();`],
    ['        const ordinal = this.#frames.length + 1;',`        ${event}?.event('draw-success',traceDraw,drawn.tick,reusedPixels?1:0);const ordinal = this.#frames.length + 1;`],
    ['      pending: () => { if (settle()) this.#pending++; },',`      pending: () => { if (settle()){${event}?.event('draw-pending',traceDraw,candidate.tick);this.#pending++;} },`],
    ["      failed: () => { if (settle()) { this.#failedDraws++; this.#invalid('DRAW_FAILED'); } },",`      failed: () => { if (settle()) {${event}?.event('draw-failed',traceDraw,candidate.tick);this.#failedDraws++;this.#invalid('DRAW_FAILED');} },`],
  ],
  'controller-gpu-candidate.ts':[
    ['  private sync:WebGLSync|null=null;',`  private readonly cadenceId=${event}?.next()??0;private sync:WebGLSync|null=null;`],
    ['      gl.flush();',`      gl.flush();${event}?.event('fence-submit',this.cadenceId,this.timeoutPolicy==='pending'?1:0);`],
    ['      const status=this.gl.clientWaitSync(this.sync!,0,0);',`${event}?.event('fence-poll-begin',this.cadenceId);const status=this.gl.clientWaitSync(this.sync!,0,0);${event}?.event('fence-poll-end',this.cadenceId,status);`],
    ['      const error=this.gl.getError();',`${event}?.event('fence-error-begin',this.cadenceId);const error=this.gl.getError();${event}?.event('fence-error-end',this.cadenceId,error);`],
  ],
  'webgl3d-renderer.ts':[
    ["    if(previous.fence.poll(previous.fence.identity).status==='pending')return false;",`    if(previous.fence.poll(previous.fence.identity).status==='pending'){${event}?.event('backpressure',${event}?.next()??0,previous.input.snapshot.tick,input.snapshot.tick);return false;}`],
  ],
};
const hook=`const diagnosticPatches=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];if(diagnosticPatches){for(const[before,after]of diagnosticPatches){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,()=>after);}return code;}\n`;
const append=';('+installCadenceObserver.toString()+')();';
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
const extra=`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});\nreplace('const edits = [];',${JSON.stringify('const edits = [];'+[import.meta.filename,resolve('scripts/engine-product/cadence-observer.mjs'),contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join(''))});\n`;
code=code.replace(anchor,()=>extra+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cadence-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,append,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
