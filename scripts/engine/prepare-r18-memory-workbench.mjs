import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {hashFile,readJson} from './evidence.ts';

const profile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');
assert.equal(hashFile(profile.preparedDelivery.path),profile.preparedDelivery.sha256);
const old=readJson(profile.preparedDelivery.path);
// Verify inherited files as artifacts, never assert old source hashes are current.
for(const [p,h]of Object.entries(old.hashes))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r18-memory-workbench');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');
const inputs=new Set([process.argv[1],'package-lock.json','Cargo.lock','Cargo.toml',
  'scripts/engine/r18-long-run-workbench-main.mjs','docs/testing/R18-MEMORY-v3-CONTINUOUS.json']);
const nativeInputs=execFileSync('rg',['--files','crates','-g','*.rs','-g','*.toml'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/);
for(const p of nativeInputs)inputs.add(p);
const before=Object.fromEntries([...inputs].map(p=>[resolve(p),hashFile(p)]));
cpSync(old.applicationRoot,app,{recursive:true});
execFileSync('cargo',['build','--locked','--offline','-p','ai-game-runtime','--bin','game-runtime'],
  {encoding:'utf8',windowsHide:true,stdio:'inherit'});
for(const binary of ['game-runtime.exe','ui-runtime-v2.exe']){
  const p=resolve('target/debug',binary);inputs.add(p);copyFileSync(p,join(app,'target/debug',binary));
}
function collect(){return{name:'memory-input-bindings',enforce:'pre',transform(_code,id){
  if(!id.includes('?')&&!id.includes('\0'))inputs.add(resolve(id));
}};}
for(const [entry,folder,file,format]of [
 ['studio/workspace/runtime-session-worker.ts','native-session-worker','worker.js','es'],
 ['studio/electron/preload.ts','preload','preload.cjs','cjs'],
 ['studio/electron/main.ts','main','main.js','es'],
])await build({configFile:false,plugins:[collect(),mikktspaceBundlePlugin()],logLevel:'warn',
 build:{outDir:join(app,'dist/electron',folder),emptyOutDir:true,target:'node22',sourcemap:true,
 lib:{entry:resolve(entry),formats:[format],fileName:()=>file},
 rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
await build({configFile:false,root:resolve('studio/electron/renderer'),base:'./',
 plugins:[collect(),mikktspaceBundlePlugin(),react()],worker:{plugins:()=>[mikktspaceBundlePlugin()]},logLevel:'warn',
 build:{outDir:join(app,'dist/electron/renderer'),emptyOutDir:true,target:'chrome142',sourcemap:true}});
mkdirSync(join(app,'dist/electron/renderer/brand'),{recursive:true});
for(const name of ['forgepilot-icon.svg','forgepilot-512.png','forgepilot.ico']){
 const p=resolve('assets/brand',name);inputs.add(p);copyFileSync(p,join(app,'dist/electron/renderer/brand',name));
}
for(const [p,h]of Object.entries(before))assert.equal(hashFile(p),h,p);
const sources=Object.fromEntries([...inputs].map(p=>[resolve(p),hashFile(p)]));
const files=readdirSync(app,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>join(x.parentPath,x.name));
const record={identity:'r18-memory-workbench-prepared/1',applicationRoot:app,runtimeExecutable:old.runtimeExecutable,
 sources,copied:{},hashes:Object.fromEntries(files.map(p=>[p,hashFile(p)])),
 scope:'Current main/preload/renderer/session worker and debug game-runtime; inherited other app assets are byte-bound only. No Release or full source applicability claim.',
 qualification:'NOT_RUN',formalAdmission:false};
const prepared=join(out,'prepared.json');writeFileSync(prepared,JSON.stringify(record,null,2));
const variant={...profile,preparedDelivery:{path:prepared,sha256:hashFile(prepared)},
 buildVariant:'r18-current-memory-workbench/1'};
const profilePath=join(out,'profile.json');writeFileSync(profilePath,JSON.stringify(variant,null,2));
console.log(JSON.stringify({prepared,profile:profilePath}));
