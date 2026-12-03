import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N14/01-source-handoff/electron-'));
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const before=JSON.parse(readFileSync('artifacts/engine-product/N14/01-source-handoff/sources-before.json','utf8'));
for(const [path,hash] of Object.entries(before.native))assert.equal(sha(path),hash,path);
const inputs=Object.fromEntries([...Object.keys(before.host),
 'studio/contracts/source-handoff.ts','studio/workspace/source-handoff.ts',
 'studio/electron/renderer/features/documents/source-handoff.ts',
 'studio/electron/renderer/features/documents/use-source-handoff.ts',
 'studio/electron/renderer/features/documents/SourceHandoffDialog.tsx',
 'studio/electron/source-handoff-verification.ts',import.meta.filename,
 'scripts/build-electron.mjs',
].map(path=>[path,sha(path)]));
writeFileSync(join(out,'source-inputs.json'),JSON.stringify(inputs,null,2)+'\n');
const appRoot=join(out,'app');mkdirSync(join(appRoot,'target/debug'),{recursive:true});
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'manager'),engineVersion:'0.4.0-preview.1'});
const project=manager.createProject({parentDirectory:out,name:'N14 source handoff',directoryName:'project',preset:'empty-2d',initializeGit:false});
writeFileSync(join(project.root,'handoff.txt'),'base');
mkdirSync(join(project.root,'models'),{recursive:true});
copyFileSync('artifacts/r9-scheduling-baseline-RwsB74/model.json',join(project.root,'models/handoff.model.json'));
manager.closeProject();
cpSync('package.json',join(appRoot,'package.json'));cpSync('templates',join(appRoot,'templates'),{recursive:true});
mkdirSync(join(appRoot,'third-party/ai-game-sans-sc'),{recursive:true});copyFileSync('third-party/ai-game-sans-sc/AIGameSansSC.ttf',join(appRoot,'third-party/ai-game-sans-sc/AIGameSansSC.ttf'));
for(const name of ['kernelctl','game-runtime','studio-compute-guard'])copyFileSync('target/debug/'+name+'.exe',join(appRoot,'target/debug',name+'.exe'));
copyFileSync('artifacts/engine-product/N11/build-ordinary-ca01-windows-01/player.exe',join(appRoot,'target/debug/ai-game-player.exe'));
const binding=JSON.parse(readFileSync('artifacts/engine-product/N11/build-ordinary-ca01-windows-01/binding.json','utf8'));
assert.equal(sha(join(appRoot,'target/debug/ai-game-player.exe')),binding.sha256);
writeFileSync(join(out,'executables.json'),JSON.stringify(Object.fromEntries(['kernelctl','game-runtime','studio-compute-guard','ai-game-player'].map(name=>[name,sha(join(appRoot,'target/debug',name+'.exe'))])),null,2)+'\n');
const run=async(exe:string,args:string[],env:NodeJS.ProcessEnv,log:string,ms:number)=>{
  const child=spawn(exe,args,{env:{...process.env,...env},windowsHide:true,stdio:['ignore','pipe','pipe']});let text='';
  child.stdout.on('data',b=>{text+=b;});child.stderr.on('data',b=>{text+=b;});
  const timer=setTimeout(()=>child.kill(),ms);
  const code=await new Promise<number|null>((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});clearTimeout(timer);
  writeFileSync(join(out,log),text);assert.equal(code,0,text.slice(-10000));
};
console.log(JSON.stringify({out,project:project.root,stage:'build'}));
await run(process.execPath,['scripts/build-electron.mjs'],{AIGAME_STUDIO_BUILD_OUTPUT:join(appRoot,'dist/electron')},'build.log',180000);
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({mode:'source-handoff',output:out}));
console.log(JSON.stringify({out,stage:'ordinary-electron'}));
await run(electron as unknown as string,[join(appRoot,'dist/electron/main/main.js')],{
 AIGAME_STUDIO_ROOT:appRoot,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_STUDIO_R9_GATE_PROJECT:project.root,
 AIGAME_STUDIO_UI2_GATE_PROJECT:project.root,AIGAME_STUDIO_R9_GATE_CONFIG:config,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'service'),
},'electron.log',420000);
const report=JSON.parse(readFileSync(join(out,'electron-result.json'),'utf8'));assert.equal(report.status,'PASS');console.log(JSON.stringify({out,status:report.status,cases:report.cases.length}));
for(const [path,hash] of Object.entries(inputs))assert.equal(sha(path),hash,path);
