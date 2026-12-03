import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {hashFile,readJson} from './evidence.ts';

// Reuse current production bundles, but select one real development native layout.
// The original full-app fixture copied installed bin/* alongside target/debug/*;
// the dedicated compute host correctly refused proposals from a different layout.
const priorPath=process.argv[2];assert(priorPath);const prior=readJson(priorPath);
for(const[p,h]of Object.entries({...prior.sources,...prior.copied,...prior.hashes}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-workbench-authoring-journey');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');
const excluded=new Set(['bin/ai-game-player.exe','bin/game-runtime.exe','bin/kernelctl.exe','bin/studio-compute-guard.exe']);
cpSync(prior.applicationRoot,app,{recursive:true,filter:path=>!excluded.has(relative(prior.applicationRoot,path).replaceAll('\\','/'))});
const guard=resolve('target/debug/studio-compute-guard.exe');copyFileSync(guard,join(app,'target/debug/studio-compute-guard.exe'));
const clock=resolve('target/debug/studio-host-clock.exe');copyFileSync(clock,join(app,'target/debug/studio-host-clock.exe'));
const clockSources=['Cargo.toml','Cargo.lock','studio/runtime-host/native-clock/Cargo.toml','studio/runtime-host/native-clock/src/main.rs'];
const sources={...prior.sources,[process.argv[1]]:hashFile(process.argv[1]),[priorPath]:hashFile(priorPath),'docs/design/R17-WORKBENCH-AUTHORING-JOURNEY-v1.json':hashFile('docs/design/R17-WORKBENCH-AUTHORING-JOURNEY-v1.json'),...Object.fromEntries(clockSources.map(p=>[p,hashFile(p)]))};
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const value={status:'PREPARED_NOT_MEASURED',applicationRoot:app,runtimeExecutable:prior.runtimeExecutable,sources,copied:{...prior.hashes,[guard]:hashFile(guard),[clock]:hashFile(clock)},hashes:Object.fromEntries(files.map(p=>[p,hashFile(p)])),layout:'development-target-debug-only-with-host-clock',omittedInstalledNativeFiles:[...excluded],installed:false,activeClientReplaced:false,qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify(value,null,2)+'\n');console.log(JSON.stringify({path,status:value.status}));
