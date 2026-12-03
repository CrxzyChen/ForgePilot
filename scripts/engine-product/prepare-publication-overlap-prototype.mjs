/** Build an isolated ordinary app with one-slot publication overlap instrumentation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/publication-overlap-build-adapter-')),records=[];
const prototype=resolve('scripts/engine-product/deferred-publication-prototype.ts'),contract=resolve('docs/development/contracts/N08-PUBLICATION-OVERLAP-PROTOTYPE.json');
const hook='(globalThis as any).__n08ScheduleTrace';
const control={file:'studio/workspace/runtime-control-service.ts',edits:[
 ["import { NativeUiSessionOwnerV2 }",`import {DeferredPublication} from ${JSON.stringify(prototype.replaceAll('\\','/'))};\nimport { NativeUiSessionOwnerV2 }`],
 ['  readonly #publish: (summary: RuntimeSessionSummary) => void;','  #n08Scheduled=false; #n08Deferred=false; readonly #n08Publication:DeferredPublication<RuntimeSessionSummary>;\n  readonly #publish: (summary: RuntimeSessionSummary) => void;'],
 ['    this.#publish = publish;',`    this.#n08Publication=new DeferredPublication(value=>{const started=performance.now();try{publish(value);}finally{${hook}(20,started,performance.now(),value.tick);}},error=>{try{this.#recordFailure(error);}catch{}});\n    this.#publish=value=>this.#n08Publication.publish(value,this.#n08Deferred);`],
 ['    const advancing = this.#advanceAdmitted(count);','    this.#n08Scheduled=scheduled;\n    const advancing = this.#advanceAdmitted(count);'],
 ['    finally { if (this.#advancing === advancing) this.#advancing = undefined; }','    finally { if (this.#advancing === advancing) {this.#advancing = undefined;this.#n08Scheduled=false;} }'],
 ['    this.#busy = pending;','    this.#busy = pending;const n08Dispatched=performance.now();'+hook+'(21,n08Dispatched,n08Dispatched,first+count);this.#n08Publication.flush();'],
 ['try{this.#emit();}finally{','try{this.#n08Deferred=this.#n08Scheduled&&this.#status===\'running\';this.#emit();}finally{this.#n08Deferred=false;'],
 ['  async stop(): Promise<void> {','  async stop(): Promise<void> {this.#n08Publication.flush();'],
 ]};
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;}
const native=derive('native',resolve('scripts/engine-product/prepare-cold-native-stages.mjs'),replace=>{
 replace("['--trace-compound-cost']","['--trace-compound-cost','--trace-compound-after-tick=100']");
 replace('const edits=[','const edits=['+JSON.stringify(control)+',');
 replace('init+=${JSON.stringify(init)};',"init=init.replace('const n08cap=4096','const n08cap=131072');init+=${JSON.stringify(init)};");
 replace('export {kinds,transforms};',"kinds[20]='actual-publication';kinds[21]='next-request-posted';export {kinds,transforms};");
});
const presentation=derive('presentation',resolve('scripts/engine-product/prepare-presentation-load-control.mjs'),replace=>{
 replace("resolve('scripts/engine-product/prepare-cold-native-stages.mjs')",JSON.stringify(native));
 replace('[contract,earlySource,import.meta.filename]','[contract,earlySource,import.meta.filename,'+[contract,prototype,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+']');
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),prototype,prototypeSha256:hashFile(prototype),control,records},null,2));
await import(pathToFileURL(presentation).href);
