import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync,mkdirSync,mkdtempSync,writeFileSync,existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join,resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { discoverTaskService } from '../../studio/tasks/index.ts';
import { serveComputeService } from '../../studio/workspace/compute-service.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile,readJson,runEngineGate } from './evidence.ts';
const receipt=process.argv[2];assert(receipt,'Pass the current verified resource UI build receipt');
const source=readJson(receipt);assert.equal(source.status,'PASS');
for(const [p,h]of Object.entries(source.hashes))assert.equal(hashFile(p),h,p);
for(const [p,h]of Object.entries(source.artifactHashes))assert.equal(hashFile(p),h,p);
const fixture=readJson(Object.keys(source.artifactHashes).find(p=>p.endsWith('config.json')));
const parent=resolve('artifacts/engine-functional/r17-workbench-admission-baseline');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true});
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'prepare-compute');
let compute;
const connection=await discoverTaskService({directory:join(out,'prepare-compute'),endpoint:id=>`\\\\.\\pipe\\forgepilot-tasks-${id}`,start:async config=>{compute=await serveComputeService(config,{worldRuntimePath:join(fixture.appRoot,'target/debug/game-runtime.exe')});}});
const kernelCliPath=join(fixture.appRoot,'target/debug/kernelctl.exe');
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath});
const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath,registry,defaultReviewProtocol:'changeset-review/2'});
let proposal;try{proposal=await changes.propose({summary:'Desktop unreviewed v2 admission baseline',operations:['proof-a.txt','proof-b.txt'].map(path=>({command:'project.file.create',input:{path,content:'y'.repeat(140000)}}))});}finally{registry.dispose();connection.close();await compute?.close();}
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({out,root,appRoot:fixture.appRoot,proposal:{id:proposal.id,proposalHash:proposal.proposalHash}},null,2));
const fingerprint=workspaceFingerprint(root),probe=resolve('scripts/engine/r17-workbench-admission-probe.mjs'),electron=createRequire(import.meta.url)('electron');
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const artifacts=[config];let ui;
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-workbench-complete-review','BASELINE',[
  {id:'real-electron-ordinary-v2-admission',async run(){
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_')&&key.includes('GATE'))delete env[key];
    const child=spawn(electron,[probe,config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
    child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
    const timer=setTimeout(()=>child.kill(),90000);
    const exitCode=await new Promise((r,j)=>{child.once('close',r);child.once('error',j);}).finally(()=>clearTimeout(timer));
    writeFileSync(join(out,'process.json'),JSON.stringify({exitCode,stdout,stderr},null,2));
    for(const name of ['process.json','ui-result.json','ordinary-propose.json','unreviewed-approve.json'])if(existsSync(join(out,name)))artifacts.push(join(out,name));
    ui=readJson(join(out,'ui-result.json'));assert.deepEqual(ui.errors,[]);assert.equal(ui.cases.length,2);
    assert.equal(ui.cases[0].status,'PASS',JSON.stringify(ui.cases[0]));return ui.cases[0];
  }},
  {id:'real-electron-unreviewed-approval-rejected',run(){assert(ui);assert.equal(ui.cases[1].status,'PASS',JSON.stringify(ui.cases[1]));return ui.cases[1];}},
  {id:'baseline-does-not-apply-source',run(){assert.equal(workspaceFingerprint(root),fingerprint);return {sourceUnchanged:true};}},
],[...Object.keys(deps.metafile.inputs),probe,receipt,config,electron,process.execPath,'package-lock.json','docs/design/R17-WORKBENCH-COMPLETE-REVIEW-CONTRACT-v2.json',...Object.keys(source.hashes),...Object.keys(source.artifactHashes).filter(p=>p.startsWith(fixture.appRoot))],()=>artifacts);
