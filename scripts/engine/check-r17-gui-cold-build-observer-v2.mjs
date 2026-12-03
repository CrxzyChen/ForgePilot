import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,statfsSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {authoringRendererTimingV2} from './r17-authoring-renderer-timing-v2.mjs';
import {buildRendererTiming} from './r17-build-renderer-timing.mjs';
import {referenceMachine} from './reference-machine.ts';
import {hashFile,readJson} from './evidence.ts';
import {WORKSPACE_FINGERPRINT_EXCLUDED} from '../../studio/workspace/workspace-fingerprint.ts';

// Require the planned authoring pair to finish first; do not compete with it.
assert(process.argv[2],'Pass independently verified completed authoring capture pair');
const prerequisitePath=resolve(process.argv[2]),prerequisite=readJson(prerequisitePath);
assert.equal(prerequisite.status,'SCOPED_CAPTURE_PAIR_COLLECTION_VERIFIED');
assert.equal(prerequisite.coverage.cells,18);assert.equal(prerequisite.coverage.verifiedUndos,15552);assert.equal(prerequisite.coverage.requiredSkips,0);
for(const item of[...['matrix','profile','contract','verifier'].map(k=>prerequisite[k]),...prerequisite.sourceOracles])assert.equal(hashFile(item.path),item.sha256,item.path);
const paired=readJson(prerequisite.matrix.path);assert.equal(paired.status,'COLLECTED_CAPTURE_PAIR_FULL_REQUIRES_REVIEW');assert.deepEqual(paired.changedInputs,[]);
for(const[p,h]of Object.entries(paired.bindings))assert.equal(hashFile(p),h,p);
const profilePath='docs/testing/R17-GUI-COLD-BUILD-OBSERVER-v2.json',profile=readJson(profilePath),prepared=readJson(profile.prepared),fixture=readJson(profile.fixture);
assert.equal(paired.identity,'r17-workbench-capture-cost-pair/2');assert.equal(paired.mode,'FULL_PER_SLOT_PAIR');
assert.equal(prerequisite.coverage.forward,15552);assert.equal(prerequisite.coverage.actions,108864);assert.equal(prerequisite.coverage.fullCaptureCells,9);assert.equal(prerequisite.coverage.commonOnlyCells,9);
assert.deepEqual(prerequisite.profile,{path:resolve(profile.prerequisitePair),sha256:hashFile(profile.prerequisitePair)});
assert.deepEqual(paired.prerequisite.productRevision,profile.productRevision);assert.equal(hashFile(profile.productRevision.path),profile.productRevision.sha256);
const revision=readJson(profile.productRevision.path);assert.equal(revision.status,'SCOPED_CURRENT_PRODUCT_REVISION_VERIFIED');
assert.deepEqual(revision.prepared,{path:resolve(profile.prepared),sha256:hashFile(profile.prepared)});
const pairObserver=readJson(prerequisite.contract.path);assert.equal(resolve(pairObserver.prepared),resolve(profile.prepared));
const bindings={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const inputs=[process.argv[1],prerequisitePath,prerequisite.matrix.path,profilePath,profile.prepared,profile.fixture,profile.policy,'scripts/engine/r17-build-observer-main-v2.mjs','scripts/engine/r17-build-delivery-preload.cjs','scripts/engine/r17-build-renderer-timing.mjs','scripts/engine/r17-authoring-renderer-timing-v2.mjs','scripts/engine/reference-machine.ts','scripts/engine/evidence.ts','studio/workspace/workspace-fingerprint.ts',process.execPath,prepared.runtimeExecutable];
inputs.push(profile.prerequisitePair,profile.productRevision.path);
for(const p of inputs)bindings[p]=hashFile(p);
const base=resolve('artifacts/engine-functional/r17-gui-cold-build-observer');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'pilot-'));
const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const sources={};for(const p of inputs.filter(p=>/\.(?:json|mjs|cjs|ts)$/u.test(p))){const target=join(out,'sources',relative(process.cwd(),resolve(p)));mkdirSync(dirname(target),{recursive:true});copyFileSync(p,target);sources[p]={path:target,sha256:hashFile(target)};}
const matrix={identity:profile.identity,status:'RUNNING',mode:'SIX_FRESH_GUI_BUILD_PILOT',profile:{path:resolve(profilePath),sha256:hashFile(profilePath)},prerequisite:{path:prerequisitePath,sha256:hashFile(prerequisitePath)},bindings,sources,hardware:referenceMachine(),versions:{node:process.versions,electron:readJson('node_modules/electron/package.json').version},cells:[],qualification:'NOT_RUN',formalAdmission:false};
write(join(out,'result.json'),matrix);console.log(JSON.stringify({pilot:out}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const files=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;assert(!e.isSymbolicLink(),'Source contains a link');const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
const allFiles=root=>readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const n=server.address().port;await new Promise(r=>server.close(r));return n;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data),p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},profile.limits.observerTimeoutMs+10000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}
try{for(const preset of profile.presets)for(const buildProfile of profile.profiles){
 if(matrix.status!=='RUNNING')break;
 if(existsSync(join(out,'stop-request.json'))){matrix.status='INTERRUPTED';break;}
 const disk=statfsSync(base);assert(disk.bavail*disk.bsize>=1073741824,'Need1GiB free before private build');
 const id=preset+'-'+buildProfile,folder=join(out,id),root=join(folder,'project'),seed=fixture.presets.find(p=>p.preset===preset);mkdirSync(folder);
 for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);}
 const initial=files(root);assert.deepEqual(initial,seed.sourceHashes);assert(!existsSync(join(root,'out'))&&!existsSync(join(root,'.aigame/local/builds')));
 const jobPath=join(folder,'job.json');write(jobPath,{folder,root,appRoot:prepared.applicationRoot,observerContract:resolve(profilePath)});
 const debugPort=await port(),env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
 const launchStartedMs=performance.now(),launchUnixMs=Date.now(),command=[resolve('scripts/engine/r17-build-observer-main-v2.mjs'),jobPath,'--remote-debugging-port='+debugPort];
 const child=spawn(prepared.runtimeExecutable,command,{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp,forcedCleanup=false;
 const closed=new Promise(r=>{child.once('error',error=>{exited=true;r({spawnError:String(error)});});child.once('exit',(code,signal)=>{exited=true;r({code,signal});});});
 child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);});
 const row={id,preset,buildProfile,status:'RUNNING',initial,mainPid:child.pid,launchUnixMs,launchStartedMs,command:[prepared.runtimeExecutable,...command],qualification:'NOT_RUN',formalAdmission:false};const flush=()=>write(join(folder,'checkpoint.json'),row);flush();
 async function js(expression){const r=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
 async function wait(expression){const deadline=Date.now()+profile.limits.startupTimeoutMs;while(Date.now()<deadline&&!exited){if(await js(expression))return;await delay(50);}throw Error('GUI readiness failed '+expression);}
 try{
  let target;const deadline=Date.now()+profile.limits.startupTimeoutMs;while(Date.now()<deadline&&!exited){try{target=(await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'Private renderer unavailable '+stderr);cdp=await connect(target.webSocketDebuggerUrl);await wait(`!!document.querySelector('.main-menu')`);
  row.viewport=await js('({width:innerWidth,height:innerHeight,devicePixelRatio})');assert.deepEqual([row.viewport.width,row.viewport.height],profile.limits.contentSize);
  row.deliveryBefore=await js('window.r17BuildDeliveryObserver?.snapshot()');assert(row.deliveryBefore&&!row.deliveryBefore.observerError);assert.equal(row.deliveryBefore.sequence,0);
  assert(await js(`(()=>{const b=document.querySelector('.activity-bar button[aria-label="构建"]');if(!b||b.disabled)return false;b.click();return true;})()`));await wait(`!!document.querySelector('.side-tool button')`);
  row.timing=await js(`(${buildRendererTiming.toString()})(${JSON.stringify({profile:buildProfile,timeoutMs:profile.limits.observerTimeoutMs})},${authoringRendererTimingV2.toString()})`);row.launchToSampledResultMs=performance.now()-launchStartedMs;
  const t=row.timing;assert.equal(t.visibility,'visible');assert(t.startedMs<=t.receipt.startedMs&&t.receipt.startedMs<=t.receipt.receivedMs&&t.receipt.receivedMs<=t.settledMs&&t.settledMs<=t.firstAnimationFrameMs&&t.firstAnimationFrameMs<=t.secondAnimationFrameMs);assert(t.buttonGeometry.fullyVisible&&t.buttonGeometry.hit&&t.resultGeometry.fullyVisible&&t.resultGeometry.hit);
  row.report=t.report;assert(row.report.ok);assert.equal(row.report.profile,buildProfile);assert.equal(row.report.kind,'ai-game-kernel/game-build');assert.deepEqual(JSON.parse(t.receipt.replyJson),{ok:true,value:row.report});
  assert.deepEqual(readJson(join(root,'.aigame/local/builds',buildProfile+'.json')),row.report);assert.deepEqual(files(root),initial);
  const output=resolve(row.report.outputDirectory);assert(output.startsWith(resolve(root,'out')+sep));assert.equal(resolve(row.report.zipPath),output+'.zip');assert.equal(hashFile(row.report.zipPath),row.report.zipSha256);
  const payload={};for(const p of allFiles(output)){const name=relative(output,p).replaceAll('\\','/');payload[name]=hashFile(p);}
  row.packageFiles={...payload};assert.equal(Object.keys(payload).length,row.report.fileCount);const manifest=readJson(join(output,'BUILD-MANIFEST.json'));
  assert.deepEqual(manifest,{...row.report,outputDirectory:'.',zipPath:row.report.packageName+'.zip',zipSha256:null});delete payload['BUILD-MANIFEST.json'];assert.deepEqual(payload,row.report.files);
  assert(!Object.keys(payload).some(p=>/\.(?:ts|js|mjs|cjs)$/iu.test(p)||/(?:AGENTS|\.aigame|\.ai[/]|node_modules|electron)/iu.test(p)));
  row.buildDeadlineExceeded=t.secondAnimationFrameMs-t.startedMs>profile.limits.buildDeadlineMs;row.launchDeadlineExceeded=row.launchToSampledResultMs>profile.limits.buildDeadlineMs;
  writeFileSync(join(folder,'visible-report.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));
  row.deliveryAfter=await js('window.r17BuildDeliveryObserver.snapshot()');assert.equal(row.deliveryAfter.sequence,1);assert(!row.deliveryAfter.observerError);assert(!existsSync(join(folder,'observer-error.json')));row.finalSource=files(root);assert.deepEqual(row.finalSource,initial);row.status='PASS';
 }catch(error){row.status='FAIL';row.error=String(error.stack??error);if(cdp)try{writeFileSync(join(folder,'failure.png'),Buffer.from((await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64'));}catch{}}
 finally{
  if(cdp&&!exited)try{row.projectClose=await js('window.aiGameStudio.projects.close()');assert(row.projectClose.ok);await js('void window.aiGameStudio.window.close();true');}catch(error){row.status='FAIL';row.cleanupError=String(error);}
  const timer=setTimeout(()=>{forcedCleanup=true;child.kill();},15000);row.applicationExit=await Promise.race([closed,delay(20000).then(()=>({cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();row.forcedCleanup=forcedCleanup;row.exitUnixMs=Date.now();row.exitMonotonicMs=performance.now();
  if(forcedCleanup||row.applicationExit.code!==0||!row.projectClose?.ok)row.status='FAIL';
  try{row.observerClose=readJson(join(folder,'observer-close.json'));assert.equal(row.observerClose.status,'CLOSED');const events=readFileSync(join(folder,'renderer-delivery.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.deepEqual(events.map(e=>e.kind),['ready','start','end']);assert.equal(events[2].replyJson,row.timing.receipt.replyJson);assert.equal(row.observerClose.deliveryBytes,Buffer.byteLength(readFileSync(join(folder,'renderer-delivery.jsonl'))));}catch(error){row.status='FAIL';row.deliveryError=String(error.stack??error);}
  writeFileSync(join(folder,'stdout.txt'),stdout);writeFileSync(join(folder,'stderr.txt'),stderr);flush();write(join(folder,'result.json'),row);
 }
 matrix.cells.push({id,preset,buildProfile,status:row.status,result:join(folder,'result.json'),sha256:hashFile(join(folder,'result.json')),error:row.error});write(join(out,'result.json'),matrix);console.log(JSON.stringify({id,status:row.status,error:row.error}));if(row.status!=='PASS')matrix.status='FAIL';
}}catch(error){matrix.status='FAIL';matrix.coordinatorError=String(error.stack??error);}
if(matrix.status==='RUNNING')matrix.status='COLLECTED_SIX_GUI_COLD_BUILD_SESSIONS_REQUIRES_REVIEW';
matrix.changedInputs=Object.entries(bindings).filter(([p,h])=>!existsSync(p)||hashFile(p)!==h).map(([p])=>p);if(matrix.changedInputs.length)matrix.status='FAIL';
matrix.artifacts=Object.fromEntries(allFiles(out).filter(p=>resolve(p)!==resolve(join(out,'result.json'))).map(p=>[p,hashFile(p)]));write(join(out,'result.json'),matrix);console.log(JSON.stringify({matrix:join(out,'result.json'),status:matrix.status}));process.exitCode=matrix.status==='COLLECTED_SIX_GUI_COLD_BUILD_SESSIONS_REQUIRES_REVIEW'?0:1;
