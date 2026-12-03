import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {appendFileSync,closeSync,copyFileSync,existsSync,fstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,readSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {r17Operations,r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {authoringRendererTimingV2} from './r17-authoring-renderer-timing-v2.mjs';
import {StringDecoder} from 'node:string_decoder';
import {referenceMachine} from './reference-machine.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {verifyStoredAuthoringReceipt} from './r17-authoring-stored-receipt.mjs';
import {hashFile,readJson} from './evidence.ts';
import {journalRows,verifyPhaseEnd} from './verify-r17-workbench-long-session-phases.mjs';
import {verifyPhaseJournal} from './verify-r17-incremental-refresh-phases.mjs';
import {renameSync,statSync,utimesSync} from 'node:fs';
const mode='pilot',authoringRendererTiming=authoringRendererTimingV2,stage=process.argv[2],historySize=Number(process.argv[4]);
assert(['baseline','candidate'].includes(stage));assert([0,864].includes(historySize));
const preparedPath=resolve(process.argv[3]),prepared=readJson(preparedPath);assert.equal(prepared.status,'PREPARED_DIAGNOSTIC_NOT_QUALIFIED');
const profilePath='docs/testing/R17-AUTHORING-HISTORY-REFRESH-v1.json',profile={...readJson(profilePath),pilot:{cycles:[0]}},observerPath=profilePath,observer=profile,fixture=readJson(profile.fixture);
assert.equal(hashFile(profile.historyResult),profile.historyResultSha256);
const historical=readJson(profile.historyResult);assert.equal(historical.status,'PASS');assert.equal(historical.transactions.length,864);assert.equal(historical.undos.length,864);
const historyRoot=join(dirname(resolve(profile.historyResult)),'project'),historyFiles=historySize?Object.fromEntries(walk(historyRoot).map(p=>[relative(historyRoot,p).replaceAll('\\','/'),hashFile(p)])):{};
const expectedForward=8,expectedActions=56,jobs=[{preset:'mixed',repetition:1,captureMode:'common'}],bindings={...prepared.bindings};
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
for(const[p,h]of Object.entries(historyFiles))bindings[join(historyRoot,p)]=h;
const inputs=[process.argv[1],'docs/testing/R17-HISTORY-SNAPSHOT-SHARED-OBSERVATION-v1.json','docs/testing/R17-HISTORY-SNAPSHOT-WORK-v1.json','docs/testing/R17-INCREMENTAL-CHANGESET-WATCH-EVENT-CORRECTION-v1.json','docs/testing/R17-INCREMENTAL-CHANGESET-WATCH-SCOPE-v1.json','docs/testing/R17-INCREMENTAL-CHANGESET-REFRESH-v1.json','scripts/engine/verify-r17-incremental-refresh-phases.mjs','docs/testing/R17-HISTORY-REFRESH-CLOSE-CORRECTION.json',profilePath,preparedPath,profile.fixture,profile.historyResult,'scripts/engine/reference-machine.ts','scripts/r10/architecture-inventory.ts','node_modules/electron/package.json','scripts/engine/r17-history-snapshot-main.mjs','scripts/engine/r17-authoring-delivery-preload.cjs','scripts/engine/r17-authoring-renderer-timing-v2.mjs','scripts/engine/r17-authoring-fixture-v5.ts','scripts/engine/evidence.ts','scripts/engine/r17-authoring-stored-receipt.mjs','scripts/engine/verify-r17-workbench-long-session-phases.mjs',process.execPath,prepared.runtimeExecutable];
for(const p of inputs)bindings[p]=hashFile(p);
const base=resolve('artifacts/engine-functional/r17-history-snapshot-work');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,stage+'-'+historySize+'-'));
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const sources={};for(const p of inputs.filter(p=>/\.(?:json|mjs|cjs|ts|py)$/u.test(p))){const target=join(out,'sources',relative(process.cwd(),resolve(p)));mkdirSync(dirname(target),{recursive:true});copyFileSync(p,target);sources[p]={path:target,sha256:hashFile(target)};}
const matrix={identity:'r17-history-snapshot-journey/1',status:'RUNNING',stage,historySize,historyFiles,mode:'HISTORY_REFRESH_DIAGNOSTIC',profile:{path:resolve(profilePath),sha256:hashFile(profilePath)},prepared:{path:preparedPath,sha256:hashFile(preparedPath)},hardware:referenceMachine(),versions:{node:process.versions,electron:readJson('node_modules/electron/package.json').version},cells:[],bindings,sources,qualification:'NOT_RUN',formalAdmission:false};write(join(out,'result.json'),matrix);console.log(JSON.stringify({matrix:out,totalCells:jobs.length}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const n=server.address().port;await new Promise(r=>server.close(r));return n;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data),p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},(observer.limits.actionSeconds+10)*1000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}
for(const {preset,repetition,captureMode} of jobs){
 if(existsSync(join(out,'stop-request.json'))){matrix.status='INTERRUPTED';break;}
 const id=historySize+'-'+preset+'-'+captureMode,folder=join(out,id),root=join(folder,'project'),reference=join(folder,'reference'),seed=fixture.presets.find(p=>p.preset===preset);mkdirSync(folder);
 for(const dest of[root,reference])for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p),to=join(dest,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);}
 if(historySize)for(const dest of[root,reference])for(const[p,h]of Object.entries(historyFiles)){const target=join(dest,p);mkdirSync(dirname(target),{recursive:true});assert.equal(hashFile(join(historyRoot,p)),h);copyFileSync(join(historyRoot,p),target);}
 const files=dir=>Object.fromEntries(r17SourceFiles(dir).map(p=>[relative(dir,p).replaceAll('\\','/'),hashFile(p)]));
 const initial=files(root),debugPort=await port(),jobPath=join(folder,'job.json');write(jobPath,{folder,root,captureMode,appRoot:prepared.applicationRoot,mainEntry:prepared.mainEntry,observerContract:resolve(observerPath)});
 const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[resolve('scripts/engine/r17-history-snapshot-main.mjs'),jobPath,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});
 let exited=false,cdp,stdout='',stderr='',forcedCleanup=false;const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
 const registry=new StudioCommandRegistry({projectRoot:reference,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 const row={id,preset,repetition,captureMode,status:'RUNNING',mainPid:child.pid,actions:[],transactions:[],undos:[],initial,qualification:'NOT_RUN',formalAdmission:false};
 let journalOffset=0,journalPending='',metadataBytes=0;
 const decoder=new StringDecoder('utf8'),journalEntries=[],persisted={actions:0,transactions:0,undos:0};
 const appendRecord=(name,value)=>{const line=JSON.stringify(value)+'\n';metadataBytes+=Buffer.byteLength(line);appendFileSync(join(folder,name+'.jsonl'),line);assert(metadataBytes<=observer.limits.metadataJournalBytes,'Incremental evidence capacity exceeded');};
 const flush=()=>{
  for(const kind of['actions','transactions','undos'])while(persisted[kind]<row[kind].length){const item=row[kind][persisted[kind]];if(kind==='actions'&&item.status!=='PASS')break;appendRecord(kind,item);persisted[kind]++;}
  write(join(folder,'checkpoint.json'),{status:row.status,preset,mode,counts:{actions:row.actions.length,transactions:row.transactions.length,undos:row.undos.length},lastAction:row.actions.at(-1),metadataBytes,error:row.error});
 };flush();const began=performance.now();
 const journal=()=>{const p=join(folder,'ipc.jsonl');if(!existsSync(p))return journalEntries;const fd=openSync(p,'r');try{let remaining=fstatSync(fd).size-journalOffset;while(remaining>0){const bytes=Buffer.alloc(Math.min(remaining,1048576)),n=readSync(fd,bytes,0,bytes.length,journalOffset);if(!n)break;journalOffset+=n;remaining-=n;journalPending+=decoder.write(bytes.subarray(0,n));let next;while((next=journalPending.indexOf('\n'))>=0){journalEntries.push(JSON.parse(journalPending.slice(0,next)));journalPending=journalPending.slice(next+1);}}}finally{closeSync(fd);}return journalEntries;};
 const value=end=>{const bytes=gunzipSync(readFileSync(end.blob));assert.equal(bytes.length,end.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),end.sha256);return JSON.parse(bytes);};
 async function js(expression){const r=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
 async function wait(expression){const end=Date.now()+90000;while(Date.now()<end){assert(!exited,'Private app exited');if(await js(expression))return;await delay(50);}throw Error('UI readiness timeout '+expression);}
 async function clickText(selector,text){assert(await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`));}
 async function action(spec,label){
  assert(performance.now()-began<observer.limits.cellSeconds*1000,'Cell deadline');
  const before=journal().length,entry={...label,spec,status:'STARTED'};row.actions.push(entry);appendRecord('action-starts',{index:row.actions.length-1,...entry});flush();
  const sampled=['metadata','file'].includes(spec.kind);if(sampled)await cdp.call('Profiler.start');
  try{entry.timing=await js(`(${authoringRendererTiming.toString()})(${JSON.stringify({...spec,timeoutMs:observer.limits.actionSeconds*1000})})`);}finally{if(sampled){const sample=await cdp.call('Profiler.stop'),path=join(folder,'cpu-'+row.actions.length+'-'+spec.kind+'.json');write(path,sample.profile);entry.cpu={path,sha256:hashFile(path)};}}
  entry.ipc=journal().slice(before);assert(!existsSync(join(folder,'observer-error.json')),'IPC capture failed');
  const t=entry.timing;assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.settledMs>=t.startedMs&&t.firstAnimationFrameMs>=t.settledMs&&t.secondAnimationFrameMs>=t.firstAnimationFrameMs);
  if(spec.button)assert(t.buttonGeometry?.fullyVisible&&t.buttonGeometry.hit,'Action not visible');assert(t.resultGeometry?.fullyVisible&&t.resultGeometry.hit,'Result not visible: '+JSON.stringify(t.resultGeometry));
  entry.status='PASS';flush();return entry;
 }
 function receipt(entry,channel,method){const starts=entry.ipc.filter(v=>v.kind==='start'&&v.channel===channel&&(method===undefined||v.args[0]===method));assert.equal(starts.length,1,channel+'/'+method);const end=entry.ipc.find(v=>v.kind==='end'&&v.id===starts[0].id);assert(end&&!end.threw);const reply=value(end);assert(reply.ok,JSON.stringify(reply));return reply.value;}
 const confirm='.complete-change-review [data-review-action="confirm"]',approve='.complete-change-review [data-review-action="approve"]';
 try{
  let target;const deadline=Date.now()+120000;while(Date.now()<deadline&&!exited){try{target=(await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'Renderer unavailable '+stderr);cdp=await connect(target.webSocketDebuggerUrl);await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await wait(`!!document.querySelector('.main-menu')`);
  row.deliveryObserver=await js('window.r17AuthoringDeliveryObserver?.snapshot()');assert(row.deliveryObserver,'Private session preload did not observe the real renderer');
  row.viewport=await js('({width:innerWidth,height:innerHeight,devicePixelRatio})');assert.deepEqual([row.viewport.width,row.viewport.height],observer.contentSize);
  row.geometryControls=await js(`(async()=>{
   const host=document.createElement('div');host.id='r17-geometry-control';host.style.cssText='position:fixed;left:1000px;top:160px;width:100px;height:20px;overflow:hidden;z-index:99999;background:white';
   const button=document.createElement('button');button.id='r17-geometry-button';button.style.cssText='display:block;box-sizing:border-box;width:90px;height:10px;padding:0;border:0;margin:0';host.append(button);document.body.append(host);
   const measure=()=>(${authoringRendererTiming.toString()})({kind:'geometry-probe',selector:'#r17-geometry-button'});
   try{const visible=await measure();button.style.height='30px';const clipped=await measure();button.style.cssText+=';position:fixed;left:1000px;top:220px';const escaped=await measure();host.style.transform='translateZ(0)';let rejected=false;try{await measure();}catch(e){rejected=String(e).includes('Unsupported fixed containing block');}return{visible,clipped,escaped,rejected};}finally{host.remove();}
  })()`);
  assert(row.geometryControls.visible.fullyVisible&&row.geometryControls.visible.hit);assert(!row.geometryControls.clipped.fullyVisible);assert(row.geometryControls.escaped.fullyVisible&&row.geometryControls.escaped.hit);assert(row.geometryControls.rejected);
  assert(await js(`(()=>{const b=document.querySelector('.activity-bar button[aria-label="源代码管理"]');if(!b)return false;b.click();return true;})()`));
  await wait('Number(document.querySelector(".scm-changesets .scm-count")?.textContent)==='+historySize);
  await delay(200);
  row.refreshStart=journalRows(join(folder,'channels.jsonl')).filter(r=>r.kind==='start').length;
  for(const phase of(mode==='pilot'?['pilot']:['warm','measured'])){
  const count=phase==='pilot'?profile.pilot.cycles.length:phase==='warm'?profile.warmCycles:profile.measuredCycles;let completed=0,batch=0;
  while(completed<count){
  const batchStart=row.transactions.length;
  for(let cycle=0;cycle<3&&completed<count;cycle++,completed++)for(const[slot,op]of r17Operations(root,preset,cycle).entries()){
   const label={phase,batch,cycle,ordinal:completed,slot},before=files(root);assert.deepEqual(before,files(reference));
   const proposed=await action({kind:'propose',input:{summary:`Neutral ${preset} cycle ${cycle} operation ${slot+1}`,operations:[op]}},label),proposal=proposed.timing.reply.value;
   if(row.transactions.length===0){const first=journalRows(join(folder,'phases.jsonl')).find(r=>r.kind==='end'&&r.command==='change.propose');assert(first,'Missing same-instance proposal observation');verifyPhaseEnd(first);assert.equal(first.proposalId,proposal.id);}
   if(captureMode==='full')assert.deepEqual(receipt(proposed,'studio:changeset:propose'),proposal);assert.equal(proposal.status,'awaitingApproval');assert.equal(proposal.reviewProtocol,'changeset-review/2');assert.equal(proposal.files.length,1);assert.deepEqual(files(root),before);
   const card=`.changeset-card[data-change-id="${proposal.id}"]`;
   await action({kind:'metadata',button:card+' [data-change-action="complete-review"]'},label);assert(await js(`document.querySelector(${JSON.stringify(approve)}).disabled`));assert.deepEqual(files(root),before);
   await action({kind:'metadata-confirm',button:confirm},label);assert.deepEqual(files(root),before);
   for(const[fileOrdinal,file]of proposal.files.entries()){
    const loaded=await action({kind:'file',button:`.complete-review-body nav button[title=${JSON.stringify(file.path)}]`},{...label,path:file.path,fileOrdinal});if(captureMode==='full'){const fileReceipt=receipt(loaded,'studio:changeset:review-action','readFile');assert.equal(fileReceipt.path,file.path);}assert.deepEqual(files(root),before);
    const confirmed=await action({kind:'file-confirm',button:confirm},{...label,path:file.path,fileOrdinal});if(captureMode==='full')receipt(confirmed,'studio:changeset:review-action','confirmFile');assert.deepEqual(files(root),before);
   }
   const applied=await action({kind:'approve',button:approve,card},label);if(captureMode==='full'){receipt(applied,'studio:changeset:review-action','approve');receipt(applied,'studio:changeset:apply');}
   registry.execute(op.command,op.input);const after=files(root);assert.notDeepEqual(after,before);assert.deepEqual(after,files(reference));
   const events=readFileSync(join(root,'.aigame/audit.jsonl'),'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.changeId===proposal.id);
   for(const kind of['changeset.propose','changeset.approve','changeset.apply'])assert.equal(events.filter(e=>e.action===kind&&e.status==='ok'&&e.proposalHash===proposal.proposalHash).length,1);assert.equal(events.find(e=>e.action==='changeset.apply').approvalAuthority.kind,'human');
   assert.match(proposal.id,/^changeset:[0-9a-f-]+$/u);
   const storedPath=join(root,'.aigame/local/changes',proposal.id.replace(':','_')+'.json'),stored=readJson(storedPath);
   assert(typeof stored.transactionId==='string'&&!/[\\/:]/u.test(stored.transactionId));
   const transactionPath=join(root,'.aigame/local/transaction-receipts',stored.transactionId+'.json'),transactionReceipt=readJson(transactionPath);
   verifyStoredAuthoringReceipt({proposal,before,after},stored,transactionReceipt);
   row.transactions.push({...label,op,proposal,before,after,events,storedProposal:{path:storedPath,sha256:hashFile(storedPath)},transactionReceipt:{path:transactionPath,sha256:hashFile(transactionPath)}});flush();
  }
  if(completed===count)writeFileSync(join(folder,phase+'-forward.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));
  for(const transaction of row.transactions.slice(batchStart).toReversed()){
   await clickText('.main-menu button','编辑');
   const undone=await action({kind:'undo',button:'.main-menu-popup button',buttonText:'撤销语义事务'},{phase,batch,cycle:transaction.cycle,ordinal:transaction.ordinal,slot:transaction.slot});const reply=captureMode==='full'?receipt(undone,'studio:workspace:execute','history.undo'):undone.timing.receipt;assert.equal(reply.changed,true);assert.equal(undone.timing.consoleAfter.split('\n').at(-1),'[change] '+reply.message);
   registry.execute('history.undo',{});assert.deepEqual(files(root),transaction.before);assert.deepEqual(files(root),files(reference));row.undos.push({phase,batch,cycle:transaction.cycle,ordinal:transaction.ordinal,slot:transaction.slot,restored:files(root)});flush();
  }
  assert.equal(row.transactions.length,row.undos.length);assert.deepEqual(files(root),initial);
  if(completed===count)writeFileSync(join(folder,phase+'-undo.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));
  batch++;}
  }
  assert.equal(row.transactions.length,expectedForward);assert.equal(row.undos.length,expectedForward);assert.equal(row.actions.length,expectedActions);
  row.deliveryAfter=await js('window.r17AuthoringDeliveryObserver.snapshot()');
  assert.equal(row.deliveryAfter.sequence,expectedForward);
  await delay(200);
  row.refreshEnd=journalRows(join(folder,'channels.jsonl')).filter(r=>r.kind==='start').length;
  const reviewTarget=row.transactions[0].proposal.id,targetPath=join(root,'.aigame/local/changes',reviewTarget.replace(':','_')+'.json');
  const original=readFileSync(targetPath,'utf8'),stored=JSON.parse(original),summary=(stored.summary[0]==='N'?'n':'N')+stored.summary.slice(1),edited=original.replace(JSON.stringify(stored.summary),JSON.stringify(summary));
  assert.notEqual(edited,original);assert.equal(Buffer.byteLength(edited),Buffer.byteLength(original));
  utimesSync(targetPath,1700000000,1700000000);const priorTime=statSync(targetPath).mtimeMs;
  writeFileSync(targetPath,edited);utimesSync(targetPath,1700000000,1700000000);assert.equal(statSync(targetPath).mtimeMs,priorTime);
  const targetCard='.changeset-card[data-change-id="'+reviewTarget+'"]';
  await wait('document.querySelector('+JSON.stringify(targetCard+' header strong')+')?.textContent==='+JSON.stringify(summary));
  writeFileSync(targetPath,original);
  await wait('document.querySelector('+JSON.stringify(targetCard+' header strong')+')?.textContent==='+JSON.stringify(stored.summary));
  const backup=join(folder,'external-record-backup.json');renameSync(targetPath,backup);
  await wait('!document.querySelector('+JSON.stringify(targetCard)+')');
  renameSync(backup,targetPath);
  await wait('document.querySelector('+JSON.stringify(targetCard+' header strong')+')?.textContent==='+JSON.stringify(stored.summary));
  assert.equal(readFileSync(targetPath,'utf8'),original);
  const stale=await js('window.aiGameStudio.workspace.changeSets.readSelected('+JSON.stringify({projectRoot:root+'-different',ids:[reviewTarget]})+')');
  assert.equal(stale.ok,false);assert.equal(stale.error.code,'WORKSPACE_CHANGED');
  row.incremental={externalSameSizeSameMtime:true,deletedVisible:true,restoredVisible:true,staleProject:stale.error.code,cardCount:await js('document.querySelectorAll(".changeset-card").length')};
  assert.equal(row.incremental.cardCount,historySize+8);
  const work=journalRows(join(folder,'channels.jsonl')).filter(r=>r.kind==='start'&&r.id>=row.refreshStart&&r.id<row.refreshEnd);
  row.incremental.journeyFullReads=work.filter(r=>r.channel==='studio:changeset:list').length;
  row.incremental.journeySelectedReads=work.filter(r=>r.channel==='studio:changeset:read-selected').map(r=>r.selection);
  assert.equal(row.incremental.journeyFullReads,0);assert(row.incremental.journeySelectedReads.length>=8);
  for(const selection of row.incremental.journeySelectedReads){assert.equal(selection.projectRoot,root);assert(selection.ids.length>=1&&selection.ids.length<=64);assert(selection.ids.every(id=>row.transactions.some(t=>t.proposal.id===id)));}
  for(const[p,h]of Object.entries(historyFiles).filter(([p])=>p.startsWith('.aigame/local/changes/')||p.startsWith('.aigame/local/transaction-receipts/')))assert.equal(hashFile(join(root,p)),h,p);row.retainedHistoryUnchanged=true;
  row.status='PASS';
 }catch(error){row.status='FAIL';row.error=String(error.stack??error);row.failureSource=files(root);const failedAction=row.actions.at(-1);if(failedAction?.spec.kind==='undo')row.failedUndoExpectedBefore=row.transactions.find(t=>t.phase===failedAction.phase&&t.batch===failedAction.batch&&t.cycle===failedAction.cycle&&t.slot===failedAction.slot)?.before;if(cdp)try{row.deliveryAtFailure=await js('window.r17AuthoringDeliveryObserver.snapshot()');row.consoleAtFailure=await js('document.querySelector(".bottom-output pre")?.textContent');writeFileSync(join(folder,'failure.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));}catch{}}
 finally{
  registry.dispose();if(cdp&&!exited)try{row.projectClose=await js('window.aiGameStudio.projects.close()');assert(row.projectClose.ok);const closeReply=js('void window.aiGameStudio.window.close();true').then(()=>({acknowledged:true}),error=>({acknowledged:false,error:String(error)}));row.windowClose=await Promise.race([closeReply,closed.then(exit=>({exitBeforeAcknowledgement:exit}))]);if(row.windowClose.acknowledged===false&&!exited){row.cleanupError=row.windowClose.error;row.status='FAIL';}}catch(error){row.cleanupError=String(error);row.status='FAIL';}
  const timer=setTimeout(()=>{forcedCleanup=true;child.kill();},15000);row.applicationExit=await Promise.race([closed,delay(20000).then(()=>({cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();
  row.forcedCleanup=forcedCleanup;row.elapsedMs=performance.now()-began;if(forcedCleanup||row.applicationExit.code!==0)row.status='FAIL';
  try{
   if(row.status==='PASS')row.phaseCoverage=verifyPhaseJournal(folder,expectedForward);
   row.observerClose=readJson(join(folder,'observer-close.json'));assert.equal(row.observerClose.status,'CLOSED');assert.equal(row.observerClose.captureMode,captureMode);
   if(captureMode==='common'){assert.equal(row.observerClose.calls,0);assert.equal(row.observerClose.persistedBytes,0);assert(!existsSync(join(folder,'ipc.jsonl')));assert.equal(walk(join(folder,'ipc-payloads')).length,0);assert(row.actions.every(a=>(a.ipc??[]).length===0));}
   else{assert(row.observerClose.calls>0&&row.observerClose.persistedBytes>0);assert(existsSync(join(folder,'ipc.jsonl')));}
  }catch(error){row.captureCloseError=String(error.stack??error);row.status='FAIL';}
  writeFileSync(join(folder,'stdout.txt'),stdout);writeFileSync(join(folder,'stderr.txt'),stderr);flush();write(join(folder,'result.json'),row);
 }
 matrix.cells.push({id,preset,repetition,captureMode,status:row.status,result:join(folder,'result.json'),sha256:hashFile(join(folder,'result.json')),error:row.error});write(join(out,'result.json'),matrix);console.log(JSON.stringify({id,preset,repetition,captureMode,status:row.status,transactions:row.transactions.length,undos:row.undos.length,error:row.error}));
 if(row.status!=='PASS'){matrix.status='FAIL';break;}
}
const successStatus='COLLECTED_HISTORY_REFRESH_REQUIRES_REVIEW';if(matrix.status==='RUNNING')matrix.status=successStatus;matrix.changedInputs=Object.entries(bindings).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);if(matrix.changedInputs.length)matrix.status='FAIL';matrix.artifacts=Object.fromEntries(walk(out).filter(p=>resolve(p)!==resolve(join(out,'result.json'))).map(p=>[p,hashFile(p)]));write(join(out,'result.json'),matrix);console.log(JSON.stringify({matrix:join(out,'result.json'),status:matrix.status}));process.exitCode=matrix.status===successStatus?0:1;
