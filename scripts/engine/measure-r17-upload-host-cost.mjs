import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {appendFileSync,cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {referenceMachine} from './reference-machine.ts';
const contractPath=resolve('docs/testing/R17-UPLOAD-HOST-COST-v1.json'),contract=readJson(contractPath);
const base=resolve('artifacts/engine-functional/r17-upload-host-cost');mkdirSync(base,{recursive:true});
const write=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n');
const delay=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
const stats=values=>{const v=values.toSorted((a,b)=>a-b);return{n:v.length,p50:v[Math.ceil(v.length*.5)-1],p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)};};
const formats=['native-player-sprite-upload-events/1','native-player-static-upload-events/1','native-player-mesh-upload-events/1','native-player-controller-upload-events/2','native-player-frame-upload-events/2'];
function ownedProcesses(){
 const code=`$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $all=@(Get-CimInstance Win32_Process); $ids=[System.Collections.Generic.HashSet[int]]::new(); [void]$ids.Add(${process.pid}); do {$changed=$false; foreach($p in $all){if($ids.Contains([int]$p.ParentProcessId)-and !$ids.Contains([int]$p.ProcessId)){[void]$ids.Add([int]$p.ProcessId);$changed=$true}}}while($changed); @($all | Where-Object {$ids.Contains([int]$_.ProcessId)} | ForEach-Object {[ordered]@{pid=[int]$_.ProcessId;parentPid=[int]$_.ParentProcessId;name=$_.Name;executable=$_.ExecutablePath;commandLine=$_.CommandLine;cimBirthFileTime100ns=$_.CreationDate.ToUniversalTime().ToFileTimeUtc().ToString()}})|ConvertTo-Json -Depth 4 -Compress`;
 const result=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,encoding:'utf8',timeout:15000}).replace(/^\uFEFF/u,'').trim());
 return Array.isArray(result)?result:[result];
}
function cpuObserver(python,log){
 const child=spawn(python,[resolve('scripts/engine/r17-host-cpu-observer.py')],{windowsHide:true,stdio:['pipe','pipe','pipe']});let next=0,pending,stderr='';
 const closed=new Promise(r=>child.once('close',code=>r(code)));child.stderr.on('data',b=>{stderr+=b;});
 const lines=createInterface({input:child.stdout});lines.on('line',line=>{appendFileSync(log,line+'\n');const v=JSON.parse(line);if(pending&&v.id===pending.id){const p=pending;pending=null;clearTimeout(p.timer);if(v.status==='PASS')p.resolve(v);else p.reject(Error(JSON.stringify(v)));}});
 return{call(op,args={}){assert(!pending);const id=++next;return new Promise((resolve,reject)=>{pending={id,resolve,reject,timer:setTimeout(()=>{pending=null;reject(Error('CPU observer timeout'));},10000)};child.stdin.write(JSON.stringify({id,op,...args})+'\n');});},async close(){try{await this.call('close');child.stdin.end();assert.equal(await closed,0,stderr);}finally{lines.close();if(child.exitCode===null)child.kill();}}};
}
function expectedResources(profile,fixture){
 return fixture.expectedResources??Object.entries(profile.readiness.models).map(([path,payloadBytes])=>({path,payloadBytes,kind:'mesh-static-payload',sha256:hashFile(join(fixture.root,path))}));
}
function ready(data,expected,groups){
 assert.equal(data.format,'native-player-renderer-resources/3');
 return data.complete&&data.droppedRecords===0&&!data.sourceAliasesTruncated&&data.drawItemsTruncated===0&&data.sourceTick>0&&data.sourceSession&&data.sourceGeneration>0&&groups.every(k=>data.dynamicPayloadBytes[k]>0)&&expected.every(e=>data.records.some(r=>r.kind===e.kind&&r.payloadBytes===e.payloadBytes&&r.sources.some(s=>s.path===e.path&&s.sha256===e.sha256)));
}
async function cell(jobPath){
 const job=readJson(jobPath),folder=job.folder,profile=readJson(job.profile),fixture=readJson(profile.fixture),prepared=readJson(contract.prepared);
 for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const client=registry?null:measurementClient(job.root,join(folder,'mcp-wire.jsonl'),job.entry,prepared,contract.limits,join(folder,'compute'));
 const row={identity:contract.identity,preset:job.preset,entry:job.entry,repetition:job.repetition,actorPid:process.pid,status:'FAIL',calls:[],slots:[],forcedCleanup:false};let session,observer;
 const began=performance.now(),journal=join(folder,'journal.jsonl');
 async function call(operation,args={}){
  const command='player.diagnostics.'+operation,start=performance.now();let value,transport;
  if(registry)value=(await registry.executeAsync(command,args)).data;
  else{transport=await client.call(command,args);assert(!transport.reply.result.isError,JSON.stringify(transport.reply.result));value=transport.reply.result.structuredContent;}
  const end=performance.now(),item={sequence:row.calls.length,operation,args,startMs:start,endMs:end,latencyMs:end-start,returnBytes:Buffer.byteLength(JSON.stringify(value)),value,...(transport?{transport:{bytes:transport.bytes,ms:transport.ms,startedAt:transport.startedAt,receivedAt:transport.receivedAt,replyId:transport.reply.id}}:{})};
  row.calls.push(item);appendFileSync(journal,JSON.stringify(item)+'\n');return item;
 }
 try{
  row.start=await call('start',{version:'native-player-diagnostic-session/15'});const status=row.start.value;session=status.sessionId;assert.equal(status.state,'RUNNING');assert.equal(status.version,'native-player-diagnostic-session/15');
  const expected=expectedResources(profile,fixture),groups=profile.readiness.dynamicPayloads??[profile.readiness.dynamicPayload??'selectedAnimationOutputs'];row.expectedResources=expected;row.dynamicGroups=groups;row.readiness=[];
  let previous=null,established=false;const readyStart=performance.now();
  for(let i=0;i<100;i++){
   assert(performance.now()-readyStart<30000);const r=await call('renderer',{sessionId:session});row.readiness.push(r.sequence);const d=r.value.sample.data;
   assert.equal(r.value.sample.owner,status.playerOwner);assert.equal(r.value.projectRevision,status.projectRevision);
   const valid=ready(d,expected,groups);
   if(valid&&previous&&d.sourceTick>previous.sourceTick&&d.frame>previous.frame&&['sourceSession','sourceGeneration','deviceGeneration'].every(k=>d[k]===previous[k])){established=true;break;}
   previous=valid?d:null;await delay(100);
  }
  assert(established,'Missing semantic readiness');
  if(fixture.expectedController){row.controllerReady=await call('controller-gpu',{sessionId:session});assert.deepEqual(row.controllerReady.value.sample.data.resources,fixture.expectedController.resources);assert.equal(row.controllerReady.value.sample.status,'CONTROLLER_GPU_OBSERVED');}
  row.readinessMs=performance.now()-readyStart;
  const processes=ownedProcesses();row.ownedProcessInventory=processes;const players=processes.filter(p=>p.name.toLowerCase()==='ai-game-player.exe');assert.equal(players.length,1);
  const player=players[0],match=/--package\s+(?:"([^"]+)"|(\S+))/u.exec(player.commandLine);assert(match);const packagePath=match[1]??match[2];row.nativePackage={path:packagePath,sha256:hashFile(packagePath),project:readJson(packagePath).project};
  const bound=processes.filter(p=>p.pid===process.pid||['ai-game-player.exe','node.exe','electron.exe','aigame-mcp.exe'].includes(p.name.toLowerCase())).map(p=>({...p,role:p.pid===process.pid?(registry?'actor-and-human-service':'measurement-actor'):p.pid===player.pid?'player':p.name.toLowerCase()==='aigame-mcp.exe'?'mcp-launcher':'mcp-server'}));
  for(const p of bound){assert(p.executable);p.executableSha256=hashFile(p.executable);}
  observer=cpuObserver(job.python.executable,join(folder,'cpu-observer.jsonl'));row.cpuBinding=await observer.call('bind',{processes:bound,player:{pid:player.pid,title:row.nativePackage.project.name}});
  async function phase(name,count){
   const origin=performance.now();
   for(let i=0;i<count;i++){
    const due=origin+i*100;await delay(due-performance.now());const started=performance.now(),op=contract.operations[i%5],r=await call(op,{sessionId:session}),v=r.value,d=v.sample.data;
    assert.equal(v.version,'native-player-diagnostic-session/15');assert.equal(v.sessionId,session);assert.equal(v.projectRevision,status.projectRevision);assert.equal(v.sample.owner,status.playerOwner);assert.equal(d.format,formats[i%5]);assert.equal(d.complete,d.droppedEvents===0);
    assert(d.events.length<=256&&Buffer.byteLength(JSON.stringify(d))<=524288&&r.returnBytes<=1048576);
    row.slots.push({phase:name,index:i,operation:op,dueMs:due,startedMs:started,latenessMs:Math.max(0,started-due),callSequence:r.sequence});
    assert(performance.now()-began<180000,'Cell deadline exceeded');
   }
  }
  await phase('warm',40);row.measureStartResource=await call('renderer',{sessionId:session});row.cpuBefore=await observer.call('snapshot');
  await phase('measured',500);row.cpuAfter=await observer.call('snapshot');row.measureEndResource=await call('renderer',{sessionId:session});
  row.stop=await call('stop',{sessionId:session});assert(row.stop.value.graceful&&!row.stop.value.forced&&!row.stop.value.disposalFallback&&row.stop.value.exitCode===0&&row.stop.value.closeWitness.teardownComplete);
  const before=row.cpuBefore.data.processes,after=row.cpuAfter.data.processes;row.cpuDeltas=before.map(b=>{const a=after.find(a=>a.pid===b.pid);assert(a&&a.creationFileTime100ns===b.creationFileTime100ns);return{pid:b.pid,role:b.role,creationFileTime100ns:b.creationFileTime100ns,cpuMs:(a.cpu100ns-b.cpu100ns)/10000,elapsedMs:(a.queryEndedNs-b.queryEndedNs)/1e6};});
  row.summary=Object.fromEntries(contract.operations.map(op=>{const slots=row.slots.filter(s=>s.phase==='measured'&&s.operation===op),calls=slots.map(s=>row.calls[s.callSequence]);assert.equal(calls.length,100);return[op,{latencyMs:stats(calls.map(c=>c.latencyMs)),latenessMs:stats(slots.map(s=>s.latenessMs)),returnedBytes:stats(calls.map(c=>c.returnBytes)),events:calls.reduce((n,c)=>n+c.value.sample.data.events.length,0),droppedEvents:calls.reduce((n,c)=>n+c.value.sample.data.droppedEvents,0)}];}));
  row.observedSourceTickRange=[row.measureStartResource.value.sample.data.sourceTick,row.measureEndResource.value.sample.data.sourceTick];
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';
 }catch(error){row.error=String(error.stack??error);}
 finally{
  if(session&&row.stop?.value?.state!=='CLOSED'){try{row.cleanup=await call('stop',{sessionId:session,mode:'force'});row.forcedCleanup=true;}catch(error){row.cleanupError=String(error);}}
  try{if(observer)await observer.close();if(registry)registry.dispose();if(client)await client.close();}catch(error){row.status='FAIL';row.retirementError=String(error.stack??error);}
  row.elapsedMs=performance.now()-began;write(join(folder,'result.json'),row);
 }
 console.log(JSON.stringify({cell:job.id,status:row.status,elapsedMs:row.elapsedMs,summary:row.summary,cpuDeltas:row.cpuDeltas,error:row.error,retirementError:row.retirementError}));process.exitCode=row.status==='PASS'?0:1;
}
async function matrix(){
 const out=mkdtempSync(join(base,'matrix-')),prepared=readJson(contract.prepared);
 for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
 const python=JSON.parse(execFileSync('python',['-c','import sys,json;print(json.dumps({"executable":sys.executable,"version":sys.version}))'],{encoding:'utf8',windowsHide:true}));python.sha256=hashFile(python.executable);
 const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
 const inputs=[contractPath,process.argv[1],process.execPath,python.executable,'scripts/engine/r17-host-cpu-observer.py',contract.prepared,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe',...contract.profiles,...Object.keys(deps.metafile.inputs)];
 const hashes=Object.fromEntries([...new Set(inputs)].map(p=>[resolve(p),hashFile(p)]));
 write(join(out,'preactor.json'),{actorsStarted:0,contract,hashes,prepared:{path:resolve(contract.prepared),sha256:hashFile(contract.prepared)},python,node:{executable:process.execPath,versions:process.versions,sha256:hashFile(process.execPath)},hardware:referenceMachine(),totalCells:45,qualification:'NOT_RUN'});
 const result={identity:contract.identity,status:'RUNNING',hashes,cells:[],qualification:'NOT_RUN',formalAdmission:false};write(join(out,'result.json'),result);console.log(JSON.stringify({started:out,totalCells:45}));
 outer:for(const[rep,entries]of contract.entryOrders.entries())for(const entry of entries)for(const[fi,profilePath]of contract.profiles.entries()){
  const profile=readJson(profilePath),fixture=readJson(profile.fixture),id=`${rep+1}-${entry}-${fi}`,folder=join(out,id),root=join(folder,'project');mkdirSync(folder,{recursive:true});
  const known=new Map(Object.entries(fixture.hashes).map(([p,h])=>[resolve(p),h]));for(const p of walk(fixture.root).filter(p=>!p.split(/[\\/]/u).includes('.aigame')))assert.equal(hashFile(p),known.get(resolve(p)),p);
  cpSync(fixture.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
  const sourceHashes=Object.fromEntries(walk(root).map(p=>[resolve(p),hashFile(p)]));
  const job={id,folder,root,profile:resolve(profilePath),preset:typeof profile.preset==='string'?'animation':profile.preset.id,entry,repetition:rep+1,python,hashes:{...hashes,...sourceHashes}};const jobPath=join(folder,'job.json');write(jobPath,job);
  const child=spawn(process.execPath,[resolve(process.argv[1]),'--cell',jobPath],{windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>{stderr+=b;});
  const exitCode=await new Promise(r=>child.once('close',r));writeFileSync(join(folder,'actor.stdout.txt'),stdout);writeFileSync(join(folder,'actor.stderr.txt'),stderr);
  const row=readJson(join(folder,'result.json'));result.cells.push({id,preset:job.preset,entry,repetition:rep+1,exitCode,status:row.status,result:join(folder,'result.json'),sha256:hashFile(join(folder,'result.json'))});write(join(out,'result.json'),result);
  if(exitCode!==0||row.status!=='PASS'){result.status='FAIL';break outer;}
 }
 if(result.status==='RUNNING')result.status='PASS';result.changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);if(result.changedInputs.length)result.status='FAIL';
 result.artifacts=Object.fromEntries(walk(out).filter(p=>p!==join(out,'result.json')).map(p=>[p,hashFile(p)]));write(join(out,'result.json'),result);console.log(JSON.stringify({matrix:join(out,'result.json'),status:result.status,cells:result.cells.length}));process.exitCode=result.status==='PASS'?0:1;
}
if(process.argv[2]==='--cell')await cell(process.argv[3]);else await matrix();
