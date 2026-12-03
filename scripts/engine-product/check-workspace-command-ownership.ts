import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { WorkspaceJsonDiagnostics } from '../../studio/workspace/workspace-json-diagnostics.ts';
import { WorkspaceGitStatus } from '../../studio/workspace/workspace-git-status.ts';
import { executeWorkspaceCommand } from '../../studio/electron/workspace-command-bridge.ts';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';

const base = resolve('artifacts/session-command-refactor-20261107');
const label = process.argv[2];
assert(label && /^[a-z0-9-]+$/u.test(label));
const output = join(base,label);
assert(!existsSync(output));
mkdirSync(output);
const manager = new ProjectManager({ templateRoot:resolve('templates'), storageDirectory:join(output,'settings'),engineVersion:'0.4.0-preview.1'});
const project = manager.createProject({parentDirectory:output,directoryName:'project',name:'AR05 command work',preset:'empty-3d',initializeGit:true});
mkdirSync(join(project.root,'notes'));
for(let i=0;i<128;i++)writeFileSync(join(project.root,'notes',`neutral-${i}.json`),JSON.stringify({index:i,value:'a'.repeat(512)}));
const owner = new StudioCommandRegistry({projectRoot:project.root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
const oldSnapshot=owner.snapshot,oldRead=WorkspaceJsonDiagnostics.prototype.read,oldGit=WorkspaceGitStatus.prototype.refresh;
let snapshots=0,diagnosticReads=0,diagnosticBytes=0,gitRefreshes=0;
owner.snapshot=function(){snapshots++;return Reflect.apply(oldSnapshot,this,[])};
WorkspaceJsonDiagnostics.prototype.read=function(path){diagnosticReads++;diagnosticBytes+=statSync(path).size;return Reflect.apply(oldRead,this,[path])};
WorkspaceGitStatus.prototype.refresh=function(){gitRefreshes++;return Reflect.apply(oldGit,this,[])};
const rows: unknown[]=[];
const authoring = (r: Awaited<ReturnType<StudioCommandRegistry['executeAsync']>>) => { assert.equal(r.refresh, 'authoring'); assert(r.snapshot); return r.snapshot; };
const cases: Array<{id:string,status:string,details?:unknown,error?:string}>=[];
const counts=()=>({snapshots,diagnosticReads,diagnosticBytes,gitRefreshes});
async function operation(command:string,args:Record<string,unknown>={},repeat=1){
 const before=counts(),start=performance.now();let result!: Awaited<ReturnType<StudioCommandRegistry['executeAsync']>>;
 for(let i=0;i<repeat;i++)result=await executeWorkspaceCommand(owner,command,args,()=>true);
 const wallMs=performance.now()-start,after=counts();
 const row={command,repeat,wallMs,work:Object.fromEntries(Object.keys(before).map(key=>[key,after[key as keyof typeof after]-before[key as keyof typeof before]])),hasSnapshot:!!result.snapshot,hasRuntime:!!result.runtime,refresh:result.refresh??null};rows.push(row);
 if(result.refresh==='authoring')assert.deepEqual(row.work,{snapshots:1,diagnosticReads:row.work.diagnosticReads,diagnosticBytes:row.work.diagnosticBytes,gitRefreshes:1});
 else if(result.refresh==='files')assert.deepEqual(row.work,{snapshots:0,diagnosticReads:row.work.diagnosticReads,diagnosticBytes:row.work.diagnosticBytes,gitRefreshes:0});
 else assert.deepEqual(row.work,{snapshots:0,diagnosticReads:0,diagnosticBytes:0,gitRefreshes:0});
 return {result,row};
}
async function check(id:string,run:()=>unknown|Promise<unknown>){if(process.argv[3]&&!process.argv[3].split(',').includes(id))return;try{const details=await run();cases.push({id,status:'PASS',details})}catch(e){cases.push({id,status:'FAIL',error:String(e)});throw e}}
let failure:unknown;
try{
 await check('ordinary-preview-status-30',async()=>{const {result,row}=await operation('player.preview.status',{},30);assert.equal((result.data as {status:string}).status,'idle');return row});
 await check('ordinary-diagnostic-status',async()=>{const {result,row}=await operation('player.diagnostics.status');assert.equal(result.changed,false);return row});
 await check('sdk-description-and-default-scene-query',async()=>{const a=await operation('runtime.sdk.describe'),b=await operation('scene.inspect');assert.equal(a.result.changed,false);assert.equal(b.result.changed,false);return [a.row,b.row]});
 await check('references-data-fresh-with-external-edit',async()=>{const a=await operation('project.references');const file=join(project.root,'scenes','reference-neutral.json');writeFileSync(file,JSON.stringify({id:'scene:reference-neutral',name:'Reference A',objects:[]}));const b=await operation('project.references');assert.notDeepEqual(a.result.data,b.result.data);return [a.row,b.row]});
 await check('write-undo-redo-one-delivery',async()=>{const path='notes/owned.txt';const a=await operation('project.file.create',{path,content:'value A'});assert.equal(a.result.changed,true);assert(authoring(a.result).files.some((x:any)=>x.path===path));const b=await operation('history.undo');assert(!existsSync(join(project.root,path)));assert(!authoring(b.result).files.some((x:any)=>x.path===path));const c=await operation('history.redo');assert.equal(readFileSync(join(project.root,path),'utf8'),'value A');assert(authoring(c.result).files.some((x:any)=>x.path===path));return [a.row,b.row,c.row]});
 await check('source-control-status-owned-files',async()=>{const {result,row}=await operation('source-control.status');assert.equal(result.refresh,'files');assert(result.files);assert.equal(result.files,(result.data as {files:unknown}).files);assert(result.files.some(x=>x.path==='notes/owned.txt'&&x.gitStatus==='untracked'));assert(result.files.length>128);return row});
 await check('same-size-mtime-external-write-conflict',async()=>{const path='notes/owned.txt',file=join(project.root,path),source=owner.readText(path),before=statSync(file);writeFileSync(file,'value B');utimesSync(file,before.atime,before.mtime);assert.equal(statSync(file).size,before.size);await assert.rejects(executeWorkspaceCommand(owner,'project.file.write',{path,content:'value C',baseHash:source.hash},()=>true),{code:'WORKSPACE_BASE_CHANGED'});assert.equal(readFileSync(file,'utf8'),'value B');return {sameSize:true,mtimeRestored:true}});
 await check('unknown-command-and-history-input-errors',async()=>{await assert.rejects(executeWorkspaceCommand(owner,'runtime.future',{},()=>true),{code:'NATIVE_STUDIO_COMMAND_UNSUPPORTED'});await assert.rejects(executeWorkspaceCommand(owner,'history.undo',{unexpected:true},()=>true),{code:'WORKSPACE_HISTORY_ARGUMENT'});return {rejected:2}});
 await check('write-refresh-failure-rejects-without-pretending-rollback',async()=>{
   const query=owner.querySnapshot;
   owner.querySnapshot=async()=>{throw Error('owned refresh failed')};
   try{await assert.rejects(executeWorkspaceCommand(owner,'project.file.create',{path:'notes/refresh-failure.txt',content:'committed'},()=>true),/owned refresh failed/);assert.equal(readFileSync(join(project.root,'notes/refresh-failure.txt'),'utf8'),'committed');}
   finally{owner.querySnapshot=query;}
   const snapshot=await owner.querySnapshot();assert(snapshot.files.some(file=>file.path==='notes/refresh-failure.txt'&&file.gitStatus==='untracked'));
   return {commandRejected:true,committedWritePreserved:true,freshRecovery:true};
 });
 await check('cancel-before-command-and-during-authoring-delivery',async()=>{
   const cancelled=new AbortController();cancelled.abort(Error('request cancelled'));
   await assert.rejects(owner.executeAsync('project.file.create',{path:'notes/cancel-before.txt',content:'denied'},{signal:cancelled.signal}),/request cancelled/);assert(!existsSync(join(project.root,'notes/cancel-before.txt')));
   const query=owner.querySnapshot,signal=new AbortController();
   owner.querySnapshot=async()=>{const snapshot=await query.call(owner);signal.abort(Error('delivery cancelled'));return snapshot;};
   try{await assert.rejects(owner.executeAsync('project.file.create',{path:'notes/cancel-delivery.txt',content:'committed'},{signal:signal.signal}),/delivery cancelled/);assert.equal(readFileSync(join(project.root,'notes/cancel-delivery.txt'),'utf8'),'committed');}
   finally{owner.querySnapshot=query;}
   return {beforeMutationRejected:true,deliveryCancelled:true,noRollbackClaim:true};
 });
 await check('runtime-state-detached-and-command-session-races',()=>{
   const initial={...owner.runtimeSnapshot(),sessionId:'session:old' as const,generation:4,sequence:10,status:'running' as const};
   const detached=owner.runtimeSnapshot();detached.tick=1000;assert.notEqual(owner.runtimeSnapshot().tick,1000);
   const store=createWorkbenchRuntimeStore(initial);const requested=store.getSnapshot();
   const replacement={...initial,sessionId:'session:new' as const,generation:1,sequence:0};assert(store.publish(replacement));
   assert.equal(store.publish({...initial,sequence:11,status:'paused'},requested),false);assert.equal(store.getSnapshot(),replacement);
   assert.equal(store.publish({...initial,sessionId:'session:third',generation:5,sequence:0},requested),false);
   assert(store.publish({...replacement,sequence:2},requested));
   assert.equal(store.publish({...replacement,sequence:1},requested),false);
   const current=store.getSnapshot();assert(store.publish({...current,sequence:3,status:'paused'},current));
   assert.equal(store.getLifecycle().status,'paused');
   assert(store.publish({...current,generation:2,sequence:0,status:'stopped'},current));
   assert.equal(store.getLifecycle().status,'stopped');
   return {oldIdentityRejected:true,publicationIdentityAccepted:true,oldSequenceRejected:true,pauseStopDelivered:true,detached:true};
 });
 await check('workspace-replacement-rejects-read-results',async()=>{await assert.rejects(executeWorkspaceCommand(owner,'player.preview.status',{},()=>false),/项目已切换/u);return {rejected:true}});
 await check('source-control-project-prefix-and-quoted-paths',async()=>{
   const repository=join(output,'outer-repository');mkdirSync(repository);
   assert.equal(spawnSync('git',['init'],{cwd:repository,windowsHide:true}).status,0);
   writeFileSync(join(repository,'outside.txt'),'not a project file');
   const fixtureManager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'nested-settings'),engineVersion:'0.4.0-preview.1'});
   const fixture=fixtureManager.createProject({parentDirectory:repository,directoryName:'project-with-spaces',name:'Nested status',preset:'empty-3d',initializeGit:false});
   const child=new StudioCommandRegistry({projectRoot:fixture.root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
   mkdirSync(join(fixture.root,'notes'));const path='notes/space 中文.txt';writeFileSync(join(fixture.root,path),'status');
   try{
     for(const nested of [false,true]){
       if(nested)assert.equal(spawnSync('git',['init'],{cwd:fixture.root,windowsHide:true}).status,0);
       const result=await child.executeAsync('source-control.status');assert.equal(result.refresh,'files');assert(result.files);
       assert.equal(result.files.find(file=>file.path===path)?.gitStatus,'untracked');assert(!result.files.some(file=>file.path==='outside.txt'));
       const explicit=await child.querySnapshot();assert.equal(explicit.files.find(file=>file.path===path)?.gitStatus,'untracked');
       const sync=child.execute('source-control.status');assert.equal(sync.refresh,'files');assert.equal(sync.files?.find(file=>file.path===path)?.gitStatus,'untracked');
     }
   }finally{child.dispose();fixtureManager.closeProject();}
   return {repositorySubdirectory:true,unicodeAndSpaces:true,newNestedRepositoryDetected:true,explicitAndSyncParity:true};
 });
 await check('authoring-metadata-cannot-republish-runtime',()=>{
   const source=readFileSync('studio/electron/renderer/Workbench.tsx','utf8');
   assert(!source.includes('runtimeStore.publish(workspace.runtime)'));
   assert(source.includes('runtimeStore.publish(result.runtime, requestedRuntime)'));
   assert(source.includes('subscribeWorkbenchRuntimePort(initialWorkspace.root, runtimeStore.publish, onError)'));
   return {removedMetadataPublication:true,commandIdentityBound:true,independentPublicationRetained:true,scope:'architectural source boundary; actual Electron interaction separate'};
 });
 await check('closed-owner-rejects-read-write-and-explicit-query',async()=>{
   await owner.dispose();
   for(const command of ['player.preview.status','scene.inspect','project.file.create'])
     await assert.rejects(owner.executeAsync(command,{path:'notes/after-close.txt',content:'denied'}),{code:'WORKSPACE_CLOSED'});
   await assert.rejects(owner.querySnapshot(),{code:'WORKSPACE_CLOSED'});assert(!existsSync(join(project.root,'notes/after-close.txt')));
   return {rejected:4};
 });
} catch(e){failure=e}finally{
 owner.dispose();owner.snapshot=oldSnapshot;WorkspaceJsonDiagnostics.prototype.read=oldRead;WorkspaceGitStatus.prototype.refresh=oldGit;
 manager.closeProject();
 const result={version:'ar05-command-work/1',status:failure?'FAIL':'PASS',label,rows,cases,failures:cases.filter(c=>c.status==='FAIL').length,source:import.meta.filename,sourceSha256:createHash('sha256').update(readFileSync(import.meta.filename)).digest('hex'),limits:'inclusive wall; real registry/files/Git, instrumented counters; no runtime/GPU launch, no end-to-end input qualification'};
 writeFileSync(join(output,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({output,status:result.status,cases:cases.length,rows}));
}
if(failure)throw failure;
