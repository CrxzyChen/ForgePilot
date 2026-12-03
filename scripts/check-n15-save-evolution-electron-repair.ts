import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,relative,sep,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
const [bindingArg,installedArg]=process.argv.slice(2);assert(bindingArg&&installedArg);
const out=mkdtempSync(resolve('artifacts/engine-product/N15/06-save-evolution/electron-repair-')),appRoot=resolve(installedArg),project=join(out,'project');mkdirSync(join(out,'observation'));
const sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
const binding=JSON.parse(readFileSync(bindingArg,'utf8')),source=JSON.parse(readFileSync('artifacts/engine-product/N15/06-save-evolution/sources-candidate-05.json','utf8'));assert.deepEqual(binding.sources,source.native);assert.equal(sha(resolve(dirname(bindingArg),binding.executable)),binding.sha256);assert.equal(sha(join(appRoot,'target/debug/ai-game-player.exe')),binding.sha256);
const inputs:Record<string,string>={...source.native,...source.host,...Object.fromEntries(['scripts/check-n15-save-evolution-electron-repair.ts','scripts/check-n15-save-evolution-electron-probe.ts','scripts/n15-save-evolution-source.mjs'].map(p=>[p,sha(p)]))};
for(const[p,h]of Object.entries(inputs))assert.equal(sha(p),h,p);writeFileSync(join(out,'source-inputs.json'),JSON.stringify(inputs,null,2)+'\n');
// Reuse the already built, unchanged Studio installation; verify every compiled
// Host input in that installation instead of rebuilding an identical UI.
for(const[p,h]of Object.entries(source.host)as Array<[string,string]>)assert.equal(sha(join(appRoot,p)),h,p);
writeFileSync(join(out,'installation.json'),JSON.stringify({appRoot,binding:bindingArg,executable:binding.sha256,hostInputs:source.host},null,2)+'\n');
const original=resolve('artifacts/engine-product/N15/04-structured-progress/electron-ZIjlZC/project');cpSync(original,project,{recursive:true,filter:p=>!relative(original,p).split(sep).some(x=>['.aigame','out','.git','.ai','.codex'].includes(x))});
await build({entryPoints:['scripts/check-n15-save-evolution-electron-probe.ts'],outfile:join(out,'probe.cjs'),bundle:true,platform:'node',format:'cjs',external:['electron']});
console.log(JSON.stringify({out,stage:'ordinary-electron'}));
const child=spawn(electron as unknown as string,[join(out,'probe.cjs')],{cwd:appRoot,windowsHide:true,env:{...process.env,AIGAME_STUDIO_ROOT:appRoot,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_STUDIO_UI2_GATE_PROJECT:project,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'service'),AIGAME_NATIVE_PREVIEW_OBSERVATION:JSON.stringify({version:'native-game-host-observation/1',frames:32768,directory:join(out,'observation')}),N14_SAVE_OUTPUT:out,N14_SAVE_MAIN:join(appRoot,'dist/electron/main/main.js')},stdio:['ignore','pipe','pipe']});
let log='';child.stdout.on('data',b=>{log+=b;});child.stderr.on('data',b=>{log+=b;});const timer=setTimeout(()=>child.kill(),600000);
const code=await new Promise<number|null>((ok,no)=>{child.once('error',no);child.once('close',ok);});clearTimeout(timer);writeFileSync(join(out,'electron.log'),log);assert.equal(code,0,log.slice(-4000));
const result=JSON.parse(readFileSync(join(out,'electron-result.json'),'utf8'));assert.equal(result.status,'PASS');for(const[p,h]of Object.entries(inputs))assert.equal(sha(p),h,p);console.log(JSON.stringify({out,status:'PASS',cases:result.cases.length}));
