// Private long-session adapter; ordinary business IPC and renderer receipts remain intact.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {ReviewPhaseObserver} from './r17-review-phase-observer.mjs';
import {appendFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {app,ipcMain} from 'electron';

const job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const captureMode=job.captureMode;assert(['common','full'].includes(captureMode),'Explicit capture mode required');
const contract=JSON.parse(readFileSync(job.observerContract,'utf8'));
const folder=join(job.folder,'ipc-payloads');mkdirSync(folder,{recursive:true});
let sequence=0,persistedBytes=0,failed=false;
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
const reviewObserver=new ReviewPhaseObserver();
const ordinary=ipcMain.handle.bind(ipcMain);
const sha=v=>createHash('sha256').update(v).digest('hex');
const channels=new Set(['studio:changeset:propose','studio:changeset:list','studio:changeset:read-selected','studio:changeset:request-approval','studio:changeset:review-action','studio:changeset:approve','studio:changeset:apply','studio:workspace:execute']);
const journal=join(job.folder,'ipc.jsonl');
const append=value=>appendFileSync(journal,JSON.stringify(value)+'\n');
if(captureMode==='full') ipcMain.handle=(channel,handler)=>ordinary(channel,!channels.has(channel)?handler:async function(event,...args){
 const id=sequence++;append({kind:'start',id,channel,args,timeOrigin:performance.timeOrigin,startedMs:performance.now()});
 const startedMs=performance.now();let value,error;
 try{value=await Reflect.apply(handler,this,[event,...args]);}catch(cause){error=cause;}
 const endedMs=performance.now(),observerStartedMs=performance.now();
 try{
  const bytes=Buffer.from(JSON.stringify(error?{thrown:String(error.stack??error)}:value));
  assert(bytes.length<=contract.limits.singleReplyBytes,'Observer complete reply capacity exceeded');
  const digest=sha(bytes),path=join(folder,digest+'.json.gz');let addedBytes=0;
  if(!existsSync(path)){const compressed=gzipSync(bytes,{level:1});writeFileSync(path,compressed);addedBytes=compressed.length;persistedBytes+=addedBytes;}
  append({kind:'end',id,channel,startedMs,endedMs,observerStartedMs,observerEndedMs:performance.now(),bytes:bytes.length,sha256:digest,blob:path,addedBytes,persistedBytes,threw:!!error});
  assert(persistedBytes<=contract.limits.compressedRepliesBytes,'Observer journal capacity exceeded');
 }catch(cause){failed=true;writeFileSync(join(job.folder,'observer-error.json'),JSON.stringify({id,error:String(cause.stack??cause),persistedBytes}));}
 if(error)throw error;return value;
});
const withFullCapture=ipcMain.handle.bind(ipcMain);
let reviewSequence=0,reviewBytes=0;
const reviewAppend=row=>{const line=JSON.stringify(row)+'\n';reviewBytes+=Buffer.byteLength(line);assert(reviewBytes<=contract.limits.phaseJournalBytes,'Review phase capacity exceeded');appendFileSync(join(job.folder,'review-phases.jsonl'),line);};
ipcMain.handle=(channel,handler)=>withFullCapture(channel,channel!=='studio:changeset:review-action'?handler:async function(event,...args){
 if(!['readFile','complete','approve'].includes(args[0]))return Reflect.apply(handler,this,[event,...args]);
 const id=reviewSequence++,method=args[0],phases=method==='readFile'?new PhaseObserver('workspace-command-cost/3'):null;
 reviewAppend({kind:'start',id,method,startedMs:performance.now(),timeOrigin:performance.timeOrigin});
 const action=()=>Reflect.apply(handler,this,[event,...args]);
 const detail=new ReviewDetailObserver();
 const observed=await detail.run(()=>reviewObserver.run(()=>phases?phases.run('change.review.file',action):action()));
 try{reviewAppend({kind:'end',id,method,ok:observed.value?.ok??false,threw:observed.threw,observation:observed.observation,detail:detail.snapshot(),phases:phases?.snapshot()??null});}catch(error){failed=true;writeFileSync(join(job.folder,'observer-error.json'),JSON.stringify({error:String(error.stack??error),reviewBytes}));}
 if(observed.threw)throw observed.error;return observed.value;
});
const withReview=ipcMain.handle.bind(ipcMain);
app.on('will-quit',()=>{reviewObserver.dispose();writeFileSync(join(job.folder,'review-phase-close.json'),JSON.stringify({status:failed?'FAIL':'CLOSED',calls:reviewSequence,reviewBytes}));});
let phaseSequence=0,phaseBytes=0;
const phaseJournal=join(job.folder,'phases.jsonl');
const phaseAppend=row=>{const line=JSON.stringify(row)+'\n';phaseBytes+=Buffer.byteLength(line);assert(phaseBytes<=contract.limits.phaseJournalBytes,'Phase journal capacity exceeded');appendFileSync(phaseJournal,line);};
ipcMain.handle=(channel,handler)=>withReview(channel,!['studio:changeset:propose','studio:changeset:list','studio:workspace:execute'].includes(channel)?handler:async function(event,...args){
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
const {WorkspaceCommandCostObserver:PhaseObserver,WorkspaceTaskCostObserver:TaskObserver,ReviewDetailObserver,StudioChangeSetService,StudioCommandRegistry,WorkbenchChangeReview}=await import(pathToFileURL(job.mainEntry).href);

for(const [type,method,asynchronous] of [[StudioChangeSetService,'verifyReviewSnapshot',true],[StudioChangeSetService,'approveAsync',true],[StudioCommandRegistry,'readChangeSetFileReview',true],[StudioCommandRegistry,'prepareAnimationApproval',true],[StudioCommandRegistry,'createPreviewRegistry',false],[StudioCommandRegistry,'execute',false],[WorkbenchChangeReview,'readFile',true],[WorkbenchChangeReview,'complete',true],[WorkbenchChangeReview,'approve',true]])reviewObserver.wrap(type.prototype,method,asynchronous);
