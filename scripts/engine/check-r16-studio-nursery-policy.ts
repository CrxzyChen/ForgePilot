import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const [sourcePath, mode] = process.argv.slice(2);
assert(sourcePath && (mode === 'default' || mode === '4'));
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []);
for (const [p,h] of Object.entries({...source.hashes,...source.artifactHashes})) assert.equal(hashFile(p),h,p);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-studio-nursery-policy'); mkdirSync(base,{recursive:true});
const out = mkdtempSync(join(base,'run-')), root = join(out,'project'), appRoot = join(out,'app');
cpSync(join(prior,'project'),root,{recursive:true}); mkdirSync(join(appRoot,'dist'),{recursive:true});
for(const name of ['target','templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(appRoot,name),'junction');
symlinkSync(join(prior,'app/dist/electron'),join(appRoot,'dist/electron'),'junction');
let probe = readFileSync(join(prior,'probe.mjs'),'utf8');
function change(a:string,b:string){assert(probe.includes(a),'Missing frozen anchor: '+a);probe=probe.replace(a,()=>b);}
change(JSON.stringify(prior),JSON.stringify(out));change(JSON.stringify(join(prior,'project')),JSON.stringify(root));change(JSON.stringify(join(prior,'app')),JSON.stringify(appRoot));
change("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {appendFileSync} from 'node:fs';");
change("let win,started=false;", `${mode==='4'?"app.commandLine.appendSwitch('js-flags','--max-semi-space-size=4');":''}
const nurseryMode=${JSON.stringify(mode)};writeFileSync(out+'/requested-policy.json',JSON.stringify({mode:nurseryMode,jsFlags:app.commandLine.getSwitchValue('js-flags'),versions:process.versions}));
let win,started=false;`);
change('for(let cycle=0;cycle<6;cycle++){', `const backing=[];
for(let cycle=0;cycle<6;cycle++){`);
change("previousPixels=pixels;", `previousPixels=pixels;
if(frame===0||frame===60){const value=await js("(()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-overlay');if(!c)throw Error('NO_GAME_CANVAS');const r=c.getBoundingClientRect();return{width:c.width,height:c.height,logical:[r.width,r.height],dpi:devicePixelRatio}})()");backing.push({cycle,frame,...value});write('host-backing',backing);assert.deepEqual([value.width,value.height],[1,1]);assert.deepEqual(value.logical,[1280,720]);assert.equal(value.dpi,expectedDpi);}`);
change("cases.push({id:'same-real-Workbench-parent-6-cycles", `
// The original six RSS samples are complete before starting native tracing.
const command=(method,params={})=>win.webContents.debugger.sendCommand(method,params);
await command('Tracing.start',{categories:'-*,disabled-by-default-memory-infra',transferMode:'ReturnAsStream',streamFormat:'json'});
const dump=await command('Tracing.requestMemoryDump',{deterministic:false,levelOfDetail:'detailed'});assert.equal(dump.success,true);write('post-workload-dump',{dump,metrics:app.getAppMetrics(),afterCycles:cycles.length,forcedGc:false});
let listener;const complete=new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('TRACE_TIMEOUT')),15000);listener=(_e,method,p)=>{if(method==='Tracing.tracingComplete'){clearTimeout(timer);yes(p);}};win.webContents.debugger.on('message',listener);});
try{await command('Tracing.end');const result=await complete;assert(result.stream&&!result.dataLossOccurred);writeFileSync(out+'/post-workload-trace.json','');let bytes=0;
try{for(;;){const part=await command('IO.read',{handle:result.stream,size:1048576});const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=128*1024*1024);appendFileSync(out+'/post-workload-trace.json',data);if(part.eof)break;}}finally{await command('IO.close',{handle:result.stream});}}finally{win.webContents.debugger.off('message',listener);}
cases.push({id:'same-real-Workbench-parent-6-cycles`);
change("qualification:'NOT_RUN',scope:'", "qualification:'NOT_RUN',scope:'DIAGNOSTIC isolated startup nursery policy, product configuration unchanged; post-workload dump follows all original RSS samples. ");
const entry=join(out,'probe.mjs');writeFileSync(entry,probe);
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});
writeFileSync(join(out,'syntax-check.json'),JSON.stringify(syntax));assert.equal(syntax.status,0,syntax.stderr);
const electron=createRequire(import.meta.url)('electron') as string, files=[entry];
let cycles:Array<{cycle:number;closeMs:number;afterCloseTree:{rssBytes:number};closedHeap:{heap:Record<string,number>}}>;
await runEngineGate('R16','r16-game-ui-audio/1','studio-nursery-policy-'+mode,'DIAGNOSTIC_STARTUP_POLICY_NOT_ADOPTED',[
 {id:'same-build-six-full-original-workloads-host-one-pixel-and-post-workload-native-dump',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_')&&key.includes('GATE'))delete env[key];
  const child=spawn(electron,[entry],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>{stdout=(stdout+b).slice(-200000);process.stdout.write(b);});child.stderr.on('data',b=>stderr=(stderr+b).slice(-200000));
  const timer=setTimeout(()=>child.kill(),240000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));
  files.push(...readdirSync(out).filter(n=>/[.](json|png)$/.test(n)).map(n=>join(out,n)));
  const receipt=join(out,'workbench-result.json'), result=JSON.parse(readFileSync(receipt,'utf8'));
  assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');assert.equal(result.cycles,6);assert.deepEqual(result.errors,[]);
  const policy=JSON.parse(readFileSync(join(out,'requested-policy.json'),'utf8'));assert.equal(policy.jsFlags,mode==='4'?'--max-semi-space-size=4':'');
  const backing=JSON.parse(readFileSync(join(out,'host-backing.json'),'utf8'));assert.equal(backing.length,12);
  cycles=JSON.parse(readFileSync(join(out,'cycles.json'),'utf8'));
  return{receipt,cycles:6,backingSamples:12,mode,requestedJsFlags:policy.jsFlags,scope:'Original workload checks retained. Switch string alone does not prove V8 sizing; native dump is analyzed independently.'};
 }},
 {id:'original-first-warm-every-cycle32MiB-and-close2000ms-budgets',run(){
  assert.equal(cycles.length,6);const warm=cycles[0]!.afterCloseTree.rssBytes;
  const rows=cycles.map(c=>({cycle:c.cycle,growthMiB:(c.afterCloseTree.rssBytes-warm)/1048576,closeMs:c.closeMs,heap:c.closedHeap.heap}));
  const p=join(out,'cycle-budgets.json');writeFileSync(p,JSON.stringify({rows,budgetMiB:32,closeMs:2000,qualification:'NOT_RUN'},null,2));files.push(p);
  assert(rows.every(r=>r.growthMiB<=32),'Original32MiB budget exceeded');assert(rows.every(r=>r.closeMs<=2000));return{rows};
 }}
],[process.argv[1]!,sourcePath,'docs/testing/R16-STUDIO-NURSERY-POLICY.json',...Object.keys(source.hashes),...Object.keys(source.artifactHashes),electron],()=>files);
