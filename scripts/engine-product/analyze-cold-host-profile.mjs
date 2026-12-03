import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const receipt=resolve('artifacts/engine-functional/N08/cold-host-profile/run-t9bJ0E/result.json'),raw=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-xn6afO/capture-RofMo7/result.json');
const state=JSON.parse(readFileSync(raw,'utf8'));assert.equal(state.status,'FAIL');assert.equal(state.warmupRuntime.tick,137);assert.equal(state.failedRuntime.hostScheduleOverload.initialDebtNs,103144288);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-host-analysis-adapter-'));
for(const kind of ['main','renderer']){
 const source=resolve('scripts/engine-product/analyze-engine-'+kind+'-cpu.mjs');let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 const old=kind==='main'?'studio-engine-profile-main-cpu/run-q062y5':'studio-engine-profile-renderer-cpu/run-jo2G4m';
 replace("resolve('artifacts/engine-functional/N08/"+old+"/result.json')",JSON.stringify(receipt));
 replace("assert.equal(gate.status, 'PASS'); assert.deepEqual(gate.failures, []);","assert.equal(gate.status, 'FAIL'); assert.equal(gate.failures.length, 1);");
 replace('gate.cases[0].details.cpu.path',JSON.stringify(state.earlyProfiles[kind].path));
 replace('gate.cases[0].details.cpu.sha256',JSON.stringify(state.earlyProfiles[kind].sha256));
 replace("status: 'ATTRIBUTED_NOT_QUALIFIED'","status: 'ATTRIBUTED_FAILED_COLD_WINDOW_NOT_QUALIFIED'");
 replace("'"+kind+"-cpu-analysis.json'","'cold-"+kind+"-cpu-analysis.json'");
 const marker='for (const [p, h] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) {';
 replace(marker,`for(const p of ${JSON.stringify([import.meta.filename,source,raw,resolve('docs/development/contracts/N08-COLD-HOST-PROFILE.json')])})bindings[p]=hashFile(p);\n`+marker);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,kind+'.mjs');writeFileSync(generated,code);
 writeFileSync(join(out,kind+'-derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),receipt,raw,edits,generated,generatedSha256:hashFile(generated)},null,2));
 await import(pathToFileURL(generated).href);
}
