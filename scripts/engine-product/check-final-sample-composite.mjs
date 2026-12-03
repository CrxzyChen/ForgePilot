/** Retain original composition assertions and compare both default AA modes. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine/check-r15-owned-final-composite-gpu.ts');
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('let comparisons=0,ownedAfterDispose=0;const contexts=[];','let comparisons=0,ownedAfterDispose=0,pairedComparisons=0;const contexts=[],parity=new Map();');
replace('for(const options of [','for(const antialias of [true,false])for(const options of [');
replace('...options,antialias:false,preserveDrawingBuffer:true','...options,antialias,preserveDrawingBuffer:true');
replace("check(gl.getError()===gl.NO_ERROR,'actual driver error');comparisons+=2;",`check(gl.getError()===gl.NO_ERROR,'actual driver error');comparisons+=2;
   const key=JSON.stringify([options,w,h,alpha,flip]);if(antialias)parity.set(key,Array.from(actual));else{check(parity.has(key)&&same(parity.get(key),Array.from(actual)),'Default AA changed resolved scene pixels');pairedComparisons++;}
   check(gl.getContextAttributes().antialias===antialias,'Requested default AA not installed');check(selected.samples>0,'Scene MSAA missing');check(gl.getParameter(gl.SAMPLES)===(antialias?selected.samples:0),'Unexpected default sample count');`);
replace('contexts.push({actual:gl.getContextAttributes(),','contexts.push({antialias,sceneSamples:selected.samples,actual:gl.getContextAttributes(),');
replace("return{status:'PASS',contexts,comparisons,ownedAfterDispose,", "return{status:'PASS',contexts,comparisons,pairedComparisons,ownedAfterDispose,");
replace("'R15','r15-render-animation/1','owned-final-composite-gpu','ACTUAL_FROZEN_ORIGINAL_COMPOSITION_AND_OWNER_FINAL_ENTRY_NOT_PARENT_PERFORMANCE'","'N08','engine-product-development/1','final-sample-composite','ACTUAL_ALPHA_FLIP_RESIZE_AND_DEFAULT_SAMPLE_EQUIVALENCE'");
replace('assert.equal(r.contexts.length,3);assert.equal(r.comparisons,72);','assert.equal(r.contexts.length,6);assert.equal(r.comparisons,144);assert.equal(r.pairedComparisons,36);');
replace("['scripts/engine/check-r15-owned-final-composite-gpu.ts'",'['+JSON.stringify(import.meta.filename)+',"docs/development/contracts/N08-FINAL-SAMPLE-REUSE.json",\'scripts/engine/check-r15-owned-final-composite-gpu.ts\'');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/final-sample-composite-adapter-')),generated=join(out,'check.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
