import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve,relative,sep} from 'node:path';
import {spawn} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';

const out=mkdtempSync(resolve('artifacts/engine-product/N15/06-save-evolution/electron-'));
const sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
const bindingArg=process.argv[2];assert(bindingArg);const binding=JSON.parse(readFileSync(bindingArg,'utf8'));const executable=resolve(bindingArg,'..',binding.executable);assert.equal(sha(executable),binding.sha256);assert.equal(binding.buildProfile,'release');
const candidate=JSON.parse(readFileSync('artifacts/engine-product/N15/06-save-evolution/sources-candidate-02.json','utf8'));assert.deepEqual(candidate.native,binding.sources);
const inputs:Record<string,string>={...candidate.native,...candidate.host,...Object.fromEntries(['scripts/check-n15-save-evolution-electron.ts','scripts/check-n15-save-evolution-electron-probe.ts','scripts/n15-save-evolution-source.mjs'].map(p=>[p,sha(p)]))};
for(const [p,h]of Object.entries(inputs))assert.equal(sha(p),h,p);writeFileSync(join(out,'source-inputs.json'),JSON.stringify(inputs,null,2));
const appRoot=join(out,'app'),project=join(out,'project');mkdirSync(appRoot);mkdirSync(join(out,'observation'));
const previous=resolve('artifacts/engine-product/N14/07-offline-delivery/electron-OMyTMv/app');
for(const name of ['target','templates','third-party','package.json'])cpSync(join(previous,name),join(appRoot,name),{recursive:true});
// The isolated build's trusted native root is its build cwd. Keep Host and
// compute-service on that same installation; do not weaken executable admission.
for(const name of ['studio','lib','scripts','docs','schemas','fixtures','assets','sdk'])cpSync(resolve(name),join(appRoot,name),{recursive:true});
for(const name of ['kernelctl','game-runtime','studio-compute-guard','ui-runtime-v2'])cpSync(resolve('target/debug/'+name+'.exe'),join(appRoot,'target/debug',name+'.exe'));
cpSync(executable,join(appRoot,'target/debug/ai-game-player.exe'));writeFileSync(join(out,'player-binding.json'),JSON.stringify({binding:bindingArg,...binding},null,2));
const source=resolve('artifacts/engine-product/N15/04-structured-progress/electron-ZIjlZC/project');cpSync(source,project,{recursive:true,filter:p=>!relative(source,p).split(sep).some(x=>['.aigame','out','.ai','.codex','.agents'].includes(x))});

const run=async(exe:string,args:string[],env:NodeJS.ProcessEnv,log:string,ms:number)=>{const child=spawn(exe,args,{cwd:appRoot,windowsHide:true,env:{...process.env,...env},stdio:['ignore','pipe','pipe']});let text='';child.stdout.on('data',b=>{text+=b});child.stderr.on('data',b=>{text+=b});const timer=setTimeout(()=>child.kill(),ms);const code=await new Promise((ok,fail)=>{child.once('error',fail);child.once('close',ok)});clearTimeout(timer);writeFileSync(join(out,log),text);assert.equal(code,0,text.slice(-4000));};
console.log(JSON.stringify({out,stage:'building'}));await run(process.execPath,['scripts/build-electron.mjs'],{},'build.log',180000);
await build({entryPoints:['scripts/check-n15-save-evolution-electron-probe.ts'],outfile:join(out,'probe.cjs'),bundle:true,platform:'node',format:'cjs',external:['electron']});
console.log(JSON.stringify({out,stage:'ordinary-electron'}));await run(electron as unknown as string,[join(out,'probe.cjs')],{AIGAME_STUDIO_ROOT:appRoot,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_STUDIO_UI2_GATE_PROJECT:project,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'service'),AIGAME_NATIVE_PREVIEW_OBSERVATION:JSON.stringify({version:'native-game-host-observation/1',frames:32768,directory:join(out,'observation')}),N14_SAVE_OUTPUT:out,N14_SAVE_MAIN:join(appRoot,'dist/electron/main/main.js')},'electron.log',600000);
const report=JSON.parse(readFileSync(join(out,'electron-result.json'),'utf8'));assert.equal(report.status,'PASS');for(const [p,h]of Object.entries(inputs))assert.equal(sha(p),h,p);console.log(JSON.stringify({out,status:'PASS',cases:report.cases.length}));
