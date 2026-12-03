import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,statfsSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {coldBuildClient} from './r17-cold-build-client.mjs';
import {referenceMachine} from './reference-machine.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {createScratch,removeScratch} from '../../studio/workspace/workspace-storage.mjs';

const profilePath='docs/testing/R17-COLD-BUILD-TAIL-v1.json',profile=readJson(profilePath);
const[entry,preset,buildProfile,mode,repText]=process.argv.slice(2),repetition=Number(repText);
assert(profile.entries.includes(entry)&&profile.presets.includes(preset)&&profile.profiles.includes(buildProfile)&&profile.modes.includes(mode)&&profile.repetitions.includes(repetition));
assert.equal(profile.warmOperations,8);assert.equal(profile.measuredOperations,100);assert.equal(profile.coldBuildDeadlineMs,readJson(profile.contract).budget.coldProjectBuildDeadlineMs);
const prepared=readJson(profile.preparedDelivery),delivery={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const[p,h]of Object.entries(delivery))assert.equal(hashFile(p),h,p);
const fixture=readJson(profile.fixture),seed=fixture.presets.find(s=>s.preset===preset);
const base=resolve('artifacts/engine-functional/r17-cold-build-tail');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),sampleRoot=join(out,'samples'),cas=join(base,'cas');mkdirSync(sampleRoot);mkdirSync(cas,{recursive:true});
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],profilePath,profile.policy,profile.contract,profile.phaseContract,profile.fixture,profile.preparedDelivery,process.execPath,'package-lock.json',...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
for(const[p,h]of Object.entries(seed.sourceHashes)){const source=join(seed.root,p);assert.equal(hashFile(source),h);inputs.add(source);}
const samples=[],artifacts=new Set(),verifiedCas=new Set(),hardware=referenceMachine();
function put(path,value){writeFileSync(path,JSON.stringify(value,null,2)+'\n');artifacts.add(path);return path;}
const preactor=put(join(out,'preactor.json'),{identity:profile.identity,entry,preset,buildProfile,mode,repetition,actorPid:process.pid,hardware,versions:process.versions,packagedVersions:prepared.runtimeVersions,actorsStarted:0,hashes:Object.fromEntries([...inputs].map(p=>[p,hashFile(p)])),qualification:'NOT_RUN'});
function stats(rows,key){const v=rows.map(r=>r[key]).sort((a,b)=>a-b),n=v.length;return{n,p50:n?v[Math.ceil(n*.5)-1]:null,p95:n?v[Math.ceil(n*.95)-1]:null,max:n?v.at(-1):null,exceedances:v.filter(x=>x>60000).length};}
function groups(){return ['warm','measured'].flatMap(phase=>['launchMs','requestMs'].map(metric=>({phase,metric,...stats(samples.filter(s=>s.phase===phase&&s.status==='VERIFIED'),metric),targetMs:60000})));}
function flush(){put(join(out,'samples.json'),{entry,preset,buildProfile,mode,repetition,samples,groups:groups(),qualification:'NOT_RUN'});}
function sourceHashes(root){return Object.fromEntries(r17SourceFiles(root).filter(p=>!relative(root,p).replaceAll('\\','/').startsWith('out/')).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));}
function retain(path,expected=hashFile(path)){
 assert.equal(hashFile(path),expected,path);assert.match(expected,/^[a-f0-9]{64}$/u);const target=join(cas,expected);
 if(!existsSync(target))copyFileSync(path,target);
 if(!verifiedCas.has(target)){assert.equal(hashFile(target),expected);verifiedCas.add(target);}artifacts.add(target);return{sha256:expected,path:target};
}
function cleanup(root){
 assert(!readdirSync(root,{recursive:true,withFileTypes:true}).some(e=>e.isSymbolicLink()),'Owned clone has a link; retain it');
 removeScratch(root,'cold-build');assert.equal(existsSync(root),false);
}
function checkCost(result){
 if(mode==='off'){assert.equal(result._meta,undefined);return null;}
 const s=result._meta?.['ai-game/build-cost'];assert(s);assert.equal(s.format,'workspace-command-cost/2');assert.equal(s.command,'build.windows');assert.equal(s.state,'SUCCEEDED');assert.equal(s.complete,true);assert.equal(s.droppedRecords,0);assert(s.records.length<=128);assert(Buffer.byteLength(JSON.stringify(s))<=65536);
 for(const[i,r]of s.records.entries()){assert.equal(r.id,i);assert.equal(r.status,'SUCCEEDED');assert(Number.isFinite(r.startMs)&&Number.isFinite(r.endMs)&&r.endMs>=r.startMs);assert.equal(r.durationMs,r.endMs-r.startMs);if(i){assert(Number.isInteger(r.parentId)&&r.parentId>=0&&r.parentId<i);const p=s.records[r.parentId];assert(r.startMs>=p.startMs&&r.endMs<=p.endMs);}else{assert.equal(r.parentId,null);assert.equal(r.phase,'command');}}
 for(const p of ['build-native-prepare','build-archive','build-report-write'])assert(s.records.some(r=>r.phase===p));return s;
}
flush();
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','cold-build-tail','FRESH_PROCESS_COLD_MCP_CATEGORY_TIMING_OTHER_QUALIFICATION_PENDING',[{id:`${repetition}/${entry}/${preset}/${buildProfile}/${mode}`,async run(){
 for(const phase of ['warm','measured'])for(let index=0;index<(phase==='warm'?8:100);index++){
  const disk=statfsSync(base);assert(disk.bavail*disk.bsize>=profile.minimumFreeBytesBeforeLaunch,'Frozen free-space floor');
  const directory=mkdtempSync(join(sampleRoot,phase+'-'+String(index)+'-')),root=createScratch('cold-build');
  for(const p of Object.keys(seed.sourceHashes)){const dst=join(root,p);mkdirSync(dirname(dst),{recursive:true});copyFileSync(join(seed.root,p),dst);}
  const before=sourceHashes(root);assert.deepEqual(before,seed.sourceHashes);assert(!existsSync(join(root,'out'))&&!existsSync(join(root,'.aigame')));
  const args={profile:buildProfile,...(mode==='on'?{costObservation:'workspace-command-cost/2'}:{})},transcript=join(directory,'wire.jsonl');
  put(join(directory,'request.json'),{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'build.windows',arguments:args}});
  const row={phase,index,directory,root,scratchLayout:'workspace-disposable/1',status:'RUNNING',sourceBefore:before};samples.push(row);flush();
  const client=coldBuildClient(root,transcript,entry,prepared,profile,join(directory,'compute'));artifacts.add(transcript);artifacts.add(transcript+'-launch.json');
  let exitFailure;
  try{
   const wire=await client.call('build.windows',args);Object.assign(row,{status:'RECEIVED',startedAt:wire.startedAt,receivedAt:wire.receivedAt,requestMs:wire.ms,launchMs:wire.launchMs,preRequestMs:wire.launchMs-wire.ms,bytes:wire.bytes,wire:transcript,reply:wire.reply});flush();
   const result=wire.reply.result;assert.equal(result.isError,false,JSON.stringify(result.structuredContent));assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent);assert.equal(wire.reply.id,1);assert(wire.ms>=0&&wire.launchMs>=wire.ms);assert.equal(wire.ms,wire.receivedAt-wire.startedAt);
   const report=result.structuredContent;assert.equal(report.ok,true);assert.equal(report.profile,buildProfile);assert.equal(report.projectId,readJson(join(root,'project.aigame.json')).id);assert.deepEqual(readJson(join(root,'.aigame/local/builds',buildProfile+'.json')),report);
   const outputRelative=relative(resolve(root,'out'),resolve(report.outputDirectory)),zipRelative=relative(resolve(root,'out'),resolve(report.zipPath));assert(outputRelative&&!outputRelative.startsWith('..')&&!outputRelative.includes(':'));assert(zipRelative&&!zipRelative.startsWith('..')&&!zipRelative.includes(':'));
   const inventory=readdirSync(report.outputDirectory,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>relative(report.outputDirectory,join(e.parentPath,e.name)).replaceAll('\\','/')).sort();assert.deepEqual(inventory,[...Object.keys(report.files),'BUILD-MANIFEST.json'].sort());
   const cost=checkCost(result),retained={payload:{}};
   for(const[p,h]of Object.entries(report.files)){const target=resolve(report.outputDirectory,p);assert(!relative(resolve(report.outputDirectory),target).startsWith('..'));retained.payload[p]=retain(target,h);}
   retained.archive=retain(report.zipPath,report.zipSha256);retained.manifest=retain(join(report.outputDirectory,'BUILD-MANIFEST.json'));retained.report=retain(join(root,'.aigame/local/builds',buildProfile+'.json'));
   assert.equal(Object.keys(report.files).length+1,report.fileCount);const after=sourceHashes(root);assert.deepEqual(after,before);
   Object.assign(row,{retained,cost,sourceAfter:after,deadlineExceeded:wire.launchMs>60000||wire.ms>60000,status:'CONTENT_VERIFIED'});flush();
  }catch(error){row.status='FAILED';row.error=String(error.stack??error);flush();throw error;}
  finally{try{row.exit=await client.close();artifacts.add(transcript+'-exit.json');flush();}catch(error){row.status='FAILED_EXIT';row.exitError=String(error.stack??error);if(existsSync(transcript+'-exit.json'))artifacts.add(transcript+'-exit.json');flush();exitFailure=error;}}
  if(exitFailure)throw exitFailure;
  assert.equal(row.status,'CONTENT_VERIFIED');cleanup(root);Object.assign(row,{originalOutputPathsLive:false,ownedCloneRemoved:true,status:'VERIFIED'});flush();
  console.log(JSON.stringify({entry,preset,buildProfile,mode,repetition,phase,completed:index+1,launchMs:row.launchMs,requestMs:row.requestMs,deadlineExceeded:row.deadlineExceeded}));
 }
 assert.equal(samples.length,108);assert(samples.every(s=>s.status==='VERIFIED'));const after=referenceMachine();put(join(out,'hardware-after.json'),after);assert.equal(after.id,hardware.id);
 return{builds:108,normalExits:108,ownedClonesRemoved:108,groups:groups(),deadlineExceeded:samples.filter(s=>s.deadlineExceeded).length,qualification:'NOT_RUN'};
}}],[...inputs,preactor],()=>[...artifacts]);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,entry,preset,buildProfile,mode,repetition,groups:groups(),qualification:'NOT_RUN'}));
