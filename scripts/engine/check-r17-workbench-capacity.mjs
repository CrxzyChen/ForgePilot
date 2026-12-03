import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join,resolve } from 'node:path';
import { hashFile,readJson,runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
const receipt=process.argv[2];assert(receipt,'Provide current verified resource UI build');
const source=readJson(receipt);assert.equal(source.status,'PASS');
for(const [p,h] of Object.entries({...source.hashes,...source.artifactHashes}))assert.equal(hashFile(p),h,p);
const fixture=readJson(Object.keys(source.artifactHashes).find(p=>p.endsWith('config.json')));
const profilePath='docs/testing/R17-WORKBENCH-CAPACITY-PROFILE-v2.json',profile=readJson(profilePath);
const parent=resolve('artifacts/engine-functional/r17-workbench-capacity');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true});
const config=join(out,'config.json');writeFileSync(config,JSON.stringify({...fixture,out,root,profile},null,2));
const fingerprint=workspaceFingerprint(root),probe=resolve('scripts/engine/r17-workbench-capacity-probe.mjs'),electron=createRequire(import.meta.url)('electron'),artifacts=[config];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-workbench-capacity',process.argv.includes('--baseline')?'BASELINE':'SCOPED_DESKTOP_CAPACITY',[
 {id:'three-complete-desktop-capacity-profiles',async run(){
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
  const child=spawn(electron,[probe,config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',watchdogExpired=false;
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const timer=setTimeout(()=>{watchdogExpired=true;child.kill();},profile.limits.outerWatchdogMs);
  const exitCode=await new Promise((r,j)=>{child.once('close',r);child.once('error',j);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exitCode,watchdogExpired,stdout,stderr},null,2));
  artifacts.push(...readdirSync(out).filter(p=>/\.(json|png|txt)$/u.test(p)&&p!=='config.json').map(p=>join(out,p)));
  const ui=readJson(join(out,'ui-result.json'));assert.equal(watchdogExpired,false);assert.deepEqual(ui.errors,[]);assert.equal(ui.cases.length,3);assert(ui.cases.every(c=>c.status==='PASS'),JSON.stringify(ui.cases));assert.equal(exitCode,0);
  assert.equal(workspaceFingerprint(root),fingerprint);const observation=readJson(join(out,'samples.json'));assert(observation.samples.length>0);
  const sampledMainRssPeak=Math.max(...observation.samples.map(s=>s.memory.rss));assert(sampledMainRssPeak<=profile.limits.mainRssSafetyBytes,'Observed main RSS exceeded original safety limit');
  return {...ui,sourceRestored:true,sampledMainRssPeak,peakQualification:'NOT_RUN_SAMPLED_WORKING_SET_ONLY',observations:join(out,'samples.json')};
 }},
],[process.argv[1],probe,profilePath,receipt,config,electron,process.execPath,'node_modules/@types/node/process.d.ts','node_modules/electron/electron.d.ts',...Object.keys(source.hashes),...Object.keys(source.artifactHashes).filter(p=>p.startsWith(fixture.appRoot))],()=>artifacts);
