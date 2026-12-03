/** Exact bounded integer algebra; the production renderer remains unchanged. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CERTIFICATE-BOUNDED-SQUARE.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const {source}=spec;assert.equal(hashFile(source.path),source.sha256);assert.equal(hashFile(source.snapshot),source.sha256);
let code=readFileSync(source.snapshot,'utf8').replaceAll('\r\n','\n');
const before=`bool nearUnit(uvec3 v){
 uvec2 sum=add64(add64(product(v.x,v.x),product(v.y,v.y)),product(v.z,v.z));
 return !less64(sum,uvec2(0u,0xffe00000u))&&!less64(uvec2(1u,0x00200000u),sum);
}`;
const after=`bool nearUnit(uvec3 v){
 // A nonnegative square above the entire upper bound cannot be certified.
 if(any(greaterThan(v,uvec3(65551u))))return false;
 // For this proven range each square has exactly zero or one high word.
 uvec3 low=v*v,high=uvec3(greaterThanEqual(v,uvec3(65536u)));
 uvec2 sum=add64(add64(uvec2(high.x,low.x),uvec2(high.y,low.y)),uvec2(high.z,low.z));
 return !less64(sum,uvec2(0u,0xffe00000u))&&!less64(uvec2(1u,0x00200000u),sum);
}`;
assert.equal(code.split(before).length,2);code=code.replace(before,after);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-square-candidate-')),candidate=join(out,'skin-output-certificate.ts');writeFileSync(candidate,code);
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-certificate-square-candidate/1',source,contract,contractSha256:hashFile(contract),candidate,sha256:hashFile(candidate),before,after,builder:import.meta.filename,builderSha256:hashFile(import.meta.filename),productionChanged:false},null,2));
console.log(JSON.stringify({manifest,candidate}));
