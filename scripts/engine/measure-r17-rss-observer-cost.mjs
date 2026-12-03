import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { build } from 'esbuild';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-RSS-OBSERVER-COST-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture),prepared=readJson(profile.preparedDelivery);
const actorProfile=readJson(profile.actorProfile),python=execFileSync('python',['-c','import sys; print(sys.executable)'],{encoding:'utf8',windowsHide:true}).trim();
const oracleGate=readJson(profile.oracle),oraclePath=Object.keys(oracleGate.artifactHashes).find(p=>p.endsWith('observations.json'));
assert.equal(hashFile(oraclePath),oracleGate.artifactHashes[oraclePath]);const oracle=readJson(oraclePath);
const delivery={...prepared.sources,...prepared.copied,...prepared.hashes};for(const [p,h] of Object.entries(delivery))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-rss-observer-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),artifacts=[];
const deps=await build({entryPoints:[process.argv[1],profile.actor,profile.wrapper,'studio/server/engine-mcp-server.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const files=new Set([process.argv[1],profilePath,profile.policy,profile.actorProfile,actorProfile.originalActor,actorProfile.originalClient,actorProfile.originalProfile,profile.actor,profile.wrapper,profile.driver,profile.reader,'scripts/engine/owned-process-native-snapshot.py',profile.fixture,profile.preparedDelivery,profile.oracle,oraclePath,process.execPath,python,'package-lock.json',...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
const jobs=profile.repetitions.flatMap(rep=>profile.entries.flatMap((entry,ei)=>profile.presets.flatMap((preset,pi)=>{
  const order=(rep+ei+pi)%2===0?profile.rssModes:[...profile.rssModes].reverse();
  return order.map(rssMode=>{
    const seed=fixture.presets.find(s=>s.preset===preset),label=`${rep}-${entry}-${preset}-${rssMode}`,directory=join(out,label),root=join(directory,'project');mkdirSync(root,{recursive:true});
    for(const [p,h] of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);files.add(from);const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);files.add(target);}
    const expected=oracle.find(r=>r.preset===preset&&r.first).first.hashes.map(h=>h.sha256);assert.equal(expected.length,24);
    const recipe=join(root,'replays/smoke.input.json');mkdirSync(dirname(recipe),{recursive:true});writeFileSync(recipe,JSON.stringify({version:'native-project-replay/1',seed:1701,ticks:24,inputs:Array.from({length:24},(_,tick)=>({tick,action:'input:neutral',phase:'value',value:tick%5})),expectedHashes:expected},null,2)+'\n');files.add(recipe);
    const job={label,repetition:rep,entry,preset,capture:'sync',rssMode,directory,root,observation:join(out,label+'.json')},path=join(out,label+'-job.json');writeFileSync(path,JSON.stringify(job,null,2)+'\n');files.add(path);return{job,path};
  });
})));
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,hardware:referenceMachine(),versions:process.versions,pythonVersion:execFileSync(python,['--version'],{encoding:'utf8',windowsHide:true}).trim(),preparedVersions:prepared.runtimeVersions,profile:profilePath,qualification:'NOT_RUN'},null,2)+'\n');files.add(preactor);
const result=await runEngineGate('R17','r17-studio-ai-delivery/1','rss-observer-cost','BASELINE',jobs.map(({job,path})=>({id:job.label,async run(){
  const args=['-X','utf8',resolve(profile.driver),path],child=spawn(python,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
  let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
  const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done);});
  const processPath=join(out,job.label+'-process.json');writeFileSync(processPath,JSON.stringify({command:python,args,pid:child.pid,exitCode:code,stdout,stderr},null,2)+'\n');artifacts.push(processPath,job.observation);
  const memoryPath=join(job.directory,'memory-result.json'),memory=readJson(memoryPath);artifacts.push(memoryPath,...Object.keys(memory.artifacts));
  assert.equal(code,0,memory.error??stderr);assert.equal(memory.status,'RECORDED',memory.error);const row=readJson(job.observation);assert.equal(row.status,'PASS',row.error);assert.equal(row.trace.length,325);
  console.log(JSON.stringify({completed:job.label,status:row.status,samples:memory.coverage.workloadSamples,controls:Object.values(memory.controls).map(c=>({name:c.name,rssPeak:c.rssPeak}))}));
  return{entry:job.entry,preset:job.preset,rssMode:job.rssMode,repetition:job.repetition,replies:325,replays:108,groups:row.groups,coverage:memory.coverage,controlPeakScope:memory.controlPeakScope,retirement:memory.retirement,qualification:'NOT_RUN'};
}})),[...files],()=>[...new Set(artifacts)]);
console.log(JSON.stringify({gate:join(result.output,'result.json'),raw:out,status:result.report.status}));
