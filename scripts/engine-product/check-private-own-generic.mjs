/** Preserve the old oracle failure and separately compare today's exact baseline. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['historical-before','current-baseline'].includes(mode));
const contract=resolve('docs/development/contracts/N08-PRIVATE-OWN-TRAVERSAL.json'),spec=JSON.parse(readFileSync(contract,'utf8')),row=spec.sources[0];assert.equal(hashFile(row.snapshot),row.sha256);
const source=resolve('scripts/engine/check-r15-studio-immutable-traversal.ts');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace(mode==='historical-before'?"readFileSync(production,'utf8'),'current'":"readFileSync(frozen,'utf8'),'original'",'readFileSync('+JSON.stringify(row.snapshot)+",'utf8'),"+(mode==='historical-before'?"'current'":"'original'"));
replace("'R15','r15-render-animation/1','studio-immutable-traversal','CONSTRUCTION'","'N08','engine-product-development/1','private-own-generic-"+mode+"','GENERIC_EAGER_ACCESSOR_FAILURE_BASELINE_PARITY'");
replace("['scripts/engine/check-r15-studio-immutable-traversal.ts'",'['+[import.meta.filename,contract,row.snapshot].map(JSON.stringify).join(',')+",'scripts/engine/check-r15-studio-immutable-traversal.ts'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/private-own-generic-'+mode+'-')),generated=join(out,'check.ts');writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),mode,contract,baseline:row,edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
