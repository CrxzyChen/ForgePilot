import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {createFenceStageObserver,instrumentFenceStages} from './input-fence-stages.mjs';
import {createPreSubmitObserver,instrumentPreSubmit} from './input-pre-submit-calls.mjs';
const contract=resolve('docs/development/contracts/N08-PRE-SUBMIT-CALLS.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pre-submit-calls-build-'));
const source=resolve('scripts/engine-product/prepare-input-candidate-gap.mjs');let code=readFileSync(source,'utf8');const extra=[];
for(const file of ['controller-gpu-candidate.ts','webgl-controller-model-resource.ts','selected-skin-model-resource.ts','selected-skin-output-pool.ts']){
 const path=resolve('studio/electron/renderer',file),transformed=file==='controller-gpu-candidate.ts'?instrumentFenceStages(readFileSync(path,'utf8')):instrumentPreSubmit(file,readFileSync(path,'utf8')),target=join(out,file);writeFileSync(target,transformed.code);extra.push({path,sourceHash:hashFile(path),target,targetHash:hashFile(target),edits:transformed.edits});
}
const anchor="const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');";assert.equal(code.split(anchor).length,2);code=code.replace(anchor,'transforms.push(...'+JSON.stringify(extra)+');\n'+anchor);
const hook=' const gap=instrumentCandidateGap(file,code);';assert.equal(code.split(hook).length,2);code=code.replace(hook," if(file==='webgl3d-renderer.ts'){const sub=instrumentPreSubmit(file,code);code=sub.code;edits.push(...sub.edits);}\n"+hook);
const observerAnchor='__n08Gap:(${createCandidateGapObserver.toString()})()';assert.equal(code.split(observerAnchor).length,2);code=code.replace(observerAnchor,observerAnchor+',__n08FenceStages:('+createFenceStageObserver.toString()+')(),__n08PreSubmit:('+createPreSubmitObserver.toString()+')()');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
code='import {instrumentPreSubmit} from '+JSON.stringify(pathToFileURL(resolve('scripts/engine-product/input-pre-submit-calls.mjs')).href)+';\n'+code;
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),observerSource:resolve('scripts/engine-product/input-pre-submit-calls.mjs'),observerSha256:hashFile('scripts/engine-product/input-pre-submit-calls.mjs'),extra,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
