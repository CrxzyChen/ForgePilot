import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { cpSync,mkdirSync,mkdtempSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { executeWorkspaceCommand } from '../../studio/electron/workspace-command-bridge.ts';
import { hashFile,readJson,runEngineGate } from './evidence.ts';
const profilePath='docs/design/R17-ASYNC-GIT-READ-CONTRACT-v1.json',profile=readJson(profilePath);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',seed=readJson(fixturePath).presets.find(p=>p.preset==='2d');
for(const [p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h,p);
const parent=resolve('artifacts/engine-functional/r17-async-git-read');mkdirSync(parent,{recursive:true});const out=mkdtempSync(join(parent,'run-')),root=join(out,'project');
cpSync(seed.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.git')});
const git=args=>{const r=childProcess.spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout;};
git(['init','-q','-b','main']);git(['config','core.autocrlf','false']);writeFileSync(join(root,'git-read.txt'),'before\n');git(['add','git-read.txt']);git(['-c','user.name=Neutral fixture','-c','user.email=fixture@localhost','commit','-qm','Neutral Git baseline']);git(['branch','fixture-branch']);git(['remote','add','origin','https://example.invalid/fixture.git']);
writeFileSync(join(root,'git-read.txt'),'staged\n');git(['add','git-read.txt']);writeFileSync(join(root,'git-read.txt'),'working\n');
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
const originals=Object.fromEntries(['spawnSync','execSync','execFileSync','spawn','execFile'].map(k=>[k,childProcess[k]])),observed=[];
for(const key of Object.keys(originals))childProcess[key]=function(...args){if(/(?:^|[/\\])git(?:\.exe)?$/iu.test(String(args[0])))observed.push({method:key,args:args[1]});return originals[key].apply(this,args);};
syncBuiltinESMExports();
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const measurements=[];
try{await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-async-git-read',process.argv.includes('--baseline')?'BASELINE':'SCOPED_ASYNC_GIT_READ',[
 ...profile.commands.map(command=>({id:command+'-ordinary-async-parity-without-sync-git',async run(){
  const input=command.endsWith('.diff')?{path:'git-read.txt'}:{};const expected=registry.execute(command,input);observed.length=0;
  const started=performance.now(),actual=await executeWorkspaceCommand(registry,command,input,()=>true),durationMs=performance.now()-started;
  assert.deepEqual(actual.data,expected.data);assert.equal(actual.message,expected.message);assert.equal(actual.changed,false);
  const calls=structuredClone(observed),sync=calls.filter(c=>c.method.endsWith('Sync'));
  measurements.push({command,durationMs,calls});writeFileSync(join(out,'measurements.json'),JSON.stringify(measurements,null,2));
  assert.equal(sync.length,0,JSON.stringify(sync));return {command,durationMs,calls,exactOriginalData:true};
 }})),
 {id:'ordinary-five-read-refresh-fanout',async run(){observed.length=0;const commands=profile.commands.filter(c=>!c.endsWith('.diff'));
  const results=await Promise.all(commands.map(c=>executeWorkspaceCommand(registry,c,{},()=>true)));assert.equal(results.length,5);assert(results.every(r=>!r.changed));
  const calls=structuredClone(observed);measurements.push({fanout:true,calls});writeFileSync(join(out,'measurements.json'),JSON.stringify(measurements,null,2));assert.equal(calls.filter(c=>c.method.endsWith('Sync')).length,0);return {commands,calls};
 }},
],[process.argv[1],profilePath,fixturePath,process.execPath,'target/debug/kernelctl.exe','package-lock.json',...Object.keys(deps.metafile.inputs)],()=>[join(out,'measurements.json')]);}
finally{Object.assign(childProcess,originals);syncBuiltinESMExports();registry.dispose();}
