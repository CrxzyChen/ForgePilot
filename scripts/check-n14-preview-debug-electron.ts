import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';
import {composeProject} from '../studio/project/template-composer.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N14/05-preview-debug/electron-'));
const sha=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const inputs=Object.fromEntries(['studio/electron/preview-debug-verification.ts','studio/electron/renderer/RuntimeDebugPanel.tsx','studio/electron/renderer/NativePreviewProblems.tsx','studio/electron/renderer/use-native-preview.ts','studio/electron/renderer/Workbench.tsx','studio/workspace/runtime-control-service.ts','studio/workspace/studio-command-registry.ts','studio/workspace/native-preview-service.ts','studio/workspace/player-diagnostic-worker.ts',import.meta.filename,'scripts/build-electron.mjs'].map(path=>[path,sha(path)]));
writeFileSync(join(out,'source-inputs.json'),JSON.stringify(inputs,null,2)+'\n');
const appRoot=join(out,'app');mkdirSync(join(appRoot,'target/debug'),{recursive:true});
const project={root:join(out,'project')};mkdirSync(project.root);composeProject({destination:project.root,templateRoot:resolve('templates'),name:'N14 Debug Authoring',namespace:'n14-debug-authoring',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});mkdirSync(join(out,'observation'));
cpSync('package.json',join(appRoot,'package.json'));cpSync('templates',join(appRoot,'templates'),{recursive:true});
cpSync('sdk',join(appRoot,'sdk'),{recursive:true});
mkdirSync(join(appRoot,'third-party/ai-game-sans-sc'),{recursive:true});copyFileSync('third-party/ai-game-sans-sc/AIGameSansSC.ttf',join(appRoot,'third-party/ai-game-sans-sc/AIGameSansSC.ttf'));
for(const name of ['kernelctl','game-runtime','studio-compute-guard','ui-runtime-v2'])copyFileSync('target/debug/'+name+'.exe',join(appRoot,'target/debug',name+'.exe'));
const run=async(exe:string,args:string[],env:NodeJS.ProcessEnv,log:string,ms:number)=>{
  const child=spawn(exe,args,{env:{...process.env,...env},windowsHide:true,stdio:['ignore','pipe','pipe']});let text='';
  child.stdout.on('data',b=>{text+=b;});child.stderr.on('data',b=>{text+=b;});
  const timer=setTimeout(()=>child.kill(),ms);
  const code=await new Promise<number|null>((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});clearTimeout(timer);
  writeFileSync(join(out,log),text);assert.equal(code,0,text.slice(-10000));
};
console.log(JSON.stringify({out,project:project.root,stage:'build'}));
await run(process.execPath,['scripts/build-electron.mjs'],{AIGAME_STUDIO_BUILD_OUTPUT:join(appRoot,'dist/electron')},'build.log',180000);
console.log(JSON.stringify({out,stage:'waiting-release-binding'}));
const until=Date.now()+600000;while(!existsSync('artifacts/engine-product/N11/build-ordinary-n14-04-windows-01/binding.json')){if(Date.now()>until)throw Error('release binding timeout');await new Promise(r=>setTimeout(r,1000));}
copyFileSync('artifacts/engine-product/N11/build-ordinary-n14-04-windows-01/player.exe',join(appRoot,'target/debug/ai-game-player.exe'));
const binding=JSON.parse(readFileSync('artifacts/engine-product/N11/build-ordinary-n14-04-windows-01/binding.json','utf8'));
assert.equal(sha(join(appRoot,'target/debug/ai-game-player.exe')),binding.sha256);
writeFileSync(join(out,'executables.json'),JSON.stringify(Object.fromEntries(['kernelctl','game-runtime','studio-compute-guard','ui-runtime-v2','ai-game-player'].map(name=>[name,sha(join(appRoot,'target/debug',name+'.exe'))])),null,2)+'\n');
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({mode:'preview-debug',output:out}));
console.log(JSON.stringify({out,stage:'ordinary-electron'}));
await run(electron as unknown as string,[join(appRoot,'dist/electron/main/main.js')],{
 AIGAME_NATIVE_PREVIEW_OBSERVATION:JSON.stringify({version:'native-game-host-observation/1',frames:32768,directory:join(out,'observation')}),AIGAME_STUDIO_ROOT:appRoot,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_STUDIO_R9_GATE_PROJECT:project.root,
 AIGAME_STUDIO_UI2_GATE_PROJECT:project.root,AIGAME_STUDIO_R9_GATE_CONFIG:config,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'service'),
},'electron.log',540000);
const report=JSON.parse(readFileSync(join(out,'electron-result.json'),'utf8'));assert.equal(report.status,'PASS');console.log(JSON.stringify({out,status:report.status,cases:report.cases.length}));
for(const [path,hash] of Object.entries(inputs))assert.equal(sha(path),hash,path);
