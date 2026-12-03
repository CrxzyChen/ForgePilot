import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const priorPath='artifacts/engine-functional/r17-navigation-material-workbench/prepared-GMk3Z6/prepared.json';
const prior=readJson(priorPath);for(const[p,h]of Object.entries(prior.hashes))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-controller-material-workbench');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');cpSync(prior.applicationRoot,app,{recursive:true});
const copied={...prior.hashes};
for(const name of ['game-runtime','ai-game-player'])for(const dir of ['bin','target/debug']){
 const source=resolve('target/debug',name+'.exe');cpSync(source,join(app,dir,name+'.exe'));copied[source]=hashFile(source);
}
const sources=Object.fromEntries([...walk('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p)),...walk('sdk'),...walk('crates'),
 process.argv[1],priorPath,'package.json','package-lock.json','Cargo.toml','Cargo.lock','scripts/build-electron.mjs','docs/design/R17-CONTROLLER-MATERIAL-WORKBENCH-v2.json'].map(p=>[p,hashFile(p)]));
writeFileSync(join(out,'prebuild.json'),JSON.stringify({sources,copied},null,2));
const child=spawn(process.execPath,['scripts/build-electron.mjs'],{windowsHide:true,env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},stdio:['ignore','pipe','pipe']});
let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;writeFileSync(join(out,'build.stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr+=b;writeFileSync(join(out,'build.stderr.txt'),stderr);});
assert.equal(await new Promise(r=>child.once('close',r)),0,stderr.slice(-6000));
for(const[p,h]of Object.entries({...sources,...copied}))assert.equal(hashFile(p),h,p);
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify({status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:prior.runtimeExecutable,sources,copied,hashes:Object.fromEntries(walk(app).map(p=>[p,hashFile(p)])),layout:'development-target-debug-and-bundled-bin-with-sdk-and-clock',installed:false,activeClientReplaced:false,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({path,status:'PREPARED_NOT_MEASURED'}));
