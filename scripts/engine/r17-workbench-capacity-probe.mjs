import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { app,ipcMain } from 'electron';
import { cpus,platform,release,arch } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
const config=JSON.parse(readFileSync(process.argv[2],'utf8')),{out,root,appRoot}=config;
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=out+'/compute';delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const sha=value=>createHash('sha256').update(value).digest('hex');
let win,started=false,_latestSession;
const cases=[],errors=[],reads=[],timings=[],samples=[];
const profile=config.profile;
const loop=monitorEventLoopDelay({resolution:20});loop.enable();
function sample(stage){if(samples.length>=profile.limits.rawSamplesMax)throw Error('observer sample capacity exceeded');samples.push({atMs:performance.now(),stage,cpu:process.cpuUsage(),memory:process.memoryUsage(),resources:process.resourceUsage(),processes:app.getAppMetrics()});}
let sampling;

const ordinary=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,handler)=>ordinary(channel,async(event,...args)=>{
  const start=performance.now();const result=await handler(event,...args);
  if(channel.startsWith('studio:changeset:')){timings.push({channel,action:channel.endsWith('review-action')?args[0]:null,ms:performance.now()-start,ok:result.ok,error:result.error?.code});sample(channel);}
  if(channel==='studio:changeset:review-action'&&result.ok){
    if(args[0]==='page')_latestSession=result.value;
    if(args[0]==='readFile')reads.push({path:result.value.path,kind:result.value.kind,sides:Object.fromEntries(['before','after'].map(side=>{const v=result.value.value[side];return [side,{hash:v.fileHash,actual:result.value.kind==='text'?v.text===null?null:sha(v.text):v.bytes===null?null:sha(v.bytes),geometry:result.value.model?.[side].model?{parts:result.value.model[side].model.draw.geometry.meshes.length,triangles:result.value.model[side].model.draw.geometry.triangleCount}:null}];}))});
  }
  return result;
});
const js=code=>win.webContents.executeJavaScript(code),q=JSON.stringify;
const api='window.aiGameStudio.workspace.changeSets';
async function wait(code){const until=Date.now()+profile.limits.perWaitWatchdogMs;while(Date.now()<until){if(await js(`Boolean(${code})`))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+code+'; '+await js("document.querySelector('.complete-change-review')?.innerText??document.body.innerText.slice(-1000)"));}
async function check(id,run){try{cases.push({id,status:'PASS',details:await run()});}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});}}
async function call(method,args){const result=await js(`${api}.${method}(${args.map(q).join(',')})`);assert(result.ok,JSON.stringify(result));return result.value;}
async function request(p){await js(`(()=>{window.__reviewOutcome=null;void ${api}.requestApproval(${q(p.id)}).then(value=>window.__reviewOutcome=value);})()`);await wait("document.querySelector('.complete-change-review[open]')");await wait("document.querySelector('.complete-change-review [data-review-action=confirm]')?.disabled===false");}
async function click(selector){await js(`document.querySelector(${q(selector)}).click()`);}
const confirm='.complete-change-review [data-review-action=confirm]',approve='.complete-change-review [data-review-action=approve]';
async function review(p,name){
  await request(p);assert.equal(await js(`document.querySelector(${q(approve)}).disabled`),true);
  await click(confirm);
  for(const file of p.files){
    await click(`.complete-review-body nav button[title=${q(file.path)}]`);
    if(/\.(wav|mp3|ogg)$/iu.test(file.path)){
      await wait("document.querySelector('.complete-change-review audio')?.duration>0");
      assert(await js("Array.from(document.querySelectorAll('.complete-change-review audio')).every(a=>a.paused)"));
      await js("document.querySelectorAll('.complete-change-review [data-action=play]').forEach(button=>button.click())");
    }
    await wait(`document.querySelector(${q(confirm)})?.disabled===false`);
    const read=reads.at(-1);assert.equal(read.path,file.path);for(const side of ['before','after']){assert.equal(read.sides[side].hash,file[side+'Hash']);assert.equal(read.sides[side].actual,file[side+'Hash']);}
    if(file.path.endsWith('.glb'))assert(await js("Array.from(document.querySelectorAll('.complete-change-review [data-model-state]')).every(v=>v.dataset.modelState==='ready')"));
    if(name && (read.kind==='resource'||file===p.files[0])){await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');writeFileSync(out+'/'+name+'.png',(await win.webContents.capturePage()).toPNG());}
    await click(confirm);
    await wait(`document.querySelector(${q(confirm)})?.textContent==='已确认'`);
  }
  await wait(`document.querySelector(${q(approve)})?.disabled===false`);await click(approve);
  await wait('window.__reviewOutcome');const result=await js('window.__reviewOutcome');assert(result.ok,JSON.stringify(result));assert.equal(result.value.status,'approved');
  await wait("!document.querySelector('.complete-change-review')");return result.value;
}
async function probe(){if(started)return;started=true;
try{
 await wait("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");win.setContentSize(1440,920);win.webContents.setZoomFactor(1);
 sampling=setInterval(()=>{try{sample('interval');}catch(error){errors.push(String(error));clearInterval(sampling);}},50);sample('start');
 for(const spec of profile.scenarios)await check(spec.id,async()=>{
  const start=performance.now(),operations=Array.from({length:spec.files},(_,i)=>({command:'project.file.create',input:{path:`capacity-${spec.id}-${i}.txt`,content:String.fromCharCode(97+i).repeat(spec.bytesPerFile)}}));
  const proposedAt=performance.now(),p=await call('propose',[{summary:spec.id,operations}]),proposalMs=performance.now()-proposedAt;
  assert.equal(p.reviewProtocol,'changeset-review/2');assert.equal(p.files.length,spec.files);assert(proposalMs<=profile.limits.ordinaryColdProposalMs,`proposal deadline exceeded: ${proposalMs}`);
  await review(p,spec.id);const applied=await call('apply',[p.id]);assert.equal(applied.status,'applied');
  for(const operation of operations){const bytes=readFileSync(root+'/'+operation.input.path);assert.equal(bytes.length,spec.bytesPerFile);assert.equal(sha(bytes),sha(operation.input.content));}
  const inverse=await call('proposeRollback',[{id:p.id,expectedProposalHash:applied.proposalHash,summary:'Restore '+spec.id}]);assert.equal(inverse.files.length,spec.files);
  await review(inverse);assert.equal((await call('apply',[inverse.id])).status,'applied');
  for(const operation of operations)assert.throws(()=>readFileSync(root+'/'+operation.input.path),{code:'ENOENT'});
  sample('completed:'+spec.id);return {files:spec.files,bytesPerFile:spec.bytesPerFile,proposalMs,totalJourneyMs:performance.now()-start,appliedAndInverseRestored:true};
 });
}catch(error){errors.push(String(error.stack??error));}
finally{
 clearInterval(sampling);sample('final');loop.disable();
 writeFileSync(out+'/samples.json',JSON.stringify({samples,timings,eventLoop:{unit:'nanoseconds',min:loop.min,max:loop.max,mean:loop.mean,p95:loop.percentile(95),p99:loop.percentile(99)},machine:{platform:platform(),release:release(),arch:arch(),cpus:cpus().map(({model,speed})=>({model,speed}))},versions:process.versions},null,2));
 writeFileSync(out+'/ui-result.json',JSON.stringify({status:errors.length||cases.some(c=>c.status!=='PASS')?'FAIL':'PASS',cases,errors,reads,versions:process.versions,qualification:'NOT_RUN'},null,2));
 writeFileSync(out+'/dom.txt',await js('document.body.innerText'));win.destroy();app.exit(errors.length||cases.some(c=>c.status!=='PASS')?1:0);
}}
app.on('browser-window-created',(_event,window)=>{if(win)return;win=window;win.webContents.once('did-finish-load',()=>{win.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
