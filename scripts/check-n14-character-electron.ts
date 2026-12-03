import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';
const out=mkdtempSync(resolve('artifacts/engine-product/N14/02-character-authoring/electron-'));
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const before=JSON.parse(readFileSync('artifacts/engine-product/N14/02-character-authoring/sources-before.json','utf8'));
for(const [path,hash] of Object.entries(before.native))assert.equal(sha(path),hash,path);
const inputs=Object.fromEntries([...Object.keys(before.host), 'studio/workspace/changesets/preview-capacity.ts', import.meta.filename,
 'scripts/check-n14-character-electron-probe.mjs','scripts/build-electron.mjs'].map(path=>[path,sha(path)]));
writeFileSync(join(out,'source-inputs.json'),JSON.stringify(inputs,null,2)+'\n');
const appRoot=join(out,'app'), root=join(out,'project');mkdirSync(join(appRoot,'target/debug'),{recursive:true});
// The frozen pre-fix reproduction installed only the policy, never the import.
cpSync('artifacts/engine-product/N14/02-character-authoring/prepare-before-01/project',root,{recursive:true});
cpSync('package.json',join(appRoot,'package.json'));cpSync('templates',join(appRoot,'templates'),{recursive:true});
mkdirSync(join(appRoot,'third-party/ai-game-sans-sc'),{recursive:true});copyFileSync('third-party/ai-game-sans-sc/AIGameSansSC.ttf',join(appRoot,'third-party/ai-game-sans-sc/AIGameSansSC.ttf'));
for(const name of ['kernelctl','game-runtime','studio-compute-guard'])copyFileSync('target/debug/'+name+'.exe',join(appRoot,'target/debug',name+'.exe'));
copyFileSync('artifacts/engine-product/N11/build-ordinary-ca01-windows-01/player.exe',join(appRoot,'target/debug/ai-game-player.exe'));
const binding=JSON.parse(readFileSync('artifacts/engine-product/N11/build-ordinary-ca01-windows-01/binding.json','utf8'));
assert.equal(sha(join(appRoot,'target/debug/ai-game-player.exe')),binding.sha256);
const run=async(exe:string,args:string[],log:string,ms:number)=>{
 const env={...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(appRoot,'dist/electron')};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let text='';
 child.stdout.on('data',b=>{text+=b;});child.stderr.on('data',b=>{text+=b;});
 const timer=setTimeout(()=>child.kill(),ms);
 const code=await new Promise<number|null>((done,reject)=>{child.on('error',reject);child.on('close',done);});clearTimeout(timer);
 writeFileSync(join(out,log),text);assert.equal(code,0,text.slice(-8000));
};
console.log(JSON.stringify({out,root,stage:'build'}));
await run(process.execPath,['scripts/build-electron.mjs'],'build.log',180000);
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({out,root,appRoot:resolve('.'),mainEntry:join(appRoot,'dist/electron/main/main.js')}));
console.log(JSON.stringify({out,stage:'ordinary-electron-import'}));
await run(electron as unknown as string,['scripts/check-n14-character-electron-probe.mjs',config],'electron.log',800000);
const report=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));assert.equal(report.status,'PASS');
for(const [path,hash] of Object.entries(inputs))assert.equal(sha(path),hash,path);
console.log(JSON.stringify({out,status:report.status,cases:report.cases}));
