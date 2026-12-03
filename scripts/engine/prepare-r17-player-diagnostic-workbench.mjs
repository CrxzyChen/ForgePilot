import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createRequire} from 'node:module';
import {hashFile,readJson} from './evidence.ts';
const base=resolve('artifacts/engine-functional/r17-player-diagnostic-workbench');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');mkdirSync(app);
const priorPath='artifacts/engine-functional/r17-mcp-output-native/prepared-zmB895/prepared.json',prior=readJson(priorPath),copied={};
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
for(const name of ['bin','assets','schemas','templates','third-party','package.json']){const src=join(prior.applicationRoot,name);for(const p of name==='package.json'?[src]:files(src)){assert.equal(hashFile(p),prior.hashes[p],p);copied[p]=hashFile(p);}cpSync(src,join(app,name),{recursive:true});}
mkdirSync(join(app,'target/debug'),{recursive:true});
for(const name of ['kernelctl','ai-game-player','game-runtime','ui-runtime-v2']){const p=resolve('target/debug',name+'.exe');cpSync(p,join(app,'target/debug',name+'.exe'));copied[p]=hashFile(p);}
const inputs=[process.argv[1],priorPath,'docs/design/R17-PLAYER-DIAGNOSTIC-WORKBENCH-v1.json','scripts/build-electron.mjs','package-lock.json',...files('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p))];
const sources=Object.fromEntries(inputs.map(p=>[p,hashFile(p)]));writeFileSync(join(out,'prebuild.json'),JSON.stringify({sources,copied},null,2));
// The normal builder checks its resolved isolated output is inside artifacts before removing it.
const child=spawn(process.execPath,['scripts/build-electron.mjs'],{windowsHide:true,env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;writeFileSync(join(out,'build.stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr+=b;writeFileSync(join(out,'build.stderr.txt'),stderr);});const code=await new Promise(r=>child.once('close',r));assert.equal(code,0,stderr.slice(-8000));
for(const[p,h]of Object.entries({...sources,...copied}))assert.equal(hashFile(p),h,p);
const runtime=createRequire(import.meta.url)('electron');sources[runtime]=hashFile(runtime);
const result={status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:runtime,sources,copied,hashes:Object.fromEntries(files(app).map(p=>[p,hashFile(p)])),installed:false,activeClientReplaced:false,qualification:'NOT_RUN',formalAdmission:false};const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,status:result.status}));
