import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {r17Operations,r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {authoringRendererTimingV2} from './r17-authoring-renderer-timing-v2.mjs';
import {journalRows,verifyPhaseEnd} from './verify-r17-workbench-long-session-phases.mjs';
import {walk} from '../r10/architecture-inventory.ts';
import {referenceMachine} from './reference-machine.ts';
import {installReviewWeakOwners} from './r17-review-weak-owners.mjs';
const mode=process.argv[2];assert.equal(mode,'candidate');
const profilePath='docs/testing/R17-REVIEW-OWNER-DIAGNOSTIC-v1.json',profile=readJson(profilePath),preparedPath=profile.prepared[mode],prepared=readJson(preparedPath),repair=readJson(profile.repairAudit),selected=mode==='baseline'?repair.sourceBefore:repair.sourceAfter;
assert.equal(hashFile(selected.path),selected.sha256);assert.equal(hashFile(repair.sourceAfter.path),repair.sourceAfter.sha256);
const bindings={},sourceDrift=[];
for(const[p,h]of Object.entries(prepared.bindings)){
 if(resolve(p)===resolve(repair.sourceAfter.path)&&h!==hashFile(p)){assert.equal(mode,'baseline');assert.equal(h,repair.sourceBefore.sha256);sourceDrift.push({path:p,compiledSha256:h,currentSha256:hashFile(p),snapshot:selected});bindings[selected.path]=selected.sha256;}
 else{assert.equal(hashFile(p),h,p);bindings[p]=h;}
}
assert.equal(sourceDrift.length,mode==='baseline'?1:0);
let mapped=0;const selectedText=readFileSync(selected.path,'utf8').replaceAll('\r\n','\n');
for(const p of walk(join(prepared.applicationRoot,'dist/electron/renderer')).filter(p=>p.endsWith('.js.map'))){const map=readJson(p);for(const[i,s]of map.sources.entries())if(s.endsWith('/SourceEditor.tsx')){assert.equal(map.sourcesContent[i].replaceAll('\r\n','\n'),selectedText);mapped++;}}
assert.equal(mapped,1);
const fixture=readJson(profile.fixture),seed=fixture.presets.find(p=>p.preset===profile.preset);
assert.equal(hashFile(profile.historyResult),profile.historyResultSha256);
const historical=readJson(profile.historyResult);assert.equal(historical.status,'PASS');assert.equal(historical.transactions.length,864);assert.equal(historical.undos.length,864);
const historyRoot=join(dirname(resolve(profile.historyResult)),'project'),historyFiles=Object.fromEntries(walk(historyRoot).map(p=>[relative(historyRoot,p).replaceAll('\\','/'),hashFile(p)]));
const retained=Object.fromEntries(Object.entries(historyFiles).filter(([p])=>p.startsWith('.aigame/local/changes/')||p.startsWith('.aigame/local/transaction-receipts/')));
assert.equal(Object.keys(retained).filter(p=>p.startsWith('.aigame/local/changes/')).length,864);
const inputs=[process.argv[1],'docs/testing/R17-REVIEW-WEAK-OWNERS-SELECTOR-CORRECTION.json','node_modules/monaco-editor/esm/vs/editor/browser/widget/diffEditor/utils/editorGutter.js','node_modules/monaco-editor/esm/vs/editor/browser/widget/diffEditor/components/diffEditorEditors.js','scripts/engine/r17-review-weak-owners.mjs','artifacts/engine-functional/r16-audio-retention-diagnostic/review/v8-heap-profiler-agent-impl.cc','artifacts/engine-functional/r16-audio-retention-diagnostic/review/sampling-heap-profiler.cc',profilePath,preparedPath,profile.repairAudit,selected.path,profile.fixture,profile.historyResult,'scripts/engine/r17-authoring-repeat-main.mjs','scripts/engine/r17-authoring-renderer-timing-v2.mjs','scripts/engine/r17-authoring-delivery-preload.cjs','scripts/engine/r17-authoring-fixture-v5.ts','scripts/engine/verify-r17-workbench-long-session-phases.mjs','scripts/engine/evidence.ts','scripts/engine/reference-machine.ts','scripts/r10/architecture-inventory.ts',prepared.runtimeExecutable,process.execPath];
for(const p of inputs)bindings[p]=hashFile(p);for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);bindings[join(seed.root,p)]=h;}
for(const[p,h]of Object.entries(historyFiles))bindings[join(historyRoot,p)]=h;
const base=resolve('artifacts/engine-functional/r17-review-owner-diagnostic');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,mode+'-')),root=join(out,'project');
for(const[p]of Object.entries(seed.sourceHashes)){const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(seed.root,p),target);}
for(const[p,h]of Object.entries(historyFiles)){const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(historyRoot,p),target);assert.equal(hashFile(target),h);}
const priorAudit=readFileSync(join(root,'.aigame/audit.jsonl'));
for(const p of inputs.filter(p=>/\.(mjs|cjs|json|ts|tsx)$/u.test(p))){const target=join(out,'sources',relative(process.cwd(),resolve(p)));mkdirSync(dirname(target),{recursive:true});copyFileSync(p,target);}
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n'),files=()=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),initial=files();
const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
const jobPath=join(out,'job.json');write(jobPath,{folder:out,root,captureMode:'common',appRoot:prepared.applicationRoot,mainEntry:prepared.mainEntry,observerContract:resolve(profilePath)});
const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(prepared.runtimeExecutable,[resolve('scripts/engine/r17-authoring-repeat-main.mjs'),jobPath,'--remote-debugging-port='+port],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let exited=false,stdout='',stderr='',socket,sequence=0;const pending=new Map(),closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
const result={identity:profile.identity,mode,status:'RUNNING',mainPid:child.pid,profile:{path:resolve(profilePath),sha256:hashFile(profilePath)},prepared:{path:resolve(preparedPath),sha256:hashFile(preparedPath)},sourceDrift,selectedSource:selected,hardware:referenceMachine(),bindings,initial,historyRoot,historyFiles,retained,priorAuditBytes:priorAudit.length,cycles:[],snapshots:[],qualification:'NOT_RUN',formalAdmission:false};
write(join(out,'result.json'),result);console.log(JSON.stringify({out,mode,cycles:profile.cycles}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},100000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
const remoteHandles={evaluations:0,returnedObjectIds:[]};
const js=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});remoteHandles.evaluations++;if(r.result?.objectId)remoteHandles.returnedObjectIds.push({evaluation:remoteHandles.evaluations,objectId:r.result.objectId});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
const wait=async expression=>{const end=Date.now()+90000;while(Date.now()<end){assert(!exited);if(await js(expression))return;await delay(20);}throw Error('UI readiness timeout '+expression);};
const action=async spec=>{const t=await js('('+authoringRendererTimingV2.toString()+')('+JSON.stringify({...spec,timeoutMs:90000})+')');assert.equal(t.error,'');assert.equal(t.visibility,'visible');assert(t.secondAnimationFrameMs>=t.firstAnimationFrameMs&&t.firstAnimationFrameMs>=t.settledMs&&t.settledMs>=t.startedMs);assert(t.resultGeometry.fullyVisible&&t.resultGeometry.hit);if(spec.button)assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit);return{kind:spec.kind,timing:t};};
const snapshot=async cycle=>({cycle,registryOwners:await js('window.r17DiffOwnerProbe.snapshot('+cycle+')'),owners:await js('window.r17ReviewWeakOwners.snapshot('+cycle+')'),domCounters:await call('Memory.getDOMCounters'),heap:await call('Runtime.getHeapUsage'),...await js('({editorRoots:document.querySelectorAll(".monaco-editor").length,dialogs:document.querySelectorAll(".complete-change-review").length,styleElements:document.querySelectorAll("style").length,styleRules:[...document.styleSheets].reduce((sum,s)=>sum+s.cssRules.length,0),domElements:document.querySelectorAll("*").length,cards:document.querySelectorAll(".changeset-card").length})')});
const started=performance.now();
try{
 let target;const until=Date.now()+120000;while(Date.now()<until&&!exited){try{target=(await(await fetch('http://127.0.0.1:'+port+'/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,stderr);
 socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});socket.addEventListener('message',e=>{const v=JSON.parse(e.data),p=pending.get(v.id);if(p){clearTimeout(p.timer);pending.delete(v.id);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});
 const protocol=await(await fetch('http://127.0.0.1:'+port+'/json/protocol')).json();write(join(out,'cdp-protocol.json'),protocol);for(const[domain,name]of [['Runtime','getHeapUsage'],['Memory','getDOMCounters']])assert(protocol.domains.find(d=>d.domain===domain)?.commands.some(c=>c.name===name));
 await wait('!!document.querySelector(".main-menu")');assert.deepEqual(await js('[innerWidth,innerHeight]'),profile.contentSize);assert(await js('(()=>{const b=document.querySelector(\'.activity-bar button[aria-label="源代码管理"]\');b?.click();return !!b;})()'));
 const proposalAction=await action({kind:'propose',input:{summary:'Neutral large-history repeated review',operations:[r17Operations(root,'mixed',0)[7]]}}),proposal=proposalAction.timing.reply.value;
 assert.equal(proposal.status,'awaitingApproval');assert.equal(proposal.approval,null);assert.equal(proposal.files.length,1);assert.deepEqual(files(),initial);
 const phase=journalRows(join(out,'phases.jsonl')).find(r=>r.kind==='end'&&r.command==='change.propose');verifyPhaseEnd(phase);assert.equal(phase.proposalId,proposal.id);result.proposal=proposal;result.proposalAction=proposalAction;
 const storedPath=join(root,'.aigame/local/changes',proposal.id.replace(':','_')+'.json'),storedHash=hashFile(storedPath);result.storedProposal={path:storedPath,sha256:storedHash};
 const card='.changeset-card[data-change-id="'+proposal.id+'"]',confirm='.complete-change-review [data-review-action="confirm"]',approve='.complete-change-review [data-review-action="approve"]';
 assert(await js('!!window.r17DiffOwnerProbe'));
 result.weakObserverInitial=await js('('+installReviewWeakOwners.toString()+')()');
 result.snapshots.push(await snapshot(-1));
 for(let cycle=0;cycle<profile.cycles;cycle++){
  assert(performance.now()-started<profile.limits.cellSeconds*1000,'Cell deadline');const row={cycle,status:'STARTED',actions:[]};appendFileSync(join(out,'starts.jsonl'),JSON.stringify({cycle})+'\n');
  row.actions.push(await action({kind:'metadata',button:card+' [data-change-action="complete-review"]'}));row.metadataOwners=await js('window.r17ReviewWeakOwners.capture('+cycle+',"metadata")');row.metadataRegistryOwners=await js('window.r17DiffOwnerProbe.capture('+cycle+',"metadata")');assert.equal(row.metadataRegistryOwners.counts.diffs.length,1);assert.equal(row.metadataRegistryOwners.counts.containers.length,1);assert(await js('document.querySelector('+JSON.stringify(approve)+').disabled'));
  row.actions.push(await action({kind:'metadata-confirm',button:confirm}));assert(await js('document.querySelector('+JSON.stringify(approve)+').disabled'));
  row.actions.push(await action({kind:'file',button:'.complete-review-body nav button[title='+JSON.stringify(proposal.files[0].path)+']'}));row.fileOwners=await js('window.r17ReviewWeakOwners.capture('+cycle+',"file")');row.fileRegistryOwners=await js('window.r17DiffOwnerProbe.capture('+cycle+',"file")');assert.equal(row.fileRegistryOwners.counts.diffs.length,1);assert.equal(row.fileRegistryOwners.counts.containers.length,1);assert(await js('document.querySelector('+JSON.stringify(approve)+').disabled'));
  row.actions.push(await action({kind:'file-confirm',button:confirm}));assert(await js('!document.querySelector('+JSON.stringify(approve)+').disabled'));
  row.cancel=await js('(async()=>{const start=performance.now();const b=document.querySelector(\'.complete-change-review button[aria-label="取消完整审阅"]\');if(!b||b.disabled)throw Error("Cancel unavailable");b.click();return{start,clicked:true};})()');
  await wait('!document.querySelector(".complete-change-review")&&!!document.querySelector('+JSON.stringify(card+' [data-change-action="complete-review"]')+')');
  row.afterClose=await js('({time:performance.now(),cards:document.querySelectorAll(".changeset-card").length,dialogs:document.querySelectorAll(".complete-change-review").length,editors:document.querySelectorAll(".monaco-editor").length})');
  row.registryAfterClose=await js('window.r17DiffOwnerProbe.counts()');assert.deepEqual(row.registryAfterClose,{diffs:[],containers:[]});
  assert.equal(row.afterClose.cards,profile.priorHistory+1);assert.equal(row.afterClose.dialogs,0);assert.equal(row.afterClose.editors,result.snapshots[0].editorRoots);assert.deepEqual(files(),initial);assert.equal(hashFile(storedPath),storedHash);row.status='PASS';
  result.cycles.push(row);appendFileSync(join(out,'cycles.jsonl'),JSON.stringify(row)+'\n');write(join(out,'checkpoint.json'),{mode,status:'RUNNING',completed:result.cycles.length,total:profile.cycles,lastCycle:cycle});
  if((cycle+1)%profile.snapshotEveryCycles===0)result.snapshots.push(await snapshot(cycle));
 }
 assert(!existsSync(join(out,'observer-error.json')));assert.equal(result.cycles.length,profile.cycles);assert.equal(hashFile(storedPath),storedHash);assert.deepEqual(files(),initial);assert.equal(readJson(storedPath).approval,null);
 for(const[p,h]of Object.entries(retained))assert.equal(hashFile(join(root,p)),h,p);result.retainedHistoryUnchanged=true;
 assert(readFileSync(join(root,'.aigame/audit.jsonl')).subarray(0,priorAudit.length).equals(priorAudit));
 const audit=readFileSync(join(root,'.aigame/audit.jsonl')).subarray(priorAudit.length).toString('utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));assert.equal(audit.filter(e=>e.action==='changeset.propose'&&e.changeId===proposal.id&&e.status==='ok').length,1);assert(!audit.some(e=>e.action==='changeset.approve'||e.action==='changeset.apply'));result.noApprovalOrApply=true;result.sourceUnchanged=true;
 writeFileSync(join(out,'completed.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));result.status='COLLECTED_REVIEW_WEAK_OWNERS';
}catch(error){result.status='FAIL';result.error=String(error.stack??error);}
finally{
 if(socket&&!exited)try{result.projectClose=await js('window.aiGameStudio.projects.close()');assert(result.projectClose.ok);const closeReply=js('void window.aiGameStudio.window.close();true').then(()=>({acknowledged:true}),error=>({acknowledged:false,error:String(error)}));result.windowClose=await Promise.race([closeReply,closed.then(exit=>({exitBeforeAcknowledgement:exit}))]);if(result.windowClose.acknowledged===false&&!exited){result.cleanupError=result.windowClose.error;result.status='FAIL';}}catch(error){result.cleanupError=String(error);result.status='FAIL';}
 let forced=false;const timer=setTimeout(()=>{forced=true;child.kill();},15000);result.applicationExit=await closed;clearTimeout(timer);result.forcedCleanup=forced;if(forced||result.applicationExit.code!==0)result.status='FAIL';
 for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket?.close();child.stdout.destroy();child.stderr.destroy();writeFileSync(join(out,'stdout.txt'),stdout);writeFileSync(join(out,'stderr.txt'),stderr);
 result.remoteHandles=remoteHandles;if(remoteHandles.returnedObjectIds.length)result.status='FAIL';
 result.elapsedMs=performance.now()-started;result.changedInputs=Object.entries(bindings).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);if(result.changedInputs.length)result.status='FAIL';result.artifacts=Object.fromEntries(walk(out).filter(p=>resolve(p)!==resolve(out,'result.json')).map(p=>[p,hashFile(p)]));write(join(out,'result.json'),result);console.log(JSON.stringify({out,status:result.status,cycles:result.cycles.length,error:result.error,cleanupError:result.cleanupError}));process.exitCode=result.status==='COLLECTED_REVIEW_WEAK_OWNERS'?0:1;
}

