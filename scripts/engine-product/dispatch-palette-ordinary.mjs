/** Same ordinary input observer; the candidate changes one admitted scan only. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['prepare','capture'].includes(mode));
const arm=mode==='prepare'?process.argv.splice(2,1)[0]:'capture';
assert(['control','candidate','capture'].includes(arm));
const contract=resolve('docs/development/contracts/N08-DISPATCH-PALETTE-ORDINARY.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve(mode==='prepare'?'scripts/engine-product/prepare-studio-engine-profile.mjs':spec.captureSource);
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
if(mode==='prepare'){
  const before='(window as unknown as {__n08Tick:number}).__n08Tick=next.tick;';
  const after=(before+`(globalThis as any).__n08InputObserverVersion='n08-input-publication-gate/1';(globalThis as any).__n08CurrentSession=next.sessionId;(globalThis as any).__n08CurrentGeneration=next.generation;if(inputCommitted){(globalThis as any).__n08InputCommit={sessionId:next.sessionId,generation:next.generation,auditId:next.nativeInput?.id,sequence:next.nativeInput?.applied,tick:next.tick};}else{const prior=(globalThis as any).__n08InputCommit;if(prior&&(prior.sessionId!==next.sessionId||prior.generation!==next.generation||prior.auditId!==next.nativeInput?.id))(globalThis as any).__n08InputCommit=undefined;}`).replaceAll("'",'"');
  replace(before,after);
  if(arm==='candidate'){
    const target=resolve('studio/electron/renderer/webgl-animation-skinner.ts');
    const hook=`  if(resolve(file)===${JSON.stringify(target)}){const candidate=${JSON.stringify(spec.candidate)};assert.equal(hashFile(candidate),${JSON.stringify(spec.sourceHashes[spec.candidate])});bindings[candidate]=hashFile(candidate);edits.push({path:resolve(file),candidate});return readFileSync(candidate,'utf8');}\n`;
    replace("const generated = join(out, 'prepare.mjs');",
      `replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nconst generated = join(out, 'prepare.mjs');`);
  }
}else{
  replace("'selection-animation-key-ordinary','ORDINARY120_SELECTION_KEY_FULL_UPPER_BOUND'",
          "'dispatch-palette-ordinary','ORDINARY120_PALETTE_SCAN_FULL_UPPER_BOUND'");
  replace('[process.argv[1],import.meta.filename,',
          `[process.argv[1],import.meta.filename,${JSON.stringify(source)},${JSON.stringify(contract)},`);
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/dispatch-palette-'+mode+'-adapter-')),generated=join(out,mode+'.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({mode,arm,source,sourceSha256:hashFile(source),contract,
  contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
