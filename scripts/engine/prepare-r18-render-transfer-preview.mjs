import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {hashFile,readJson} from './evidence.ts';

const parent=resolve('scripts/engine/prepare-r18-renderer-phases.mjs');
let code=readFileSync(parent,'utf8');
const frozenPath=resolve('artifacts/engine-functional/r18-render-transfer-ownership/baseline-38UGPB/frozen.json');
const gatePath=resolve('artifacts/engine-functional/R18/render-transfer-ownership/run-76Qlqv/result.json');
const gate=readJson(gatePath);assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,5);assert(gate.cases.every(c=>c.status==='PASS'));assert.deepEqual(gate.changedInputs,[]);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
const before="for(const[p,h]of Object.entries(originalBindings))assert.equal(hashFile(p),h,p);\nconst base=resolve('artifacts/engine-functional/r18-studio-phases');";
const after=`const transferFrozenPath=${JSON.stringify(frozenPath)},transferFrozen=readJson(transferFrozenPath),transferGatePath=${JSON.stringify(gatePath)},transferGate=readJson(transferGatePath);
assert.equal(hashFile(transferFrozenPath),${JSON.stringify(hashFile(frozenPath))});assert.equal(hashFile(transferGatePath),${JSON.stringify(hashFile(gatePath))});
for(const source of transferFrozen.sources){
 assert.equal(hashFile(source.snapshot),source.sha256);const current=hashFile(source.source);
 assert.equal(transferGate.hashes[source.source],current,source.source);
 let count=0;for(const[p,h]of Object.entries(originalBindings))if(resolve(p)===resolve(source.source)){assert.equal(h,source.sha256,p);originalBindings[p]=current;reviewedChanges.push({path:p,oldSha256:h,currentSha256:current,baseline:transferFrozenPath,oracle:transferFrozen.oracle});count++;}assert(count>0,source.source);
}
for(const p of[transferFrozenPath,transferFrozen.oracle.path,transferGatePath,...transferFrozen.sources.map(s=>s.snapshot)])originalBindings[p]=hashFile(p);
for(const[p,h]of Object.entries(originalBindings))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r18-studio-phases');`;
const addition='const replacements=[\n  '+JSON.stringify([before,after])+',\n  '+JSON.stringify(['Original renderer and other workers retained; only this actual preview path is current evidence.','Private renderer rebuilt with the reviewed MessagePort transfer ownership change and timing probes; unchanged preload and other workers.'])+',';
assert.equal(code.split('const replacements=[').length,2);code=code.replace('const replacements=[',addition);
// The parent already replaces the scope phrase; keep that replacement unique.
const duplicate="  [\"Original renderer and other workers retained; only this actual preview path is current evidence.\",\"Renderer additionally rebuilt with private duration probes; preload and other workers retained; only this actual preview path is current evidence.\"],";
assert.equal(code.split(duplicate).length,2);code=code.replace(duplicate,'');
for(const from of['./evidence.ts','../r10/architecture-inventory.ts','../mikktspace-bundle-plugin.mjs']){
 const target=from==='./evidence.ts'?'scripts/engine/evidence.ts':from==='../r10/architecture-inventory.ts'?'scripts/r10/architecture-inventory.ts':'scripts/mikktspace-bundle-plugin.mjs';
 const names=from==='./evidence.ts'?'hashFile':from==='../r10/architecture-inventory.ts'?'walk':'mikktspaceBundlePlugin';
 const marker='import {'+names+"} from '"+from+"';";assert.equal(code.split(marker).length,2);code=code.replace(marker,'import {'+names+'} from '+JSON.stringify(pathToFileURL(resolve(target)).href)+';');
}
const base=resolve('artifacts/engine-functional/r18-render-transfer-ownership');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'preview-driver-')),driver=join(out,'prepare.mjs');writeFileSync(driver,code);
writeFileSync(join(out,'basis.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),frozenPath,gatePath,driver,driverSha256:hashFile(driver)},null,2)+'\n');
const stdout=execFileSync(process.execPath,[driver],{windowsHide:true,encoding:'utf8',maxBuffer:8*1024*1024});writeFileSync(join(out,'build.log'),stdout);console.log(stdout.trim().split('\n').at(-1));
