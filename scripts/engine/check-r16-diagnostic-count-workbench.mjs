import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,symlinkSync,writeFileSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { hashFile,runEngineGate } from './evidence.ts';
const input='artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json',r=JSON.parse(readFileSync(input,'utf8'));
assert.equal(r.status,'PASS');for(const [p,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(p),h,p);
const fixture=dirname(Object.keys(r.artifactHashes).find(p=>p.endsWith('input-latency.player.json')));
const base=resolve('artifacts/engine-functional/r16-diagnostic-count-workbench');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const app=join(out,'app');mkdirSync(join(app,'target/debug'),{recursive:true});
const native=['target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/ui-runtime-v2.exe','target/debug/kernelctl.exe','target/debug/studio-host-clock.exe'];
for(const p of native)cpSync(p,join(app,'target/debug',p.split('/').at(-1)));
for(const p of ['templates','schemas','third-party','assets'])symlinkSync(resolve(p),join(app,p),'junction');
const root=join(out,'project');cpSync(fixture,root,{recursive:true});
const original='scripts/engine/r16-studio-input-latency-probe.mjs',extension='scripts/engine/r16-diagnostic-count-workbench-journey.mjs';
const before="    phase = 'close'; await toolbar('停止');";
const originalSource=readFileSync(original,'utf8'),capture='window.inputRuntimeTick=s.tick;';assert.equal(originalSource.split(capture).length,2);
const source=originalSource.replace(capture,capture+'window.panelDiagnostics=s.diagnostics??[];');assert.equal(source.split(before).length,2);
const probe=join(out,'probe.mjs');writeFileSync(probe,source.replace(before,readFileSync(extension,'utf8')+'\n'+before));
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({out,root,appRoot:app,dpi:2,repetition:0,processObserver:resolve('scripts/engine/owned-process-tree.py')},null,2));
const electron=createRequire(import.meta.url)('electron');
const all=p=>readdirSync(p,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const files=[probe,config];
const inputs=[process.argv[1],input,original,extension,'docs/testing/R16-BOTTOM-PANEL-DIAGNOSTIC-COUNT.json','scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','scripts/copy-installed-authoring-fixtures.mjs','scripts/engine/owned-process-tree.py',electron,...native,...Object.keys(r.hashes),...Object.keys(r.artifactHashes),...all('studio'),...all('schemas'),...all('templates')];
async function run(exe,args,env,name,timeout){
 const child=spawn(exe,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const timer=setTimeout(()=>child.kill(),timeout);const exit=await new Promise((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
 const p=join(out,name+'.json');writeFileSync(p,JSON.stringify({exe,args,exit,stdout,stderr}));files.push(p);return{exit,stdout,stderr};
}
await runEngineGate('R16','r16-bottom-panel-diagnostic-count/1','diagnostic-count-workbench','CURRENT_ORDINARY_WORKBENCH_PANEL_AND_ORIGINAL_INPUT_NOT_RSS',[
 {id:'current-isolated-ordinary-studio-build',async run(){const r=await run(process.execPath,['scripts/build-electron.mjs'],{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},'build',300000);assert.equal(r.exit,0,r.stderr);files.push(...all(join(app,'dist/electron')),...all(join(app,'target')));return{app};}},
 {id:'original-dpr2-twenty-inputs-and-eight-real-bottom-panel-selections',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
  const ran=await run(electron,[probe,config],env,'process',120000);files.push(...all(out).filter(p=>!p.includes('\\app\\')&&!p.includes('\\project\\')&&!p.includes('\\user-data\\')));
  const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));assert.equal(ran.exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');assert.equal(result.actions.length,20);assert.equal(result.panelJourney.length,8);return{receipt:join(out,'result.json'),p95:result.p95UpperBoundMs,panels:8};
 }},
],[...new Set(inputs)],()=>[...new Set(files)]);
