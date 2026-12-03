import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const currentBuild=process.argv[2]==='--current-build';
const paths=process.argv.slice(currentBuild?3:2);assert.equal(paths.length,currentBuild?2:3,'Pass --current-build public/runtime receipts, or ordinary Workbench/public/runtime receipts');
const receipts=paths.map(p=>{const r=JSON.parse(readFileSync(p,'utf8'));assert.equal(r.cases[0].status,'PASS');assert.deepEqual(r.changedInputs,[]);for(const[f,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(f),h,f);return r;});
assert.equal(receipts.at(-1).status,'PASS');assert.equal(receipts.at(-2).status,'PASS');
const prior=currentBuild?undefined:dirname(receipts[0].cases[0].details.receipt);
const source=dirname(receipts.at(-2).cases.find((c:{id:string})=>c.id==='ordinary-project10-mixed-sdk-player15').details.package);
const base=resolve('artifacts/engine-functional/r16-studio-repaint-attribution');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),root=join(out,'project'),appRoot=join(out,'app');
cpSync(source,root,{recursive:true});mkdirSync(join(appRoot,'dist'),{recursive:true});mkdirSync(join(appRoot,'target/debug'),{recursive:true});
for(const name of ['templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(appRoot,name),'junction');
if(prior)symlinkSync(join(prior,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
else mkdirSync(join(appRoot,'dist/electron'),{recursive:true});
for(const name of ['game-runtime.exe','ai-game-player.exe','ui-runtime-v2.exe','kernelctl.exe','studio-host-clock.exe'])cpSync(resolve('target',name==='game-runtime.exe'?'release':'debug',name),join(appRoot,'target/debug',name));
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({out,root,appRoot,prior,observer:resolve('scripts/engine/owned-process-tree.py')}));
const entry=resolve('scripts/engine/r16-studio-repaint-attribution-probe.mjs');
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
const electron=createRequire(import.meta.url)('electron') as string;
const all=(p:string)=>readdirSync(p,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const files=[config];
await runEngineGate('R16','r16-game-ui-audio/1','studio-repaint-attribution','INSTALLED_TIMING_LAYER_BASELINE_NOT_QUALIFICATION',[
 ...currentBuild?[{id:'fresh-current-ordinary-Workbench-build-without-startup-injection',async run(){
  const child=spawn(process.execPath,['scripts/build-electron.mjs'],{env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(appRoot,'dist/electron')},windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const exit=await new Promise<number|null>((yes,no)=>{child.once('close',yes);child.once('error',no);});
  const receipt=join(out,'build.json');writeFileSync(receipt,JSON.stringify({exit,stdout,stderr},null,2));files.push(receipt,...all(join(appRoot,'dist/electron')));assert.equal(exit,0,stderr);return{receipt,build:join(appRoot,'dist/electron')};
 }}]:[],
 {id:'ordinary-public-steady-workload-and-raw-Chromium-timing-layers',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
  const child=spawn(electron,[entry,config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr+=b);
  const timer=setTimeout(()=>child.kill(),180000);const exit=await new Promise<number|null>((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));
  files.push(...readdirSync(out).filter(n=>/[.](json|jsonl|png|mjs)$/.test(n)).map(n=>join(out,n)));
  const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');assert.deepEqual(result.errors,[]);
  return {receipt:join(out,'result.json'),trace:join(out,'trace.json'),qualification:'NOT_RUN',scope:'Raw trace availability and workload only; callbacks are not completed frames.'};
 }}
],[process.argv[1]!,entry,...paths,...receipts.flatMap(r=>Object.keys({...r.hashes,...r.artifactHashes})),...currentBuild?[...all('studio'),...all('schemas'),...all('templates'),'scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','scripts/copy-installed-authoring-fixtures.mjs','package-lock.json']:[],...all(root).filter(p=>!p.includes('\\.aigame\\local\\')),...all(join(appRoot,'target')),config,electron,'docs/testing/R16-STUDIO-STEADY-TRACE.json','docs/testing/R16-STUDIO-REPAINT-ATTRIBUTION.json','docs/testing/R16-UI-INSPECTOR-STARTUP.json','docs/design/R16-MEASUREMENT-CONTRACT.json','scripts/engine/owned-process-tree.py'],()=>files);
