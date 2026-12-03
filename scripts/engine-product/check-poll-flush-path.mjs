/** Test a distinct standards-defined flush point without installing a candidate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-POLL-FLUSH-PATH.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const arm=process.argv[2];assert(['control','poll-flush'].includes(arm));
const source=resolve('scripts/engine-product/check-feedback-flush-guard.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/poll-flush-path-adapter-'));
let controller=readFileSync(spec.controller,'utf8');
if(arm==='poll-flush'){
  assert.equal(controller.split('      gl.flush();').length,2);
  assert.equal(controller.split('this.gl.clientWaitSync(this.sync!,0,0)').length,2);
  controller=controller.replace('      gl.flush();','      // Isolated experiment: first zero-timeout poll requests command flushing.')
    .replace('this.gl.clientWaitSync(this.sync!,0,0)',
             'this.gl.clientWaitSync(this.sync!,this.polls===1?this.gl.SYNC_FLUSH_COMMANDS_BIT:0,0)');
}
const candidate=join(out,'controller-gpu-candidate.ts');writeFileSync(candidate,controller);
const old='const archived="D:\\\\game-creator\\\\artifacts\\\\engine-product\\\\N08\\\\feedback-flush-candidate-cziyz2n9\\\\controller-gpu-candidate.ts";assert.equal(hashFile(archived),"f724e59f5a6758a5dd446453fe14fc8d51d7a5ee8cbf2073134f52c6f3dc0bfe");';
replace(old,`const archived=${JSON.stringify(candidate)};assert.equal(hashFile(archived),${JSON.stringify(hashFile(candidate))});`);
replace('const out=mkdtempSync(resolve(\'artifacts/engine-product/N08/feedback-flush-guard-check-\'))',
        `const out=mkdtempSync(resolve('artifacts/engine-product/N08/poll-flush-${arm}-'))`);
replace("'feedback-flush-guard-replay','WITHDRAWN_FLUSH_GUARD_ACTUAL_GL_NOT_PRODUCTION'",
        `'poll-flush-${arm}','CURRENT_CONTROL_OR_FIRST_POLL_FLUSH_DIAGNOSTIC_NOT_ACCEPTANCE'`);
replace("assert.equal(r.outcome.status,'PASS',r.outcome.error);",
        "assert(['PASS','FAIL'].includes(r.outcome.status));");
replace("scope:'Withdrawn frozen flush guard actual GL output/state/resource regression; no performance qualification.'",
        `scope:${JSON.stringify(arm+' current-source isolated flush-point observation; failures retained, not functional or performance acceptance.')}`);
replace("save('result.json',JSON.stringify({qualification:'NOT_RUN',rows},null,2));return{qualification:'NOT_RUN',rows};",
        `save('result.json',JSON.stringify({arm:${JSON.stringify(arm)},qualification:'NOT_RUN',rows},null,2));return{arm:${JSON.stringify(arm)},qualification:'NOT_RUN',rows};`);
replace('inputs=[import.meta.filename,contract,prior,electron,',
        `inputs=[import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)},contract,prior,electron,`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({arm,contract,contractSha256:hashFile(contract),source,
  sourceSha256:hashFile(source),candidate,candidateSha256:hashFile(candidate),edits,generated,
  generatedSha256:hashFile(generated),qualification:'NOT_RUN'},null,2));
await import(pathToFileURL(generated).href);
