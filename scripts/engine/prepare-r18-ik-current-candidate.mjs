import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r18-current-release');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'ik-preparation-'));
const priorPath=resolve('artifacts/engine-functional/r18-player-commit-ledger/work-9re8t2c1/final/build-binding.json');
const prior=readJson(priorPath);
const versionsPath=resolve('artifacts/engine-functional/r18-current-release/prepared-kyssva/build-binding.json');
const versions=readJson(versionsPath).versions;
const repairPath=resolve('artifacts/engine-functional/r18-ik-matrix-workspace/review-_2fxi8o7/record.json');
assert.equal(hashFile(repairPath),'26d29af13bd6a96a0267348a68cd5808f5611462b305bccc68f8a35a7b6e67c2');
const repair=readJson(repairPath);
for(const [p,h]of Object.entries(repair.bindings))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(prior.executable),prior.executableSha256);
const cargoOutputExecutable=resolve('artifacts/engine-functional/r18-player-commit-ledger/work-9re8t2c1/final/cargo-target/release/ai-game-player.exe');
assert.equal(hashFile(cargoOutputExecutable),prior.executableSha256);
const adapterPath=join(out,'cache-adapter.json');
writeFileSync(adapterPath,JSON.stringify({...prior,cargoOutputExecutable,versions,
 cacheOnly:true,priorBuild:{path:priorPath,sha256:hashFile(priorPath)},compilerVersionReference:{path:versionsPath,sha256:hashFile(versionsPath)},repair:{path:repairPath,sha256:hashFile(repairPath)}},null,2));
const parent=resolve('scripts/engine/prepare-r18-current-release.ts');let code=readFileSync(parent,'utf8');
const replacements=[
 ["'../r10/native-runtime-sources.ts'",JSON.stringify(pathToFileURL(resolve('scripts/r10/native-runtime-sources.ts')).href)],
 ["'./evidence.ts'",JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)],
 ["resolve('artifacts/engine-functional/r16-player-source-readmission/prepared-4wSq2O/build-binding.json')",JSON.stringify(adapterPath)],
];
for(const[a,b]of replacements){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
const driver=join(out,'prepare.ts');writeFileSync(driver,code);
writeFileSync(join(out,'generation.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),driver,driverSha256:hashFile(driver),replacements,scope:'Reuse the latest immutable private Player cache. Original builder copies and verifies it, then compiles both executables against complete current sources; no historical or canonical binary replacement.',qualification:'NOT_RUN',formalAdmission:false},null,2));
execFileSync(process.execPath,[driver],{windowsHide:true,stdio:'inherit'});
