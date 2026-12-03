import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';

const profilePath='docs/testing/R17-SAMPLE-PERSISTENCE-COST-v1.json', profile=readJson(profilePath);
const fixture=readJson(profile.fixture), prepared=readJson(profile.preparedDelivery), originalProfile=readJson(profile.originalProfile);
const digest=value=>createHash('sha256').update(value).digest('hex');
const stats=values=>{const s=values.toSorted((a,b)=>a-b);return {n:s.length,p50:s[Math.ceil(s.length*.5)-1],p95:s[Math.ceil(s.length*.95)-1],max:s.at(-1)};};
const original=readFileSync(profile.originalActor,'utf8');
const slice=(start,end)=>{assert.equal(original.split(start).length,2);assert.equal(original.split(end).length,2);return original.slice(original.indexOf(start),original.indexOf(end));};
const putSource=slice('const put = (name, value)', 'const preactor = put(');
const groupSource=slice('function groups() {', 'const transcript = join(out,');
assert(groupSource.includes("const flush = () => put('samples.json'"));
const oracleGate=readJson(profile.oracle), oraclePath=Object.keys(oracleGate.artifactHashes).find(p=>p.endsWith('observations.json'));
assert.equal(hashFile(oraclePath),oracleGate.artifactHashes[oraclePath]);
const oracle=readJson(oraclePath);
if(process.argv[2]==='--child'){
  const job=readJson(process.argv[3]), seed=fixture.presets.find(s=>s.preset===job.preset), expected=oracle.find(r=>r.preset===job.preset&&r.first).first.hashes.map(h=>h.sha256);
  const row={...job,observerPid:process.pid,originalClientSha256:hashFile(profile.originalClient),originalActorSha256:hashFile(profile.originalActor),putSourceSha256:digest(putSource),groupSourceSha256:digest(groupSource),trace:[],finalFlush:null};
  const samples=[], sessions=new Set(), artifacts=[];
  // Execute the original persistence/statistics bodies verbatim, with their original closure inputs.
  const boundSource=`export function bind(out,join,writeFileSync,artifacts,samples,sessions,profile,mode,preset,repetition){\n${putSource}\n${groupSource}\nreturn {flush,groups};\n}`;
  const {bind}=await import('data:text/javascript;base64,'+Buffer.from(boundSource).toString('base64'));
  const {flush,groups}=bind(job.directory,join,writeFileSync,artifacts,samples,sessions,originalProfile,job.entry,job.preset,job.repetition);
  const transcript=join(job.directory,'wire.jsonl'), client=measurementClient(job.root,transcript,job.entry,prepared,profile,join(job.directory,'compute'));
  const sourceFiles=[...Object.keys(seed.sourceHashes),'replays/smoke.input.json'];
  const sourceHashes=()=>Object.fromEntries(sourceFiles.map(p=>[p,hashFile(join(job.root,p))]));
  const before=sourceHashes(), selectedTypes=[...new Set(readJson(join(job.root,'scenes/main.game.json')).objects.flatMap(o=>o.components.map(c=>c.type)))];
  let descriptor, components;
  async function call(phase,category,index){
    const outerStart=performance.now(), wire=await client.call(category,category==='replay.run'?{replay:'replays/smoke.input.json'}:{}),returnedAt=performance.now();
    const value=wire.reply.result.structuredContent;
    samples.push({phase,category,index,requestId:wire.reply.id,startedAt:wire.startedAt,receivedAt:wire.receivedAt,ms:wire.ms,launchMs:wire.launchMs,bytes:wire.bytes,wireStatus:wire.reply.result.isError?'FAIL':'PASS',valueSha256:digest(JSON.stringify(value))});
    const flushStart=performance.now(); if(job.capture==='sync')flush(); const flushEnd=performance.now();
    row.trace.push({phase,category,index,requestId:wire.reply.id,outerStart,returnedAt,flushStart,flushEnd,sampleCount:samples.length,sessionCount:sessions.size,flushed:job.capture==='sync'});
    assert.equal(Boolean(wire.reply.result.isError),false,JSON.stringify(value));
    if(category==='runtime.sdk.describe'){
      assert.equal(value.sdkVersion,'game-sdk/2');assert.equal(value.state,'selection-checked');assert.equal(value.implementation,'partial');assert.equal(value.qualification,'NOT_EVALUATED');assert.equal(value.evidence.status,'NOT_BOUND');
      descriptor??=value;assert.deepEqual(value,descriptor);
    }else if(category==='component.types'){
      assert(Array.isArray(value));for(const type of selectedTypes)assert(value.some(t=>t.type===type));components??=value;assert.deepEqual(value,components);
    }else{
      assert.equal(value.status,'completed');assert.equal(value.passed,true);assert.equal(value.comparison,'CHECKED');assert.equal(value.tick,24);assert.equal(value.fullHistoryRetained,0);
      assert.deepEqual(value.hashes.map(h=>h.sha256),expected);assert(value.hashes.every(h=>h.matched===true));assert(!sessions.has(value.sessionId));sessions.add(value.sessionId);assert.deepEqual(sourceHashes(),before);
    }
  }
  try{
    await call('cold','runtime.sdk.describe',0);
    for(const [phase,count] of [['warm',profile.warmCycles],['measured',profile.measuredCycles]])for(let i=0;i<count;i++)for(const category of profile.categories)await call(phase,category,i);
    assert.equal(samples.length,325);assert.equal(sessions.size,108);assert.equal(existsSync(join(job.directory,'samples.json')),job.capture==='sync');
    row.selectedTypes=selectedTypes;row.expected=expected;row.sourceHashes=before;row.status='PASS';
  }catch(error){row.status='FAIL';row.error=String(error.stack??error);process.exitCode=1;}
  finally{
    try{await client.close();}catch(error){row.status='FAIL';row.closeError=String(error.stack??error);process.exitCode=1;}
    const start=performance.now();flush();row.finalFlush={start,end:performance.now(),sampleCount:samples.length,sessionCount:sessions.size};
    row.transcript=transcript;row.transcriptSha256=hashFile(transcript);row.samplePath=join(job.directory,'samples.json');row.sampleSha256=hashFile(row.samplePath);
    assert.equal(readFileSync(row.samplePath,'utf8'),JSON.stringify({samples,groups:groups(),distinctReplaySessions:[...sessions],qualification:'NOT_RUN'},null,2)+'\n');
    row.groups=['warm','measured'].flatMap(phase=>profile.categories.map(category=>{
      const selected=row.trace.filter(s=>s.phase===phase&&s.category===category);
      return {phase,category,parse:stats(samples.filter(s=>s.phase===phase&&s.category===category).map(s=>s.ms)),completeReturn:stats(selected.map(s=>s.returnedAt-s.outerStart)),flush:stats(selected.map(s=>s.flushEnd-s.flushStart)),throughFlush:stats(selected.map(s=>s.flushEnd-s.outerStart))};
    }));
    writeFileSync(job.observation,JSON.stringify(row,null,2)+'\n');
  }
}else{
  const delivery={...prepared.sources,...prepared.copied,...prepared.hashes};for(const [p,h] of Object.entries(delivery))assert.equal(hashFile(p),h,p);
  const base=resolve('artifacts/engine-functional/r17-sample-persistence-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),artifacts=[];
  const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
  const files=new Set([process.argv[1],profilePath,profile.policy,profile.originalClient,profile.originalActor,profile.originalProfile,profile.fixture,profile.preparedDelivery,profile.oracle,oraclePath,process.execPath,...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
  const jobs=profile.repetitions.flatMap(rep=>profile.entries.flatMap((entry,ei)=>profile.presets.flatMap((preset,pi)=>{
    const order=(rep+ei+pi)%2===0?profile.captureModes:[...profile.captureModes].reverse();
    return order.map(capture=>{
      const seed=fixture.presets.find(s=>s.preset===preset),label=`${rep}-${entry}-${preset}-${capture}`,directory=join(out,label),root=join(directory,'project');mkdirSync(root,{recursive:true});
      for(const [p,h] of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);files.add(from);const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);files.add(target);}
      const expected=oracle.find(r=>r.preset===preset&&r.first).first.hashes.map(h=>h.sha256);assert.equal(expected.length,24);
      const recipe=join(root,'replays/smoke.input.json');mkdirSync(dirname(recipe),{recursive:true});writeFileSync(recipe,JSON.stringify({version:'native-project-replay/1',seed:1701,ticks:24,inputs:Array.from({length:24},(_,tick)=>({tick,action:'input:neutral',phase:'value',value:tick%5})),expectedHashes:expected},null,2)+'\n');files.add(recipe);
      const job={label,repetition:rep,entry,preset,capture,directory,root,observation:join(out,label+'.json')},path=join(out,label+'-job.json');writeFileSync(path,JSON.stringify(job,null,2)+'\n');files.add(path);return{job,path};
    });
  })));
  const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,hardware:referenceMachine(),versions:process.versions,preparedVersions:prepared.runtimeVersions,profile:profilePath,putSourceSha256:digest(putSource),groupSourceSha256:digest(groupSource),dimensions:profile.dimensions,qualification:'NOT_RUN'},null,2)+'\n');files.add(preactor);
  const result=await runEngineGate('R17','r17-studio-ai-delivery/1','sample-persistence-cost','BASELINE',jobs.map(({job,path})=>({id:job.label,async run(){
    const args=[process.argv[1],'--child',path],child=spawn(process.execPath,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
    let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
    const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done);});
    const processPath=join(out,job.label+'-process.json');writeFileSync(processPath,JSON.stringify({command:process.execPath,args,pid:child.pid,exitCode:code,stdout,stderr},null,2)+'\n');artifacts.push(processPath,job.observation);
    assert.equal(code,0,stderr);const row=readJson(job.observation);artifacts.push(row.transcript,row.transcript+'-launch.json',row.samplePath);assert.equal(row.status,'PASS',row.error);assert.equal(row.trace.length,325);
    console.log(JSON.stringify({completed:job.label,status:row.status}));return{entry:job.entry,preset:job.preset,capture:job.capture,repetition:job.repetition,replies:325,replays:108,groups:row.groups,qualification:'NOT_RUN'};
  }})),[...files],()=>artifacts);
  console.log(JSON.stringify({gate:join(result.output,'result.json'),raw:out,status:result.report.status}));
}
