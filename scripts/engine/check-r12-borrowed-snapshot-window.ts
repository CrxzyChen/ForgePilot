import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {hashFile,runEngineGate} from './evidence.ts';
const failurePath='artifacts/engine-functional/R12/P74-02/run-TGJtro/result.json';
const failure=JSON.parse(readFileSync(failurePath,'utf8'));
const packagePath=resolve('artifacts/engine-functional/r12-acceptance/run-OeZ86E/resource-delivery/player-package.json');
const walk=(p:string):string[]=>readdirSync(p).flatMap(n=>{const f=join(p,n);return statSync(f).isDirectory()?walk(f):[f]});
const diagnosticPath='artifacts/engine-functional/r12-current-cpu-diagnostic/run-AKgbvK/result.json';
const diagnostic=JSON.parse(readFileSync(diagnosticPath,'utf8'));
assert.equal(hashFile(packagePath),diagnostic.hashes[packagePath]);
const commandPath=resolve('artifacts/engine-functional/r12-acceptance/run-OeZ86E/window-command.json');
assert.equal(hashFile(commandPath),failure.artifactHashes[commandPath]);
assert.equal(resolve(JSON.parse(readFileSync(commandPath,'utf8')).command[3]),packagePath);
// Pre-repair diagnostic pins the same original package. Resource content hashes
// remain admitted by the ordinary Player, and this run binds every fixture byte.
const fixtureFiles=walk(resolve('artifacts/engine-functional/r12-acceptance/run-OeZ86E/resource-delivery'));
const contract=JSON.parse(readFileSync('docs/design/R12-SPACE-RESOURCE-CONTRACT.json','utf8'));
const root='artifacts/engine-functional/r12-borrowed-snapshot-window';mkdirSync(root,{recursive:true});const out=mkdtempSync(resolve(root,'run-'));
const binary=resolve('target/release/ai-game-player.exe'),window=join(out,'ordinary-window'),files:string[]=[];
await runEngineGate('R12','r12-space-resources/1','borrowed-snapshot-window','ORIGINAL_RELEASE_WINDOW_NUMERIC_QUALIFICATION',[
 {id:'original1024instances720frames120inputs-with-unchanged-budget',run(){
  const args=['scripts/engine/check-resource-window.py',binary,packagePath,window];
  const p=spawnSync('python',args,{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
  const command=join(out,'process.json');writeFileSync(command,JSON.stringify({command:['python',...args],exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr},null,2));files.push(command,...walk(window));
  assert(!p.error);assert.equal(p.status,0,p.stdout+p.stderr);
  const report=JSON.parse(readFileSync(join(window,'result.json'),'utf8'));assert.equal(report.status,'PASS');assert.deepEqual(report.failures,[]);assert.deepEqual(report.skips,[]);assert.equal(report.samples.length,120);
  const cpu=report.player.frameTimings.slice(120,720),gpu=report.player.gpuFrameTimings.samples.slice(120,720);assert.equal(cpu.length,600);assert.equal(gpu.length,600);
  const frames=cpu.map((c:{hostRenderMs:number},i:number)=>{assert.equal(gpu[i].frame,i+121);return{frame:i+121,cpuMs:c.hostRenderMs,gpuMs:gpu[i].renderPassMs,processingMs:c.hostRenderMs+gpu[i].renderPassMs}});
  const p95=[...frames].map(f=>f.processingMs).sort((a,b)=>a-b)[569]!;
  const budget=contract.budgets.frameElapsedP95Ms;assert.equal(budget,16.7);
  const summary=join(out,'processing.json');writeFileSync(summary,JSON.stringify({processingP95Ms:p95,budgetMs:budget,frames,inputP95Ms:report.inputP95Ms,scope:'Original redraw handler plus same-frame main GPU pass; excludes claim of stable60FPS or photon latency'},null,2));files.push(summary);
  assert(p95<=budget,`Frame processing ${p95} > ${budget}`);
  return{processingP95Ms:p95,inputP95Ms:report.inputP95Ms,frames:600,warmup:120,inputEvents:120,budgetMs:budget,summary};
 }},
],[failurePath,diagnosticPath,commandPath,...fixtureFiles,'docs/design/R12-SPACE-RESOURCE-CONTRACT.json','docs/design/R12-BORROWED-SNAPSHOT-FIELDS-CONTRACT.json','scripts/engine/check-resource-window.py','scripts/engine/check-r12-borrowed-snapshot-window.ts',binary,'Cargo.toml','Cargo.lock',...walk('crates/player'),...walk('crates/engine-runtime')],()=>files);
