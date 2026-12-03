import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const input=process.argv[2]!, prior=JSON.parse(readFileSync(input,'utf8'));
assert.equal(prior.status,'PASS');assert.equal(prior.task,'ordinary-studio-audio2-window');
assert.deepEqual(prior.changedInputs,[]);assert.deepEqual(prior.failures,[]);
for(const[p,h]of Object.entries({...prior.hashes,...prior.artifactHashes}))assert.equal(hashFile(p),h,p);
const receipt=prior.cases[0].details.result;
assert.equal(JSON.parse(readFileSync(receipt,'utf8')).status,'PASS');
const out=mkdtempSync('artifacts/engine-product/N06/lifecycle-build-');
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-current-lifecycle-build/1',status:'PASS',
  scope:'EXACT_EXISTING_WORKBENCH_BUILD_REUSE_ONLY_NOT_LIFECYCLE_ACCEPTANCE',source:input,
  cases:[{id:'verified-existing-current-source-Workbench-build',status:'PASS',details:{receipt}}],
  hashes:{...prior.hashes,[input]:hashFile(input),[import.meta.filename]:hashFile(import.meta.filename)},artifactHashes:prior.artifactHashes,
  failures:[],skips:[],changedInputs:[],qualification:'NOT_RUN',
},null,2)+'\n');
console.log(out);
