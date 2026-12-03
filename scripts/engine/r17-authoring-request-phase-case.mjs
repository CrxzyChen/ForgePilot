import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {WorkspaceCommandCostObserver as Phases} from '../../studio/workspace/workspace-command-cost.ts';
import {WorkspaceTaskCostObserver as Tasks} from '../../studio/workspace/workspace-task-cost.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson} from './evidence.ts';
const configPath=process.argv[2],config=readJson(configPath),out=dirname(configPath),root=join(out,'project'),serviceDir=join(out,'service');
assert(process.versions.electron);process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=serviceDir;
process.env.TEMP=process.env.TMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TEMP);
const walk=root=>readdirSync(root,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(join(root,d.name)):[join(root,d.name)]);
const inventory=root=>Object.fromEntries(walk(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
assert.deepEqual(inventory(config.sourceRoot),config.sourceInventory);cpSync(config.sourceRoot,root,{recursive:true});assert.deepEqual(inventory(root),config.sourceInventory);
const authored=()=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const initialSource=authored(),initial=inventory(root),auditPath=join(root,'.aigame/audit.jsonl'),initialAudit=existsSync(auditPath)?readFileSync(auditPath):Buffer.alloc(0);
const changesRoot=join(root,'.aigame/local/changes');const initialCount=existsSync(changesRoot)?readdirSync(changesRoot).filter(n=>n.endsWith('.json')).length:0;
const report={identity:'r17-authoring-request-phase-case/1',input:config.input,mode:config.mode,status:'RUNNING',versions:process.versions,root,initialCount,iterations:[],services:[],sourceUnchanged:false,priorDurableBytesPreserved:false,qualification:'NOT_RUN',formalAdmission:false};
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');save();
const serviceEntry=resolve('studio/workspace/compute-service-host.ts'),originalSpawn=childProcess.spawn,owned=[];
childProcess.spawn=function(command,args,options){const child=Reflect.apply(originalSpawn,childProcess,[command,args,options]);if(command===process.execPath&&args?.[0]===serviceEntry){const row={pid:child.pid,code:null,signal:null,closed:false,forced:false};report.services.push(row);let settle;const closed=new Promise(r=>{settle=r;});child.once('close',(code,signal)=>{row.code=code;row.signal=signal;row.closed=true;settle();});child.once('error',error=>{row.error=String(error);});owned.push({child,row,closed});}return child;};syncBuiltinESMExports();
let registry;
try{
 const options={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')};registry=new StudioCommandRegistry(options);const changes=new StudioChangeSetService({...options,registry});
 for(let iteration=0;iteration<2;iteration++){
  const phases=new Phases('workspace-command-cost/3'),tasks=new Tasks('workspace-task-cost/1');const row={iteration,status:'STARTED',input:config.proposal,servicesBefore:report.services.map(s=>s.pid)};report.iterations.push(row);save();
  try{
   const action=()=>changes.propose(config.proposal),start=performance.now();const proposal=config.mode==='observed'?await tasks.run('change.propose',()=>phases.run('change.propose',action)):await action();row.proposalWallMs=performance.now()-start;
   if(config.mode==='observed'){row.phases=phases.snapshot();row.tasks=tasks.snapshot();assert.equal(row.phases.complete,true);assert.equal(row.tasks.complete,true);assert.equal(row.tasks.records.length,1);const record=row.tasks.records[0];assert.equal(record.state,'AVAILABLE');assert.equal(record.snapshot.service.terminal,'RELEASED');assert.equal(record.snapshot.service.outcome,'SUCCEEDED');assert.equal(record.snapshot.worker.state,'AVAILABLE');assert.equal(record.snapshot.worker.snapshot.handlerStatus,'SUCCEEDED');}
   row.servicesAfter=report.services.map(s=>s.pid);assert.equal(report.services.length,1);assert(!report.services[0].closed);row.servicePid=report.services[0].pid;
   assert.equal(proposal.status,'awaitingApproval');assert.equal(proposal.approval,null);assert.equal(proposal.files.length,1);const f=proposal.files[0];assert.equal(f.beforeText,readFileSync(join(root,f.path),'utf8'));assert.equal(f.beforeHash,hashFile(join(root,f.path)));const expected=JSON.parse(f.beforeText);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=config.proposal.operations[0].input.data.volume;assert.deepEqual(JSON.parse(f.afterText),expected);assert.deepEqual(authored(),initialSource);
   const listStart=performance.now(),list=changes.list();row.listWallMs=performance.now()-listStart;assert.equal(list.length,initialCount+iteration+1);assert.deepEqual(list.find(p=>p.id===proposal.id),proposal);
   const expectedList=readdirSync(changesRoot).filter(n=>n.endsWith('.json')).map(n=>{const{approvedFiles:_a,originalFiles:_o,...visible}=readJson(join(changesRoot,n));return visible;}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));assert.deepEqual(list,expectedList);
   const artifact=join(out,`iteration-${iteration}.json.gz`);writeFileSync(artifact,gzipSync(JSON.stringify({proposal,list})));row.output={path:artifact,sha256:hashFile(artifact)};row.proposalId=proposal.id;row.listCount=list.length;row.status='PASS';save();
  }catch(e){if(config.mode==='observed'){row.phases=phases.snapshot();row.tasks=tasks.snapshot();}row.status='FAIL';row.error={code:e.code,message:e.message,details:e.details,stack:e.stack};throw e;}
 }
 assert.equal(report.iterations[0].servicePid,report.iterations[1].servicePid);report.secondIterationReusedService=true;
 registry.dispose();registry=undefined;const after=inventory(root),allowed=new Set(report.iterations.map(r=>'.aigame/local/changes/'+r.proposalId.replace(':','_')+'.json'));
 for(const[p,h]of Object.entries(initial))if(p!=='.aigame/audit.jsonl')assert.equal(after[p],h,p);
 for(const p of Object.keys(after))if(!Object.hasOwn(initial,p))assert(allowed.has(p)||p==='.aigame/audit.jsonl',p);
 const audit=readFileSync(auditPath);assert(audit.subarray(0,initialAudit.length).equals(initialAudit));const appended=audit.subarray(initialAudit.length).toString('utf8').trim().split('\n').map(JSON.parse);assert.equal(appended.length,2);for(let i=0;i<2;i++){assert.equal(appended[i].action,'changeset.propose');assert.equal(appended[i].changeId,report.iterations[i].proposalId);assert.equal(appended[i].approvalHash,null);assert.equal(appended[i].status,'ok');}
 assert.deepEqual(authored(),initialSource);assert.deepEqual(inventory(config.sourceRoot),config.sourceInventory);report.sourceUnchanged=true;report.priorDurableBytesPreserved=true;report.status='SCOPED_PHASES_COLLECTED';
}catch(e){report.status='FAIL';report.error={code:e.code,message:e.message,details:e.details,stack:e.stack};process.exitCode=1;}
finally{
 registry?.dispose();childProcess.spawn=originalSpawn;syncBuiltinESMExports();
 for(const entry of owned){if(!entry.row.closed){const ended=await Promise.race([entry.closed.then(()=>true),delay(15000).then(()=>false)]);if(!ended){entry.row.forced=true;entry.child.kill();await entry.closed;report.status='FAIL';report.closeFailure='Service did not naturally close within 15 seconds';process.exitCode=1;}}if(entry.row.code!==0||entry.row.forced){report.status='FAIL';process.exitCode=1;}}
 if(existsSync(serviceDir)){const scratch=readdirSync(serviceDir).filter(n=>n.startsWith('fp-compute-'));report.scratch=scratch.map(n=>({directory:n,entries:readdirSync(join(serviceDir,n))}));if(report.scratch.some(s=>s.entries.length!==1||s.entries[0]!=='.owner.json')){report.status='FAIL';report.scratchFailure=true;process.exitCode=1;}}
 save();
}
console.log(JSON.stringify({result:join(out,'result.json'),status:report.status,iterations:report.iterations.map(r=>({iteration:r.iteration,status:r.status,proposalWallMs:r.proposalWallMs,listWallMs:r.listWallMs})),services:report.services}));
