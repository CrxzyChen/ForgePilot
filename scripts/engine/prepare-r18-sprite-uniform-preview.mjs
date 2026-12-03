import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {hashFile,readJson} from './evidence.ts';

const parent=resolve('scripts/engine/prepare-r18-renderer-phases.mjs');
let code=readFileSync(parent,'utf8');
const baseParent=readFileSync('scripts/engine/prepare-r18-studio-phases.mjs','utf8');
const start=baseParent.indexOf('const reviewedChanges=[];'),end=baseParent.indexOf('for(const[p,h]of Object.entries(originalBindings))assert.equal(hashFile(p),h,p);');
assert(start>0&&end>start);
const frozenPath=resolve('artifacts/engine-functional/r18-sprite-uniforms/baseline-SA96Lp/frozen.json');
const gatePath=resolve('artifacts/engine-functional/R18/sprite-uniform-lifetime/run-5ersHi/result.json');
const gate=readJson(gatePath);assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,3);assert(gate.cases.every(c=>c.status==='PASS'));assert.deepEqual(gate.changedInputs,[]);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
const replacement=`const reviewedChanges=[];
const uniformFrozenPath=${JSON.stringify(frozenPath)},uniformFrozen=readJson(uniformFrozenPath),uniformGatePath=${JSON.stringify(gatePath)},uniformGate=readJson(uniformGatePath);
assert.equal(hashFile(uniformFrozenPath),${JSON.stringify(hashFile(frozenPath))});assert.equal(hashFile(uniformGatePath),${JSON.stringify(hashFile(gatePath))});
assert.equal(hashFile(uniformFrozen.source.snapshot),uniformFrozen.source.sha256);
const uniformSource=resolve(uniformFrozen.source.path),currentUniformHash=hashFile(uniformSource);assert.equal(uniformGate.hashes[uniformSource],currentUniformHash);
for(const[p,h]of Object.entries(originalBindings))if(resolve(p)===uniformSource){assert.equal(h,uniformFrozen.source.sha256,p);originalBindings[p]=currentUniformHash;reviewedChanges.push({path:p,oldSha256:h,currentSha256:currentUniformHash,baseline:uniformFrozenPath,gate:uniformGatePath});}
assert(reviewedChanges.length>0);
for(const p of[uniformFrozenPath,uniformFrozen.source.snapshot,uniformFrozen.oracle.path,uniformGatePath])originalBindings[p]=hashFile(p);
`;
const replacements=[
 ["const originalProfile=readJson(mixedReuse?'artifacts/engine-functional/r18-studio-phases/release-runtime-jcleiuem/profile.json':'docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');","const originalProfile=readJson('artifacts/engine-functional/r18-studio-phases/current-candidate-zmksg12f/profile.json');"],
 [baseParent.slice(start,end),replacement],
 ["Original renderer and other workers retained; only this actual preview path is current evidence.","Private renderer rebuilt with the reviewed sprite uniform lifetime change and existing timing probes. Current native Release pair retained; only this actual preview path is current evidence."],
];
const addition='const replacements=[\n'+replacements.map(r=>'  '+JSON.stringify(r)+',').join('\n');
assert.equal(code.split('const replacements=[').length,2);code=code.replace('const replacements=[',addition);
const duplicate='  ["Original renderer and other workers retained; only this actual preview path is current evidence.","Renderer additionally rebuilt with private duration probes; preload and other workers retained; only this actual preview path is current evidence."],';
assert.equal(code.split(duplicate).length,2);code=code.replace(duplicate,'');
for(const[from,names,target]of[['./evidence.ts','hashFile','scripts/engine/evidence.ts'],['../r10/architecture-inventory.ts','walk','scripts/r10/architecture-inventory.ts'],['../mikktspace-bundle-plugin.mjs','mikktspaceBundlePlugin','scripts/mikktspace-bundle-plugin.mjs']]){
 const marker='import {'+names+"} from '"+from+"';";assert.equal(code.split(marker).length,2);code=code.replace(marker,'import {'+names+'} from '+JSON.stringify(pathToFileURL(resolve(target)).href)+';');
}
const base=resolve('artifacts/engine-functional/r18-sprite-uniforms');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'preview-driver-')),driver=join(out,'prepare.mjs');writeFileSync(driver,code);
writeFileSync(join(out,'basis.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),frozenPath,gatePath,driver,driverSha256:hashFile(driver)},null,2)+'\n');
const stdout=execFileSync(process.execPath,[driver],{windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024});writeFileSync(join(out,'build.log'),stdout);console.log(stdout.trim().split('\n').at(-1));
