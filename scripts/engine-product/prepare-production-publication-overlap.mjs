/** Observe the ordinary production publication owner without replacing its behavior. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/production-overlap-build-adapter-')),records=[];
const owner=resolve('studio/workspace/committed-publication-owner.ts'),contract=resolve('docs/development/contracts/N08-PRODUCTION-PUBLICATION-OVERLAP.json');
const hook='(globalThis as any).__n08ScheduleTrace';
const control={file:'studio/workspace/runtime-control-service.ts',edits:[
 ['    this.#publication = new CommittedPublicationOwner(publish, error => {',`    this.#publication = new CommittedPublicationOwner(value=>{const started=performance.now();try{publish(value);}finally{${hook}(20,started,performance.now(),value.tick);}}, error => {`],
 ['    this.#busy = pending;','    this.#busy = pending;const n08Dispatched=performance.now();'+hook+'(21,n08Dispatched,n08Dispatched,first+count);'],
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
 replace('[contract,earlySource,import.meta.filename]','[contract,earlySource,import.meta.filename,'+[contract,owner,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+']');
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),owner,ownerSha256:hashFile(owner),control,records},null,2));
await import(pathToFileURL(presentation).href);
