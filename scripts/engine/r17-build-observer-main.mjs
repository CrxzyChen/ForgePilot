// Private GUI build observer: ordinary production build handlers remain intact.
import assert from 'node:assert/strict';
import {appendFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {app,ipcMain} from 'electron';

const job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const contract=JSON.parse(readFileSync(job.observerContract,'utf8'));
assert.equal(contract.identity,'r17-gui-cold-build-observer/1');
mkdirSync(job.folder,{recursive:true});
const journal=join(job.folder,'renderer-delivery.jsonl');
let failed=false,deliveryBytes=0;
ipcMain.on('r17-build-observer:delivery',(event,record)=>{
 try{
  if(record.kind==='end')assert(Buffer.byteLength(record.replyJson)<=contract.limits.replyBytes,'Actual build reply exceeds observation cap');
  const line=JSON.stringify({...record,senderId:event.sender.id,receivedInMainMs:performance.now()})+'\n';
  assert(deliveryBytes+Buffer.byteLength(line)<=contract.limits.deliveryJournalBytes,'Build delivery journal cap');
  appendFileSync(journal,line);deliveryBytes+=Buffer.byteLength(line);
  if(record.kind==='error'||record.kind==='observer-error')throw Error('Actual build or observer failed');
 }catch(error){failed=true;writeFileSync(join(job.folder,'observer-error.json'),JSON.stringify({error:String(error.stack??error),deliveryBytes}));}
});
app.on('session-created',session=>{
 const id=session.registerPreloadScript({type:'frame',filePath:resolve('scripts/engine/r17-build-delivery-preload.cjs')});
 appendFileSync(join(job.folder,'preload-registrations.jsonl'),JSON.stringify({id,preloads:session.getPreloadScripts()})+'\n');
});
process.env.AIGAME_STUDIO_ROOT=job.appRoot;
process.env.AIGAME_STUDIO_USER_DATA=join(job.folder,'user-data');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=job.root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(job.folder,'compute');
app.on('browser-window-created',(_event,window)=>{
 window.setContentSize(...contract.limits.contentSize);window.webContents.setZoomFactor(1);
 window.once('ready-to-show',()=>window.showInactive());
});
app.on('will-quit',()=>writeFileSync(join(job.folder,'observer-close.json'),JSON.stringify({status:failed?'FAIL':'CLOSED',deliveryBytes})));
await import(pathToFileURL(resolve(job.appRoot,'dist/electron/main/main.js')).href);
