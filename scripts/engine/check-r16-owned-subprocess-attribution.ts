import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const sourcePath = process.argv[2], mode = '4';
assert(sourcePath);
const mechanismPath=process.argv[3]!;assert(mechanismPath);
const mechanism=JSON.parse(readFileSync(mechanismPath,'utf8'));assert.equal(mechanism.status,'PASS');assert.equal(mechanism.cases.length,4);assert(mechanism.cases.every((c:{status:string})=>c.status==='PASS'));
for(const[p,h]of Object.entries(mechanism.hashes))assert.equal(hashFile(p),h,p);
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p,h] of Object.entries({...source.hashes,...source.artifactHashes})) assert.equal(hashFile(p),h,p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-owned-subprocess-attribution'); mkdirSync(base,{recursive:true});
const out = mkdtempSync(join(base,'run-')), root = join(out,'project'), appRoot = join(out,'app');
cpSync(join(prior,'project'),root,{recursive:true}); mkdirSync(join(appRoot,'dist'),{recursive:true});
for(const name of ['target','templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(appRoot,name),'junction');
symlinkSync(join(prior,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
let probe = readFileSync(join(prior,'probe.mjs'),'utf8');
function change(a:string,b:string){assert(probe.includes(a),'Missing frozen anchor: '+a);probe=probe.replace(a,()=>b);}
change(JSON.stringify(prior),JSON.stringify(out));change(JSON.stringify(join(prior,'project')),JSON.stringify(root));change(JSON.stringify(join(prior,'app')),JSON.stringify(appRoot));
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';");
change("let win,started=false;", `${mode==='4'?"app.commandLine.appendSwitch('js-flags','--max-semi-space-size=4');":''}
app.commandLine.appendSwitch('force-gpu-mem-available-mb','128');
const nurseryMode=${JSON.stringify(mode)};writeFileSync(out+'/requested-policy.json',JSON.stringify({mode:nurseryMode,compositorBudgetMiB:app.commandLine.getSwitchValue('force-gpu-mem-available-mb'),jsFlags:app.commandLine.getSwitchValue('js-flags'),versions:process.versions}));
let win,started=false;`);
change("qualification:'NOT_RUN',scope:'", "qualification:'NOT_RUN',scope:'DIAGNOSTIC twelve cycles with owned command-line metadata and JS subprocess launch records; original memory totals retained but not RSS qualification; product configuration unchanged. ");
change(JSON.stringify(resolve('scripts/engine/owned-process-tree.py')),JSON.stringify(resolve('scripts/engine/owned-process-command-lines.py')));
change('for(let cycle=0;cycle<30;cycle++){','for(let cycle=0;cycle<12;cycle++){');
change('total:30,ticks:', 'total:12,ticks:');
change('same-real-Workbench-parent-30-cycles','diagnostic-owned-subprocess-12-cycles');
change('let win,started=false;', `
const processSpawns=[];
for(const name of ['spawn','execFile']){const original=cp[name];cp[name]=function(...args){
 const row={method:name,command:String(args[0]),args:Array.isArray(args[1])?args[1]:[],requestedAt:performance.now(),wallTimeMs:Date.now(),stack:new Error().stack};
 const child=Reflect.apply(original,this,args);row.pid=child.pid;processSpawns.push(row);write('process-spawns',processSpawns);
 child.once('close',(code,signal)=>{row.closedAt=performance.now();row.exit=code;row.signal=signal;write('process-spawns',processSpawns);});return child;
};}syncBuiltinESMExports();
let win,started=false;`);
const entry=join(out,'probe.mjs');writeFileSync(entry,probe);
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});
writeFileSync(join(out,'syntax-check.json'),JSON.stringify(syntax));assert.equal(syntax.status,0,syntax.stderr);
const electron=createRequire(import.meta.url)('electron') as string, files=[entry];

await runEngineGate('R16','r16-game-ui-audio/1','owned-subprocess-attribution','OWNED_PROCESS_KIND_ATTRIBUTION_NOT_QUALIFICATION',[
 {id:'same-build-twelve-full-workloads-and-owned-command-line-metadata',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_')&&key.includes('GATE'))delete env[key];
  const child=spawn(electron,[entry],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>{stdout=(stdout+b).slice(-200000);process.stdout.write(b);});child.stderr.on('data',b=>stderr=(stderr+b).slice(-200000));
  const timer=setTimeout(()=>child.kill(),300000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));
  files.push(...readdirSync(out).filter(n=>/[.](json|png)$/.test(n)).map(n=>join(out,n)));
  const receipt=join(out,'workbench-result.json'), result=JSON.parse(readFileSync(receipt,'utf8'));
  assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');assert.equal(result.cycles,12);assert.deepEqual(result.errors,[]);
  const policy=JSON.parse(readFileSync(join(out,'requested-policy.json'),'utf8'));assert.equal(policy.jsFlags,mode==='4'?'--max-semi-space-size=4':'');assert.equal(policy.compositorBudgetMiB,'128');
  const observed=JSON.parse(readFileSync(join(out,'process-observations.json'),'utf8'));assert.equal(observed.length,25);for(const o of observed){const tree=JSON.parse(o.attempts.at(-1).stdout);assert(tree.processes.every((p:{status:string})=>p.status==='MEASURED'));assert(tree.processes.some((p:{diagnosticCommandLine?:unknown})=>p.diagnosticCommandLine));}
  return{receipt,cycles:12,mode,requestedJsFlags:policy.jsFlags,scope:'Twelve original full workloads, diagnostic owned command lines and JS subprocess records; no memory qualification or process-kind inference from names.'};
 }}
],[process.argv[1]!,sourcePath,'docs/testing/R16-OWNED-SUBPROCESS-ATTRIBUTION.json','scripts/engine/owned-process-command-lines.py',mechanismPath,...Object.keys(mechanism.hashes),...Object.keys(source.hashes),...Object.keys(source.artifactHashes),electron],()=>files);
