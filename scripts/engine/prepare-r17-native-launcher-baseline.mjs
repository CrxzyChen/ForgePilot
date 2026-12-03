import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, readJson } from './evidence.ts';

const matrixPath=resolve(process.argv[2]),receiptPath=resolve(process.argv[3]);
const matrix=readJson(matrixPath);
assert.equal(matrix.status,'COLLECTED','Complete the existing fixed matrix before preparation/build/measurement');
assert.equal(matrix.cells.length,18);assert.deepEqual(matrix.changedInputs,[]);assert.equal(matrix.active,undefined);
const receipt=readJson(receiptPath);assert.equal(receipt.status,'PASS');
for(const [p,h] of Object.entries({...receipt.hashes,...receipt.artifactHashes}))assert.equal(hashFile(p),h,p);
const profilePath='docs/testing/R17-NATIVE-LAUNCHER-BASELINE-v1.json',profile=readJson(profilePath);
assert.equal(hashFile(profile.baselineActor.path),profile.baselineActor.sha256);
const original=readJson(Object.keys(receipt.artifactHashes).find(p=>p.endsWith('config.json'))).appRoot;
const parent=resolve('artifacts/engine-functional/r17-native-launcher-baseline');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'prepared-')),app=join(out,'app'),bin=join(app,'bin');mkdirSync(bin,{recursive:true});
const initialSources=[process.argv[1],profilePath,profile.policy,profile.baselineActor.path,
  'crates/engine-mcp/src/main.rs','crates/engine-mcp/Cargo.toml','Cargo.toml','Cargo.lock',
  'studio/electron/engine-mcp-launch.ts',receiptPath,matrixPath,...Object.keys(receipt.hashes),...Object.keys(receipt.artifactHashes)];
const hashes=Object.fromEntries([...new Set(initialSources)].map(p=>[p,hashFile(p)]));
writeFileSync(join(out,'prebuild.json'),JSON.stringify({hashes,actorStarted:false},null,2)+'\n');
const target=join(out,'cargo-target');
const cargoArgs=['build','--offline','--locked','-p','ai-game-engine-mcp','--bin','aigame-mcp','--target-dir',target];
try {
  const compiled=execFileSync('cargo',cargoArgs,{encoding:'utf8',windowsHide:true,timeout:120000,stdio:['ignore','pipe','pipe']});
  writeFileSync(join(out,'cargo-stdout.txt'),compiled);
} catch(error) {
  writeFileSync(join(out,'cargo-stdout.txt'),error.stdout??'');
  writeFileSync(join(out,'cargo-stderr.txt'),error.stderr??'');
  writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAILED_PREPARATION',command:['cargo',...cargoArgs],error:String(error)},null,2)+'\n');
  throw error;
}
copyFileSync(join(target,'debug/aigame-mcp.exe'),join(bin,'aigame-mcp.exe'));
for(const name of ['kernelctl.exe','game-runtime.exe','ai-game-player.exe','studio-compute-guard.exe'])copyFileSync(join(original,'target/debug',name),join(bin,name));
// Executable module URLs must stay inside this installation. A dist junction
// resolves to the old root and correctly fails the installed-executable guard.
cpSync(join(original,'dist'),join(app,'dist'),{recursive:true});
for(const name of ['assets','schemas','templates','third-party'])symlinkSync(join(original,name),join(app,name),'junction');
copyFileSync(join(original,'package.json'),join(app,'package.json'));
const runtime=resolve('node_modules/electron/dist/electron.exe');
const versions=JSON.parse(execFileSync(runtime,['-p','JSON.stringify(process.versions)'],{
  windowsHide:true,encoding:'utf8',timeout:15000,
  env:{...process.env,ELECTRON_RUN_AS_NODE:'1',NODE_OPTIONS:'',NODE_PATH:''},
}));
assert.equal(versions.electron,readJson('node_modules/electron/package.json').version);
function files(root){return readdirSync(root,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(root,e.name)):[join(root,e.name)]);}
for(const p of [profile.fixture,'scripts/engine/r17-launcher-envelope-client.mjs',
  'scripts/engine/measure-r17-native-launcher-baseline.mjs',...files(resolve('node_modules/electron/dist')),
  'node_modules/electron/package.json',...files(bin),...files(join(app,'dist')),join(app,'package.json')])hashes[p]=hashFile(p);
for(const [p,h] of Object.entries(hashes))assert.equal(hashFile(p),h,p);
const result={identity:profile.identity,status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:runtime,
  runtimeVersions:versions,cargoCommand:['cargo',...cargoArgs],rust:execFileSync('rustc',['-vV'],{encoding:'utf8',windowsHide:true}),
  resourceReceipt:receiptPath,completedNodeMatrix:matrixPath,hashes,formalAdmission:false,qualification:'NOT_RUN'};
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({prepared:path,status:result.status}));
