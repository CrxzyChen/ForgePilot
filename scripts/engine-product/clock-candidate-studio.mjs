/** Current ordinary bundles and the unchanged 120-input publication/pixel oracle. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['prepare','capture'].includes(mode));
const contract=resolve('docs/development/contracts/N08-CLOCK-CANDIDATE-RUNTIME.json');
const source=resolve(mode==='prepare'?'scripts/engine-product/prepare-studio-engine-profile.mjs':'artifacts/engine-product/N08/input-diagnostics-off-adapter-9HwI6k/capture.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
if(mode==='prepare'){
 const before='(window as unknown as {__n08Tick:number}).__n08Tick=next.tick;';
 const after=(before+`(globalThis as any).__n08InputObserverVersion='n08-input-publication-gate/1';(globalThis as any).__n08CurrentSession=next.sessionId;(globalThis as any).__n08CurrentGeneration=next.generation;if(inputCommitted){(globalThis as any).__n08InputCommit={sessionId:next.sessionId,generation:next.generation,auditId:next.nativeInput?.id,sequence:next.nativeInput?.applied,tick:next.tick};}else{const prior=(globalThis as any).__n08InputCommit;if(prior&&(prior.sessionId!==next.sessionId||prior.generation!==next.generation||prior.auditId!==next.nativeInput?.id))(globalThis as any).__n08InputCommit=undefined;}`).replaceAll("'",'"');
 replace(before,after);
}else{
 replace("'selection-animation-key-ordinary','ORDINARY120_SELECTION_KEY_FULL_UPPER_BOUND'","'clock-candidate-ordinary','ORDINARY120_TYPED_CLOCK_FULL_UPPER_BOUND'");
 replace('[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${JSON.stringify(source)},${JSON.stringify(contract)},`);
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/clock-studio-'+mode+'-adapter-')),generated=join(out,mode+'.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({identity:'n08-clock-studio-method/1',mode,source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated),frozenBeforeRun:true},null,2));
await import(pathToFileURL(generated).href);
