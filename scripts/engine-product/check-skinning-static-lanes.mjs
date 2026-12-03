/** Same strict GPU assertions, comparing the frozen original to static component access. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-joint-matrix-reuse-gpu.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('N08-JOINT-MATRIX-REUSE.json','N08-SKINNING-STATIC-LANES.json');
replace("'joint-matrix-reuse-gpu'","'skinning-static-lanes-gpu'");
replace('estimatedCandidateReads+=1+ids.slice(1).filter(n=>n!==ids[0]).length','estimatedCandidateReads+=8');
replace('[import.meta.filename,contract,','[import.meta.filename,'+JSON.stringify(import.meta.filename)+',contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/skinning-static-lanes-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
