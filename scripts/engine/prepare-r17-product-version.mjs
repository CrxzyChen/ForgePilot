import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
const priorPath=process.argv[2];assert(priorPath);const prior=readJson(priorPath),rebuild=process.argv.includes('--rebuild');
for(const[p,h]of Object.entries(prior.hashes))assert.equal(hashFile(p),h,p);
for(const[p,h]of Object.entries(prior.sources)){if(rebuild&&resolve(p)===resolve('studio/electron/main.ts'))continue;assert.equal(hashFile(p),h,p);}
const base=resolve('artifacts/engine-functional/r17-product-version');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');
cpSync(prior.applicationRoot,app,{recursive:true});cpSync('sdk',join(app,'sdk'),{recursive:true});
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const sources=Object.fromEntries([...files('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p)),...files('sdk'),process.argv[1],priorPath,'package.json','package-lock.json','scripts/build-electron.mjs','scripts/package-studio-windows.mjs','docs/design/R17-PRODUCT-VERSION-v1.json'].map(p=>[p,hashFile(p)]));
const copied={...prior.hashes};for(const name of['kernelctl','game-runtime','ai-game-player','ui-runtime-v2','studio-compute-guard','studio-host-clock']){const p=resolve('target/debug',name+'.exe');assert.equal(hashFile(p),hashFile(join(app,'target/debug',name+'.exe')));copied[p]=hashFile(p);}
writeFileSync(join(out,'preparation-inputs.json'),JSON.stringify({sources,copied,rebuild},null,2));
if(rebuild){const child=spawn(process.execPath,['scripts/build-electron.mjs'],{windowsHide:true,env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;writeFileSync(join(out,'build.stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr+=b;writeFileSync(join(out,'build.stderr.txt'),stderr);});assert.equal(await new Promise(r=>child.once('close',r)),0,stderr.slice(-5000));}
for(const[p,h]of Object.entries(sources))assert.equal(hashFile(p),h,p);
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify({status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:prior.runtimeExecutable,sources,copied,hashes:Object.fromEntries(files(app).map(p=>[p,hashFile(p)])),layout:'development-target-debug-with-sdk-and-clock',installed:false,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');console.log(JSON.stringify({path,rebuild}));
