import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-MCP-TRANSCRIPT-COST-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture),prepared=readJson(profile.preparedDelivery);
const digest=value=>createHash('sha256').update(value).digest('hex');
const stats=values=>{const s=values.toSorted((a,b)=>a-b);return{n:s.length,p50:s[Math.ceil(s.length*.5)-1],p95:s[Math.ceil(s.length*.95)-1],max:s.at(-1)};};
if(process.argv[2]==='--child'){
  const job=readJson(process.argv[3]),seed=fixture.presets.find(s=>s.preset===job.preset),clientPath=resolve(profile.originalClient);
  const original=readFileSync(clientPath,'utf8');let source=original,hooks;
  if(job.capture==='deferred'){
    const replacements=[
      ["  let next = 0, pending, stderr = '', totalBytes = 0, forced = false;","  const recording = [];\n  let next = 0, pending, stderr = '', totalBytes = 0, forced = false;"],
      ["      appendFileSync(transcript, line + '\\n');","      recording.push(line + '\\n');"],
      ['      finally { clearTimeout(timer); lines.close(); }',"      finally { clearTimeout(timer); lines.close(); writeFileSync(transcript, recording.join('')); recording.length = 0; }"],
    ];
    for(const [before,after] of replacements){assert.equal(source.split(before).length,2);source=source.replace(before,after);}
    hooks=registerHooks({load(url,context,nextLoad){const loaded=nextLoad(url,context);return url.startsWith('file:')&&fileURLToPath(url)===clientPath?{...loaded,source}:loaded;}});
  }
  const {measurementClient}=await import('./r17-measurement-mcp-client.mjs');
  const row={...job,observerPid:process.pid,originalObserverSha256:digest(original),loadedObserverSha256:digest(source),samples:[]};
  const transcript=join(job.root,'wire.jsonl'),client=measurementClient(job.root,transcript,job.entry,prepared,profile,join(job.root,'compute'));
  const expected={},selectedTypes=[...new Set(readJson(join(job.root,'scenes/main.game.json')).objects.flatMap(o=>o.components.map(c=>c.type)))];
  async function call(phase,category,index){
    const outerStart=performance.now(),wire=await client.call(category,{}),returnedAt=performance.now();
    const value=wire.reply.result.structuredContent;
    row.samples.push({phase,category,index,requestId:wire.reply.id,outerStart,startedAt:wire.startedAt,receivedAt:wire.receivedAt,returnedAt,parseMs:wire.ms,returnMs:returnedAt-outerStart,postParseMs:returnedAt-wire.receivedAt,bytes:wire.bytes,valueSha256:digest(JSON.stringify(value))});
    assert(!wire.reply.result.isError,JSON.stringify(value));
    if(category==='runtime.sdk.describe'){assert.equal(value.state,'selection-checked');assert.equal(value.implementation,'partial');assert.equal(value.qualification,'NOT_EVALUATED');assert.equal(value.evidence.status,'NOT_BOUND');}
    else{assert(Array.isArray(value));for(const type of selectedTypes)assert(value.some(c=>c.type===type));}
    expected[category]??=value;assert.deepEqual(value,expected[category]);
  }
  try{
    await call('cold','runtime.sdk.describe',0);
    for(const [phase,count] of [['warm',profile.warmCycles],['measured',profile.measuredCycles]])for(let i=0;i<count;i++)for(const category of profile.categories)await call(phase,category,i);
    row.beforeCloseTranscriptBytes=statSync(transcript).size;
    assert.equal(row.beforeCloseTranscriptBytes===0,job.capture==='deferred');
    for(const [p,h] of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(job.root,p)),h);
    row.selectedTypes=selectedTypes;row.status='PASS';
  }catch(error){row.status='FAIL';row.error=String(error.stack??error);process.exitCode=1;}
  finally{
    await client.close();hooks?.deregister();row.transcript=transcript;row.transcriptBytes=statSync(transcript).size;row.transcriptSha256=hashFile(transcript);
    assert.equal(row.transcriptBytes,row.samples.reduce((sum,s)=>sum+s.bytes,0));
    row.groups=['warm','measured'].flatMap(phase=>profile.categories.map(category=>{const samples=row.samples.filter(s=>s.phase===phase&&s.category===category);return{phase,category,parse:stats(samples.map(s=>s.parseMs)),completeReturn:stats(samples.map(s=>s.returnMs)),postParse:stats(samples.map(s=>s.postParseMs))};}));
    writeFileSync(job.observation,JSON.stringify(row,null,2)+'\n');
  }
}else{
  const delivery={...prepared.sources,...prepared.copied,...prepared.hashes};for(const [p,h] of Object.entries(delivery))assert.equal(hashFile(p),h,p);
  const base=resolve('artifacts/engine-functional/r17-mcp-transcript-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),artifacts=[],refs=new Map();
  const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
  const files=new Set([process.argv[1],profilePath,profile.originalClient,profile.fixture,profile.preparedDelivery,process.execPath,...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
  const jobs=profile.repetitions.flatMap(rep=>profile.entries.flatMap((entry,ei)=>profile.presets.flatMap((preset,pi)=>{
    const order=(rep+ei+pi)%2===0?profile.captureModes:[...profile.captureModes].reverse();
    return order.map(capture=>{
      const seed=fixture.presets.find(s=>s.preset===preset),label=`${rep}-${entry}-${preset}-${capture}`,root=join(out,label);mkdirSync(root);
      for(const [p,h] of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);files.add(from);const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);files.add(target);}
      const job={label,repetition:rep,entry,preset,capture,root,observation:join(out,label+'.json')},path=join(out,label+'-job.json');writeFileSync(path,JSON.stringify(job,null,2)+'\n');files.add(path);return{job,path};
    });
  })));
  const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,hardware:referenceMachine(),versions:process.versions,preparedVersions:prepared.runtimeVersions,profile:profilePath,qualification:'NOT_RUN'},null,2)+'\n');files.add(preactor);
  const result=await runEngineGate('R17','r17-studio-ai-delivery/1','mcp-transcript-cost','BASELINE',jobs.map(({job,path})=>({id:job.label,async run(){
    const args=[process.argv[1],'--child',path],child=spawn(process.execPath,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
    let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
    const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done);});
    const processPath=join(out,job.label+'-process.json');writeFileSync(processPath,JSON.stringify({command:process.execPath,args,pid:child.pid,exitCode:code,stdout,stderr},null,2)+'\n');artifacts.push(processPath,job.observation);
    assert.equal(code,0,stderr);const row=readJson(job.observation);assert.equal(row.status,'PASS',row.error);artifacts.push(row.transcript,row.transcript+'-launch.json');
    assert.equal(row.samples.length,217);if(!refs.has(job.preset))refs.set(job.preset,row.transcriptSha256);else assert.equal(row.transcriptSha256,refs.get(job.preset));
    console.log(JSON.stringify({completed:job.label,status:row.status}));
    return{entry:job.entry,preset:job.preset,capture:job.capture,repetition:job.repetition,replies:217,groups:row.groups,qualification:'NOT_RUN'};
  }})),[...files],()=>artifacts);
  console.log(JSON.stringify({gate:join(result.output,'result.json'),raw:out,status:result.report.status}));
}
