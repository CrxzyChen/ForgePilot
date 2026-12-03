// Private long-session adapter; ordinary business IPC and renderer receipts remain intact.
import assert from 'node:assert/strict';
import {appendFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {app,ipcMain} from 'electron';
import {AsyncLocalStorage} from 'node:async_hooks';
const ipcScope=new AsyncLocalStorage(),queryScope=new AsyncLocalStorage();

const job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const captureMode=job.captureMode;assert(['common','full'].includes(captureMode),'Explicit capture mode required');
const contract=JSON.parse(readFileSync(job.observerContract,'utf8'));
const folder=join(job.folder,'ipc-payloads');mkdirSync(folder,{recursive:true});
const sequence=0,persistedBytes=0;let failed=false;
const deliveryJournal=join(job.folder,'renderer-delivery.jsonl');
let deliveryBytes=0;
ipcMain.on('r17-authoring-observer:delivery',(event,record)=>{
 try{
  const line=JSON.stringify({senderId:event.sender.id,receivedInMainMs:performance.now(),...record})+'\n';
  deliveryBytes+=Buffer.byteLength(line);appendFileSync(deliveryJournal,line);
  assert(deliveryBytes<=contract.limits.metadataJournalBytes,'Renderer delivery journal capacity exceeded');
 }catch(error){failed=true;writeFileSync(join(job.folder,'observer-error.json'),JSON.stringify({error:String(error.stack??error),deliveryBytes}));}
});
app.on('session-created',session=>{
 const id=session.registerPreloadScript({type:'frame',filePath:resolve('scripts/engine/r17-authoring-delivery-preload.cjs')});
 appendFileSync(join(job.folder,'preload-registrations.jsonl'),JSON.stringify({id,preloads:session.getPreloadScripts()})+'\n');
});
const rawHandle=ipcMain.handle.bind(ipcMain);let channelSequence=0,channelBytes=0;
const channelWrite=row=>{const line=JSON.stringify(row)+'\n';channelBytes+=Buffer.byteLength(line);assert(channelBytes<=contract.limits.phaseJournalBytes);appendFileSync(join(job.folder,'channels.jsonl'),line);};
ipcMain.handle=(channel,handler)=>rawHandle(channel,async function(event,...args){
 const id=channelSequence++,startedMs=performance.now(),action=channel==='studio:changeset:review-action'?args[0]:null;
 channelWrite({kind:'start',id,channel,action,startedMs,selection:channel==='studio:changeset:read-selected'?args[0]:null,command:channel==='studio:workspace:execute'?args[0]:null});let value,error;
 try{value=await ipcScope.run({ipcId:id,channel,command:channel==='studio:workspace:execute'?args[0]:null},()=>Reflect.apply(handler,this,[event,...args]));return value;}catch(e){error=e;throw e;}
 finally{channelWrite({kind:'end',id,channel,action,startedMs,endedMs:performance.now(),threw:!!error,ok:value?.ok??null});}
});
app.on('will-quit',()=>writeFileSync(join(job.folder,'channels-close.json'),JSON.stringify({calls:channelSequence,bytes:channelBytes})));
const ordinary=ipcMain.handle.bind(ipcMain);
let phaseSequence=0,phaseBytes=0;
const phaseJournal=join(job.folder,'phases.jsonl');
const phaseAppend=row=>{const line=JSON.stringify(row)+'\n';phaseBytes+=Buffer.byteLength(line);assert(phaseBytes<=contract.limits.phaseJournalBytes,'Phase journal capacity exceeded');appendFileSync(phaseJournal,line);};
ipcMain.handle=(channel,handler)=>ordinary(channel,!['studio:changeset:propose','studio:changeset:list','studio:workspace:execute'].includes(channel)?handler:async function(event,...args){
 const command=channel==='studio:changeset:propose'?'change.propose':channel==='studio:workspace:execute'&&args[0]==='history.undo'?'history.undo':null;
 if(channel==='studio:workspace:execute'&&!command)return Reflect.apply(handler,this,[event,...args]);
 const id=phaseSequence++,startedMs=performance.now(),phases=command?new PhaseObserver('workspace-command-cost/3'):null,tasks=command==='change.propose'?new TaskObserver('workspace-task-cost/1'):null;
 phaseAppend({kind:'start',id,channel,command,startedMs,timeOrigin:performance.timeOrigin});let value,error;
 try{const action=()=>Reflect.apply(handler,this,[event,...args]);value=tasks?await tasks.run(command,()=>phases.run(command,action)):phases?await phases.run(command,action):await action();}catch(e){error=e;}
 try{phaseAppend({kind:'end',id,channel,command,startedMs,endedMs:performance.now(),ok:value?.ok??false,threw:!!error,error:error?{code:error.code,message:String(error.message).slice(0,512)}:value?.ok===false?{code:value.error?.code,message:String(value.error?.message).slice(0,512),details:value.error?.details}:null,proposalId:command==='change.propose'?value?.value?.id:null,phases:phases?.snapshot()??null,tasks:tasks?.snapshot()??null});}catch(e){failed=true;writeFileSync(join(job.folder,'observer-error.json'),JSON.stringify({error:String(e.stack??e),phaseBytes}));}
 if(error)throw error;return value;
});
app.on('will-quit',()=>writeFileSync(join(job.folder,'phase-close.json'),JSON.stringify({status:failed?'FAIL':'CLOSED',calls:phaseSequence,phaseBytes})));
process.env.AIGAME_STUDIO_ROOT=job.appRoot;
process.env.AIGAME_STUDIO_USER_DATA=join(job.folder,'user-data');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=job.root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(job.folder,'compute');
app.on('browser-window-created',(_event,window)=>{
 window.setContentSize(...contract.contentSize);window.webContents.setZoomFactor(1);
 window.once('ready-to-show',()=>window.showInactive());
});
app.on('will-quit',()=>writeFileSync(join(job.folder,'observer-close.json'),JSON.stringify({status:failed?'FAIL':'CLOSED',captureMode,calls:sequence,persistedBytes,deliveryBytes})));
const {WorkspaceCommandCostObserver:PhaseObserver,WorkspaceTaskCostObserver:TaskObserver,StudioCommandRegistry:Registry}=await import(pathToFileURL(job.mainEntry).href);

let workBytes=0,ownerSequence=0,workSequence=0;const owners=new WeakMap();
const ownerId=value=>{if(!owners.has(value))owners.set(value,++ownerSequence);return owners.get(value);};
const workWrite=row=>{const line=JSON.stringify({atMs:performance.now(),...row})+'\n';workBytes+=Buffer.byteLength(line);assert(workBytes<=contract.limits.phaseJournalBytes);appendFileSync(join(job.folder,'snapshot-work.jsonl'),line);};
const rawSnapshot=Object.getOwnPropertyDescriptor(Registry.prototype,'snapshot').value,rawQuery=Object.getOwnPropertyDescriptor(Registry.prototype,'querySnapshot').value,rawMeasure=Object.getOwnPropertyDescriptor(PhaseObserver.prototype,'measure').value;
Registry.prototype.snapshot=function(...args){const record={id:workSequence++,ownerId:ownerId(this),...ipcScope.getStore(),queryId:queryScope.getStore()?.queryId??null};workWrite({kind:'snapshot-start',...record});try{const value=Reflect.apply(rawSnapshot,this,args);workWrite({kind:'snapshot-end',...record,root:value.root,files:value.files.length});return value;}catch(e){workWrite({kind:'snapshot-error',...record,error:String(e)});throw e;}};
Registry.prototype.querySnapshot=function(...args){const record={id:workSequence++,ownerId:ownerId(this),...ipcScope.getStore()};workWrite({kind:'query-start',...record});return queryScope.run({queryId:record.id},()=>Reflect.apply(rawQuery,this,args)).then(value=>{workWrite({kind:'query-end',...record,root:value.root,files:value.files.length});return value;},error=>{workWrite({kind:'query-error',...record,error:String(error)});throw error;});};
PhaseObserver.prototype.measure=function(phase,...args){const value=Reflect.apply(rawMeasure,this,[phase,...args]);if(phase==='lock-release-wait')workWrite({kind:'lock-released',...ipcScope.getStore()});return value;};
writeFileSync(join(job.folder,'snapshot-observer-ready.json'),JSON.stringify({mainEntry:job.mainEntry,versions:process.versions}));
app.on('will-quit',()=>writeFileSync(join(job.folder,'snapshot-observer-close.json'),JSON.stringify({bytes:workBytes,owners:ownerSequence,calls:workSequence})));
