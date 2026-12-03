/** Preserve all existing parity assertions and add exact source-read accounting. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-render-projection-ownership.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("import {NativeRenderProjection} from '../../studio/presentation/native-render-projection.ts';",'');
replace('render-projection-before-1txnfqra','projection-read-before-a797lcll');
replace('studio-commit-clock-build-qJSmSC','studio-commit-clock-build-l5QO0r');
replace("const oldPath=join(out,'before.ts');",`function instrument(text){
 const patches=[['  #converted = 0;','  #converted = 0; #n08MetadataWrites=0; #n08DynamicReads=0; #n08TypeReads=0; get n08ReadWork(){return {metadataWrites:this.#n08MetadataWrites,dynamicReads:this.#n08DynamicReads,typeReads:this.#n08TypeReads};} n08Metadata(id:string){return structuredClone(this.#metadata.get(id));}'],
 ['this.#metadata.set(objectId, {','(this.#n08MetadataWrites++,this.#metadata).set(objectId, {'],
 ['const prior = previous.drawables[0]!;','this.#n08DynamicReads++; const prior = previous.drawables[0]!;']];
 for(const [before,after]of patches){assert.equal(text.split(before).length,2,before);text=text.replace(before,after);}
 assert.equal(text.split('world.componentTypes(').length,3);return text.replaceAll('world.componentTypes(','(this.#n08TypeReads++,world).componentTypes(');
}
const oldPath=join(out,'before.ts');`);
replace("rewrite(readFileSync(frozen.snapshot,'utf8'))","rewrite(instrument(readFileSync(frozen.snapshot,'utf8')))");
replace("rewrite(readFileSync(frozen.source,'utf8'))","rewrite(instrument(readFileSync(frozen.source,'utf8')))");
replace('const {drawableOrderIndices}=','const {drawableOrderIndices,NativeRenderProjection}=');
replace("'render-projection-ownership','FROZEN_450TICK_EQUALITY_ORDER_WORK_AND_INVALIDATION_NOT_QUALIFICATION'","'projection-source-reads','FROZEN_450TICK_EQUALITY_EXACT_UNUSED_READS_METADATA_REUSE_NOT_QUALIFICATION'");
replace('rows.push({tick,work:projections[1].displayListWork});','rows.push({tick,work:projections[1].displayListWork,readWork:projections.map(p=>p.n08ReadWork)});');
replace('return{path,ticks:450,completeFrames:451,',`const readWork=projections.map(p=>p.n08ReadWork),typeReads=readWork.map(w=>w.typeReads);assert.equal(typeReads[0]-typeReads[1],readWork[1].dynamicReads);assert(readWork[1].dynamicReads>0);
  assert.equal(readWork[1].metadataWrites,rows[0].readWork[1].metadataWrites);assert(readWork[0].metadataWrites>readWork[1].metadataWrites);
  return{path,typeReads,readWork,ticks:450,completeFrames:451,`);
replace('assert.deepEqual(pair[0].error,pair[1].error);','assert.deepEqual(pair[0].error,pair[1].error);assert.deepEqual(pair[0].n08Metadata(object),pair[1].n08Metadata(object));');
replace('s=>{s.metadata.local.order=77;}',"s=>{s.metadata.local.name='renamed-native-object';},s=>{s.metadata.local.order=-0;},s=>{s.metadata.local.order=77;}");
replace("'docs/development/contracts/N08-RENDER-PROJECTION-OWNERSHIP.json'","'docs/development/contracts/N08-PROJECTION-SOURCE-READS.json',"+[source,import.meta.filename].map(p=>JSON.stringify(p)).join(','));
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/projection-read-check-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
