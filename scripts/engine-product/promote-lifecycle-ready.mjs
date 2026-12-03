/** Promote only the hash-bound candidate after real lifecycle and comparison checks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
import {lifecycleTransitionPatches} from './lifecycle-transition-ready-patches.mjs';
const acceptancePath=resolve(process.argv[2]);
const acceptance=JSON.parse(readFileSync(acceptancePath,'utf8'));
assert.equal(acceptance.verdict,'ADOPT');
assert.equal(acceptance.lifecycleCases,7);
assert.equal(acceptance.unitCases,14);
assert.equal(acceptance.inputWindows.length,3);
assert.equal(acceptance.ordinaryCallbacks,4200);
for(const[p,h]of Object.entries(acceptance.hashes))assert.equal(hashFile(p),h,p);
const contractPath=resolve('docs/development/contracts/N08-LIFECYCLE-READY-PRESENTATION.json');
const contract=JSON.parse(readFileSync(contractPath,'utf8'));
for(const[p,h]of Object.entries({...contract.sourceHashes,...contract.implementationHashes}))assert.equal(hashFile(p),h,p);
const helper=resolve('scripts/engine-product/runtime-presentation-transition-ready.candidate.ts');
const target=resolve('studio/electron/renderer/runtime-presentation-transition.ts');
assert(!existsSync(target),'Do not replace an existing helper');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-ready-promotion-'));
const changes=[];
for(const[name,edits]of Object.entries(lifecycleTransitionPatches())) {
 const path=resolve('studio/electron/renderer',name),original=readFileSync(path,'utf8');
 let code=original.replaceAll('\r\n','\n');
 for(const[before,after]of edits) {
  assert.equal(code.split(before).length,2,before);
  code=code.replace(before,()=>after);
 }
 const absolute=JSON.stringify(helper.replaceAll('\\','/'));
 code=code.replaceAll(absolute,JSON.stringify('./runtime-presentation-transition.ts'));
 assert(!code.includes('runtime-presentation-transition-ready.candidate.ts'));
 const before=join(out,name+'.before');writeFileSync(before,original);
 const after=join(out,name+'.after');
 // Keep the original file's newline convention.
 if(original.includes('\r\n')&&!original.replaceAll('\r\n','').includes('\n'))code=code.replaceAll('\n','\r\n');
 writeFileSync(after,code);
 changes.push({path,before,beforeSha256:hashFile(before),after,afterSha256:hashFile(after),edits});
}
const helperCode=readFileSync(helper,'utf8').replace(
 '/** Candidate only: one quiet RAF at the first picture of a running lifecycle. */',
 '/** One quiet RAF at the first valid picture of a running lifecycle. */');
const helperAfter=join(out,'runtime-presentation-transition.ts');writeFileSync(helperAfter,helperCode);
const receipt={identity:'n08-lifecycle-ready-promotion/1',status:'PREPARED_BEFORE_SOURCE_EDITS',
 acceptancePath,acceptanceSha256:hashFile(acceptancePath),contractPath,contractSha256:hashFile(contractPath),
 helper:{source:helper,sourceSha256:hashFile(helper),target,snapshot:helperAfter,sha256:hashFile(helperAfter)},
 changes,scope:'Same tested candidate; local production imports and the helper header comment replace candidate paths/label. No renderer context, main fence, native scheduler, SDK or Player changes.'};
const beforeReceipt=join(out,'before.json');writeFileSync(beforeReceipt,JSON.stringify(receipt,null,2));
for(const change of changes)assert.equal(hashFile(change.path),change.beforeSha256);
writeFileSync(target,helperCode);
for(const change of changes)writeFileSync(change.path,readFileSync(change.after));
for(const change of changes)assert.equal(hashFile(change.path),change.afterSha256);
assert.equal(hashFile(target),receipt.helper.sha256);
const path=join(out,'result.json');writeFileSync(path,JSON.stringify({...receipt,status:'PROMOTED_PENDING_CURRENT_SOURCE_VERIFICATION'},null,2));
console.log(JSON.stringify({path,changed:[target,...changes.map(c=>c.path)]}));
