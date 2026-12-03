import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
const priorPath='artifacts/engine-functional/r17-product-version/prepared-KFyjc5/prepared.json';
const prior=readJson(priorPath);
for(const[p,h]of Object.entries(prior.hashes))assert.equal(hashFile(p),h,p);
const nativePath='artifacts/engine-functional/r17-player-gpu-shadow/record-ggivfxjk/record.json';
const native=readJson(nativePath),nativeBindings={};
for(const[p,h]of Object.entries(native.bindings)){
  const rel=relative(process.cwd(),p).replaceAll('\\','/');
  if(rel.startsWith('crates/')||['Cargo.toml','Cargo.lock','target/debug/ai-game-player.exe'].includes(rel)){
    assert.equal(hashFile(p),h,p);nativeBindings[p]=h;
  }
}
assert(Object.keys(nativeBindings).length>500);
const base=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v5');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');cpSync(prior.applicationRoot,app,{recursive:true});
const copied={...prior.hashes};
for(const name of ['game-runtime','ai-game-player'])for(const directory of ['bin','target/debug']){
  const source=resolve('target/debug',name+'.exe');cpSync(source,join(app,directory,name+'.exe'));copied[source]=hashFile(source);
}
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const sources=Object.fromEntries([...files('studio').filter(p=>/\.(ts|tsx|css|json)$/u.test(p)),...files('sdk'),
  process.argv[1],priorPath,nativePath,'package.json','package-lock.json','scripts/build-electron.mjs','docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v5.json'].map(p=>[p,hashFile(p)]));
Object.assign(sources,nativeBindings);
writeFileSync(join(out,'prebuild.json'),JSON.stringify({sources,copied},null,2));
const child=spawn(process.execPath,['scripts/build-electron.mjs'],{windowsHide:true,env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},stdio:['ignore','pipe','pipe']});
let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;writeFileSync(join(out,'build.stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr+=b;writeFileSync(join(out,'build.stderr.txt'),stderr);});
assert.equal(await new Promise(r=>child.once('close',r)),0,stderr.slice(-6000));
for(const[p,h]of Object.entries({...sources,...copied}))assert.equal(hashFile(p),h,p);
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify({status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:prior.runtimeExecutable,
  sources,copied,hashes:Object.fromEntries(files(app).map(p=>[p,hashFile(p)])),layout:'development-target-debug-and-bundled-bin-with-sdk-and-clock',installed:false,activeClientReplaced:false,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({path,status:'PREPARED_NOT_MEASURED',nativeBindings:Object.keys(nativeBindings).length}));
