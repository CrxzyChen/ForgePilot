import assert from 'node:assert/strict';
import { spawn,spawnSync } from 'node:child_process';
import { cpSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join,resolve } from 'node:path';
import { hashFile,readJson,runEngineGate } from './evidence.ts';
const receipt=process.argv[2];assert(receipt,'Provide current verified resource UI build');
const source=readJson(receipt);assert.equal(source.status,'PASS');
for(const [p,h] of Object.entries({...source.hashes,...source.artifactHashes}))assert.equal(hashFile(p),h,p);
const fixture=readJson(Object.keys(source.artifactHashes).find(p=>p.endsWith('config.json')));
const parent=resolve('artifacts/engine-functional/r17-async-git-ui');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),root=join(out,'project');
cpSync(fixture.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.git')});
const git=args=>{const r=spawnSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout;};
git(['init','-q','-b','main']);git(['config','core.autocrlf','false']);writeFileSync(join(root,'git-read.txt'),'before\n');git(['add','git-read.txt']);git(['-c','user.name=Neutral fixture','-c','user.email=fixture@localhost','commit','-qm','Neutral Git baseline']);git(['branch','fixture-branch']);git(['remote','add','origin','https://example.invalid/fixture.git']);
writeFileSync(join(root,'git-read.txt'),'staged\n');git(['add','git-read.txt']);writeFileSync(join(root,'git-read.txt'),'working\n');
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({...fixture,out,root},null,2));
const probe=resolve('scripts/engine/r17-async-git-ui-probe.mjs'),electron=createRequire(import.meta.url)('electron'),artifacts=[config];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-async-git-ui','ACTUAL_DESKTOP_ASYNC_GIT_READ',[
 {id:'actual-source-control-refresh-and-diff',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
  const child=spawn(electron,[probe,config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',expired=false;
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const timer=setTimeout(()=>{expired=true;child.kill();},180000);
  const exit=await new Promise((r,j)=>{child.once('close',r);child.once('error',j);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,expired,stdout,stderr},null,2));
  artifacts.push(...readdirSync(out).filter(p=>/\.(json|png|txt)$/u.test(p)&&p!=='config.json').map(p=>join(out,p)));
  const ui=readJson(join(out,'ui-result.json'));assert.equal(expired,false);assert.deepEqual(ui.errors,[]);assert.equal(ui.cases.length,2);assert(ui.cases.every(c=>c.status==='PASS'),JSON.stringify(ui.cases));assert.equal(exit,0);return ui;
 }},
],[process.argv[1],probe,'docs/design/R17-ASYNC-GIT-READ-CONTRACT-v1.json',receipt,config,electron,process.execPath,...Object.keys(source.hashes),...Object.keys(source.artifactHashes).filter(p=>p.startsWith(fixture.appRoot))],()=>artifacts);
