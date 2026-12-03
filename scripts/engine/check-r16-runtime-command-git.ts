import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const sourcePath = 'artifacts/engine-functional/R16/studio-stable-poll-repetition-1/run-I43UfJ/result.json';
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
const prior = dirname(source.cases[0].details.receipt), fixture = join(prior, 'project');
// Only reuse the owned fixture; this runner always builds the current product.
const fixtureHashes = Object.entries(source.hashes).filter(([p]) => resolve(p).startsWith(resolve(fixture) + '\\'));
assert(fixtureHashes.length > 0);
for (const [p,h] of fixtureHashes) assert.equal(hashFile(p),h,p);
const base = resolve('artifacts/engine-functional/r16-runtime-command-git'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'), appRoot = join(out, 'app');
cpSync(fixture, root, { recursive: true }); mkdirSync(appRoot);
for (const name of ['target','templates','schemas','third-party','assets']) symlinkSync(resolve(name),join(appRoot,name),'junction');
const allFiles = (path: string) => readdirSync(path,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const inputs = [process.argv[1]!, 'scripts/engine/evidence.ts', 'docs/testing/R16-RUNTIME-COMMAND-GIT.json', 'docs/testing/R16-REFERENCE-COMMAND-GIT.json', 'scripts/build-electron.mjs', 'package-lock.json', sourcePath, ...fixtureHashes.map(([p])=>p), ...allFiles('studio'), ...allFiles('schemas'), ...allFiles('templates')];
const probe = join(out, 'probe.mjs'), files = [probe];
writeFileSync(probe, `import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import cp from 'node:child_process';import{syncBuiltinESMExports}from'node:module';import{AsyncLocalStorage}from'node:async_hooks';import{app,ipcMain}from'electron';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const queries=[],commands=[];let phase='startup';const original=cp.execFile;
const requestScope=new AsyncLocalStorage(),originalHandle=ipcMain.handle.bind(ipcMain);ipcMain.handle=(channel,listener)=>originalHandle(channel,(event,...args)=>requestScope.run({channel,command:args[0]},()=>listener(event,...args)));
cp.execFile=function(file,args,...rest){const git=String(file).toLowerCase().replaceAll('\\\\','/').split('/').at(-1);const row=(git==='git'||git==='git.exe')?{phase,request:requestScope.getStore(),file,args,startedAt:performance.now(),stack:new Error().stack}:null;if(row)queries.push(row);const child=Reflect.apply(original,cp,[file,args,...rest]);if(row){row.pid=child.pid;child.once('close',(exit,signal)=>Object.assign(row,{exit,signal,completedAt:performance.now()}));}return child;};syncBuiltinESMExports();
let win,started=false;
const js=code=>win.webContents.executeJavaScript(code);
async function probe(){if(started)return;started=true;let failure;try{
 for(let i=0;i<400;i++){if(await js("!!document.querySelector('.ide-shell-v2 .titlebar-run')"))break;if(i===399)throw Error('Workbench not ready');await new Promise(r=>setTimeout(r,25));}
 phase='initial-explicit';const initial=await js('aiGameStudio.workspace.snapshot()');assert(initial.ok);assert.equal(initial.value.root,root);
 for(const command of ['runtime.start','runtime.pause','runtime.step_tick','runtime.resume','runtime.stop']){
  phase=command;const before=queries.length;const result=await js('aiGameStudio.workspace.execute('+JSON.stringify(command)+',{})');assert(result.ok,JSON.stringify(result));assert.equal(result.value.command,command);assert.equal(result.value.refresh,'runtime');assert(!('snapshot' in result.value));assert.equal(result.value.changed,false);
  commands.push({command,runtime:result.value.runtime,allGitDuringCommand:queries.slice(before),git:queries.slice(before).filter(q=>q.request?.channel==='studio:workspace:execute'&&q.request.command===command)});
 }
 phase='explicit-snapshot';const beforeExplicit=queries.length;const explicit=await js('aiGameStudio.workspace.snapshot()');assert(explicit.ok);const explicitQueries=queries.slice(beforeExplicit);
 phase='authoring-command';const beforeAuthoring=queries.length;const edited=await js("aiGameStudio.workspace.execute('project.file.create',{path:'scripts/git-refresh-probe.txt',content:'owned neutral probe'})");assert(edited.ok,JSON.stringify(edited));assert(edited.value.snapshot.files.some(f=>f.path==='scripts/git-refresh-probe.txt'));assert.equal(edited.value.changed,true);const authoringQueries=queries.slice(beforeAuthoring);
 phase='reference-authoring';const text=JSON.stringify({id:'scene:reference-a',name:'neutral reference',objects:[]});const added=await js('aiGameStudio.workspace.execute("project.file.create",'+JSON.stringify({path:'scenes/reference-probe.json',content:text})+')');assert(added.ok,JSON.stringify(added));
 const referenceQueries=[];const referenceResults=[];
 for(const id of ['scene:reference-a','scene:reference-b']){if(id.endsWith('-b')){const next=text.replace('reference-a','reference-b');assert.equal(next.length,text.length);writeFileSync(root+'/scenes/reference-probe.json',next);}
  phase='reference-query';const before=queries.length;const refs=await js('aiGameStudio.workspace.execute("project.references",{})');assert(refs.ok,JSON.stringify(refs));assert(refs.value.data.symbols.some(s=>s.id===id));if(id.endsWith('-b'))assert(!refs.value.data.symbols.some(s=>s.id==='scene:reference-a'));referenceQueries.push(...queries.slice(before).filter(q=>q.request?.channel==='studio:workspace:execute'&&q.request.command==='project.references'));referenceResults.push({id,symbols:refs.value.data.symbols.filter(s=>s.id.startsWith('scene:reference-'))});}
 writeFileSync(out+'/observations.json',JSON.stringify({commands,explicitQueries,authoringQueries,referenceQueries,referenceResults,queries,versions:process.versions},null,2));
 }catch(e){failure=String(e.stack??e);}finally{phase='cleanup';await js("aiGameStudio.workspace.execute('runtime.stop',{})").catch(()=>{});writeFileSync(out+'/result.json',JSON.stringify({status:failure?'FAIL':'PASS',failure,queries,commands,versions:process.versions},null,2));win?.destroy();app.exit(failure?1:0);}}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>void probe());});await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`);
async function run(executable: string, args: string[], env: NodeJS.ProcessEnv, name: string, timeout: number) {
  const child=spawn(executable,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const timer=setTimeout(()=>child.kill(),timeout);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
  const log=join(out,name+'.json');writeFileSync(log,JSON.stringify({executable,args,exit,stdout,stderr},null,2));files.push(log);return{exit,stdout,stderr};
}
const electron=createRequire(import.meta.url)('electron') as string;inputs.push(electron);
let observations: {commands:Array<{command:string;runtime:{status:string};git:unknown[]}>;explicitQueries:unknown[];authoringQueries:unknown[];referenceQueries:unknown[];referenceResults:unknown[]};
await runEngineGate('R16','r16-game-ui-audio/1','runtime-command-git',baseline?'BASELINE':'ACTUAL_WORKBENCH_COMMAND_GIT_CALLS_NOT_RSS_QUALIFICATION',[
 {id:'ordinary-runtime-command-results-and-zero-authoring-Git-refresh',async run(){
  const built=await run(process.execPath,['scripts/build-electron.mjs'],{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(appRoot,'dist/electron')},'build',60000);assert.equal(built.exit,0,built.stderr);files.push(...allFiles(join(appRoot,'dist/electron')));
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const result=await run(electron,[probe],env,'process',60000);const receipt=join(out,'result.json');files.push(receipt);const actual=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(result.exit,0,JSON.stringify(actual));assert.equal(actual.status,'PASS');
  const observed=join(out,'observations.json');files.push(observed);observations=JSON.parse(readFileSync(observed,'utf8'));assert.equal(observations.commands.length,5);
  assert.deepEqual(observations.commands.map(c=>c.runtime.status),['running','paused','paused','running','stopped']);
  assert(observations.commands.every(c=>c.git.length===0),'Runtime controls redundantly refresh Git');return{receipt,commands:observations.commands};
 }},
 {id:'explicit-snapshot-still-refreshes-Git',run(){assert(observations.explicitQueries.length>0);return{queries:observations.explicitQueries};}},
 {id:'authoring-command-still-refreshes-Git-and-returns-created-file',run(){assert(observations.authoringQueries.length>0);return{queries:observations.authoringQueries};}},
 {id:'fresh-reference-index-sees-equal-size-edits-without-Git-refresh',run(){assert.equal(observations.referenceResults.length,2);assert.equal(observations.referenceQueries.length,0);return{results:observations.referenceResults};}}
],inputs,()=>files);
