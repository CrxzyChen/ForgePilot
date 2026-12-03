// Capture-cost pair adapter: common receipt observation is retained in both arms.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {app,ipcMain} from 'electron';

const job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const captureMode=job.captureMode;assert(['common','full'].includes(captureMode),'Explicit capture mode required');
const contract=JSON.parse(readFileSync(job.observerContract,'utf8'));
const sha=v=>createHash('sha256').update(v).digest('hex');
const folder=join(job.folder,'ipc-payloads');mkdirSync(folder,{recursive:true});
let sequence=0,persistedBytes=0,failed=false;
const channels=new Set(['studio:changeset:propose','studio:changeset:list','studio:changeset:request-approval','studio:changeset:review-action','studio:changeset:approve','studio:changeset:apply','studio:workspace:execute']);
const journal=join(job.folder,'ipc.jsonl');
const append=value=>appendFileSync(journal,JSON.stringify(value)+'\n');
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
const ordinary=ipcMain.handle.bind(ipcMain);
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
process.env.AIGAME_STUDIO_ROOT=job.appRoot;
process.env.AIGAME_STUDIO_USER_DATA=join(job.folder,'user-data');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=job.root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(job.folder,'compute');
app.on('browser-window-created',(_event,window)=>{
 window.setContentSize(...contract.contentSize);window.webContents.setZoomFactor(1);
 window.once('ready-to-show',()=>window.showInactive());
});
app.on('will-quit',()=>writeFileSync(join(job.folder,'observer-close.json'),JSON.stringify({status:failed?'FAIL':'CLOSED',captureMode,calls:sequence,persistedBytes,deliveryBytes})));
await import(pathToFileURL(resolve(job.appRoot,'dist/electron/main/main.js')).href);
