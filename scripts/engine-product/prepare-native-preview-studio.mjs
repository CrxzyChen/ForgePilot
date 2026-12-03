import assert from 'node:assert/strict';
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-preview-studio-')),app=join(out,'app');mkdirSync(app);
const hashes={};
for(const name of ['templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(app,name),'junction');
copyFileSync('package.json',join(app,'package.json'));
const binaries=join(app,'target/debug');mkdirSync(binaries,{recursive:true});
for(const path of ['target/release/ai-game-player.exe','target/release/game-runtime.exe','target/release/ui-runtime-v2.exe','target/debug/kernelctl.exe']){
 if(!existsSync(path))throw Error('MISSING_BINARY:'+path);
 const target=join(binaries,path.split('/').at(-1));copyFileSync(path,target);hashes[resolve(path)]=hashFile(path);hashes[target]=hashFile(target);
}
const baseline=JSON.parse(readFileSync('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/prepared.json','utf8'));
const project=join(out,'fixture/mixed');
for(const [path,hash]of Object.entries(baseline.projectHashes)){
 assert.equal(hashFile(path),hash);const relative=path.slice(baseline.project.length+1);assert(relative&&!relative.includes('..'));const target=join(project,relative);mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);hashes[target]=hashFile(target);
}
// Observe build inputs only: no transform of runtime or renderer code.
globalThis.__nativePreviewBuild=()=>({name:'native-preview-build-inputs',enforce:'pre',transform(_code,id){const file=id.split('?')[0];if(!file.includes('\0')&&existsSync(file))hashes[resolve(file)]=hashFile(file);}});
let build=readFileSync('scripts/build-electron.mjs','utf8');
for(const dep of ['./mikktspace-bundle-plugin.mjs','./copy-installed-authoring-fixtures.mjs'])build=build.replace("from '"+dep+"'",'from '+JSON.stringify(pathToFileURL(resolve('scripts',dep)).href));
const marker='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])]';assert.equal(build.split(marker).length,2);build=build.replace(marker,'plugins: [mikktspaceBundlePlugin(), globalThis.__nativePreviewBuild(), ...(options.plugins ?? [])]');
const entry=join(out,'build.mjs');writeFileSync(entry,build);process.env.AIGAME_STUDIO_BUILD_OUTPUT=join(app,'dist/electron');
try{await import(pathToFileURL(entry).href);}finally{delete process.env.AIGAME_STUDIO_BUILD_OUTPUT;delete globalThis.__nativePreviewBuild;}
const wrapper=join(out,'main.mjs');
writeFileSync(wrapper,`import {app} from 'electron';import {pathToFileURL} from 'node:url';
app.on('browser-window-created',(_e,w)=>w.once('ready-to-show',()=>{w.setContentSize(1440,900);w.showInactive();}));
await import(pathToFileURL(${JSON.stringify(join(app,'dist/electron/main/main.js'))}).href);
`);
for(const e of readdirSync(join(app,'dist/electron'),{recursive:true,withFileTypes:true}).filter(e=>e.isFile())){const file=join(e.parentPath,e.name);hashes[file]=hashFile(file);}
for(const file of [wrapper,import.meta.filename,'scripts/build-electron.mjs','docs/development/contracts/N08-NATIVE-GAME-HOST.json'])hashes[resolve(file)]=hashFile(file);
const prepared={identity:'n08-native-preview-studio/1',status:'PREPARED_NOT_RUN',app,project,entry:wrapper,electron:resolve('node_modules/electron/dist/electron.exe'),bootstrap:resolve('target/debug/studio-launcher.exe'),hashes};
for(const file of [prepared.electron,prepared.bootstrap])hashes[file]=hashFile(file);
for(const [file,hash]of Object.entries(hashes))assert.equal(hashFile(file),hash,file);
writeFileSync(join(out,'prepared.json'),JSON.stringify(prepared,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
