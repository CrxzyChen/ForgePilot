import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const priorPath='artifacts/engine-functional/r17-animation-static-delivery/prepared-eycEJ1/prepared.json';
const prior=readJson(priorPath);
// Reuse only hash-verified retained application assets; prior source bindings
// predate the portable codec and are deliberately not treated as current.
for(const[p,h]of Object.entries(prior.hashes))assert.equal(hashFile(p),h,p);
const contractPath='docs/testing/R17-WORKBENCH-AUTHORING-COST-v1.json',contract=readJson(contractPath);
assert.equal(contract.status,'FROZEN_BEFORE_CURRENT_APP_BASELINE_AND_MEASUREMENT');
const base=resolve('artifacts/engine-functional/r17-workbench-authoring-cost');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');
const names=['game-runtime','ai-game-player','kernelctl','studio-compute-guard','studio-host-clock'];
const omitted=new Set(names.map(name=>'bin/'+name+'.exe'));
cpSync(prior.applicationRoot,app,{recursive:true,filter:path=>!omitted.has(relative(prior.applicationRoot,path).replaceAll('\\','/'))});
const copied={...prior.hashes};
for(const name of names){const source=resolve('target/debug',name+'.exe');cpSync(source,join(app,'target/debug',name+'.exe'));copied[source]=hashFile(source);}
// Keep installed SDK/template/schema resources aligned with the current source.
for(const dir of ['sdk','schemas','templates']){cpSync(resolve(dir),join(app,dir),{recursive:true});}
const paths=[...walk('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p)),...walk('sdk'),...walk('schemas'),...walk('templates'),...walk('crates'),process.argv[1],priorPath,contractPath,'package.json','package-lock.json','Cargo.toml','Cargo.lock','scripts/build-electron.mjs'];
const sources=Object.fromEntries([...new Set(paths)].map(p=>[p,hashFile(p)]));
writeFileSync(join(out,'prebuild.json'),JSON.stringify({sources,copied,priorAssetsOnly:priorPath,omittedInstalledNativeFiles:[...omitted]},null,2)+'\n');
const child=spawn(process.execPath,['scripts/build-electron.mjs'],{windowsHide:true,env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},stdio:['ignore','pipe','pipe']});
let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;writeFileSync(join(out,'build.stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr+=b;writeFileSync(join(out,'build.stderr.txt'),stderr);});
const exitCode=await new Promise(r=>{child.once('error',e=>{stderr+=String(e);r(-1);});child.once('close',r);});
writeFileSync(join(out,'build-result.json'),JSON.stringify({exitCode},null,2)+'\n');assert.equal(exitCode,0,stderr.slice(-6000));
for(const[p,h]of Object.entries({...sources,...copied}))assert.equal(hashFile(p),h,p);
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify({status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:prior.runtimeExecutable,sources,copied,hashes:Object.fromEntries(walk(app).map(p=>[p,hashFile(p)])),layout:'development-target-debug-only-with-current-sdk-schema-template-and-clock',omittedInstalledNativeFiles:[...omitted],installed:false,activeClientReplaced:false,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({prepared:path,status:'PREPARED_NOT_MEASURED'}));
