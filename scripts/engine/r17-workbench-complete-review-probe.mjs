import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdirSync,rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { app,ipcMain } from 'electron';
const config=JSON.parse(readFileSync(process.argv[2],'utf8')),{out,root,appRoot}=config;
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=out+'/compute';delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const sha=value=>createHash('sha256').update(value).digest('hex');
let win,started=false,latestSession;
const cases=[],errors=[],reads=[];
const ordinary=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,handler)=>ordinary(channel,async(event,...args)=>{
  const result=await handler(event,...args);
  if(channel==='studio:changeset:review-action'&&result.ok){
    if(args[0]==='page')latestSession=result.value;
    if(args[0]==='readFile')reads.push({path:result.value.path,kind:result.value.kind,sides:Object.fromEntries(['before','after'].map(side=>{const v=result.value.value[side];return [side,{hash:v.fileHash,actual:result.value.kind==='text'?v.text===null?null:sha(v.text):v.bytes===null?null:sha(v.bytes),geometry:result.value.model?.[side].model?{parts:result.value.model[side].model.draw.geometry.meshes.length,triangles:result.value.model[side].model.draw.geometry.triangleCount}:null}];}))});
  }
  return result;
});
const js=code=>win.webContents.executeJavaScript(code),q=JSON.stringify;
const api='window.aiGameStudio.workspace.changeSets';
async function wait(code){const until=Date.now()+30000;while(Date.now()<until){if(await js(`Boolean(${code})`))return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+code+'; '+await js("document.querySelector('.complete-change-review')?.innerText??document.body.innerText.slice(-1000)"));}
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
async function applyAndRestore(p,name){await review(p,name);const applied=await call('apply',[p.id]);assert.equal(applied.status,'applied');const inverse=await call('proposeRollback',[{id:p.id,expectedProposalHash:applied.proposalHash,summary:'Restore complete review fixture'}]);await review(inverse);assert.equal((await call('apply',[inverse.id])).status,'applied');return {files:p.files.length,protocol:p.reviewProtocol,inverseFiles:inverse.files.length};}
async function probe(){if(started)return;started=true;
try{
  await wait("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");
  const proposal=await call('propose',[{summary:'Two complete large files',operations:['complete-a.txt','complete-b.txt'].map((path,index)=>({command:'project.file.create',input:{path,content:(index?'b':'a').repeat(140000)}}))}]);
  await check('ordinary-v2-admission-and-unreviewed-approval-rejection',async()=>{assert.equal(proposal.reviewProtocol,'changeset-review/2');assert.equal(proposal.files.length,2);const result=await js(`${api}.approve(${q(proposal.id)})`);assert.equal(result.ok,false);assert.equal(result.error.code,'CHANGESET_REVIEW_REQUIRED');return {ordinaryV2:true,unreviewedApprovalRejected:true};});
  await check('common-dialog-partial-review-cancel',async()=>{await request(proposal);const result=await js(`${api}.review.complete(${q({session:latestSession.session,snapshotHash:latestSession.snapshotHash})})`);assert.equal(result.ok,false);assert.equal(result.error.code,'CHANGESET_REVIEW_INCOMPLETE');await click('.complete-change-review button[aria-label="取消完整审阅"]');await wait('window.__reviewOutcome');assert.equal((await js('window.__reviewOutcome')).error.code,'CHANGESET_REVIEW_CANCELLED');assert.equal((await call('list',[])).find(p=>p.id===proposal.id).status,'awaitingApproval');return {partialBlocked:true,cancelDoesNotApprove:true};});
  await check('dialog-layout-narrow-and-150-percent',async()=>{
    await request(proposal);const observed=[];
    for(const zoom of [1,1.5]){win.setContentSize(zoom===1?960:1440,zoom===1?720:1080);win.webContents.setZoomFactor(zoom);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const geometry=await js("(()=>{const d=document.querySelector('.complete-change-review'),r=d.getBoundingClientRect(),f=d.querySelector('footer').getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,viewport:[innerWidth,innerHeight],scroll:d.scrollWidth,client:d.clientWidth,footerBottom:f.bottom};})()");assert(geometry.x>=0&&geometry.y>=0&&geometry.right<=geometry.viewport[0]&&geometry.bottom<=geometry.viewport[1]);assert(geometry.scroll<=geometry.client+1);assert(geometry.footerBottom<=geometry.bottom);observed.push({zoom,geometry});writeFileSync(out+'/complete-layout-'+zoom+'.png',(await win.webContents.capturePage()).toPNG());}
    win.webContents.setZoomFactor(1);win.setContentSize(1440,920);await click('.complete-change-review button[aria-label="取消完整审阅"]');await wait('window.__reviewOutcome');return observed;
  });
  await check('renderer-reload-retires-pending-review',async()=>{
    await request(proposal);const old=latestSession;await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.reload();});await wait("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");
    assert.equal(await js("Boolean(document.querySelector('.complete-change-review'))"),false);const stale=await js(`${api}.review.complete(${q({session:old.session,snapshotHash:old.snapshotHash})})`);assert.equal(stale.ok,false);assert.equal(stale.error.code,'CHANGESET_REVIEW_UNKNOWN');assert.equal((await call('list',[])).find(p=>p.id===proposal.id).approval,null);return {pendingApprovalDiscarded:true,oldSessionRejected:true};
  });
  await check('caller-request-cancellation-closes-common-review',async()=>{
    await js(`(()=>{window.__reviewOutcome=null;void ${api}.requestApproval(${q(proposal.id)},undefined,'complete-cancel').then(value=>window.__reviewOutcome=value);})()`);
    await wait("document.querySelector('.complete-change-review[open]')");
    const canceled=await js("window.aiGameStudio.workspace.cancelModelImportPreview('complete-cancel')");assert.equal(canceled.ok,true);assert.equal(canceled.value,true);
    await wait('window.__reviewOutcome');assert.equal((await js('window.__reviewOutcome')).error.code,'CHANGESET_REVIEW_CANCELLED');await wait("!document.querySelector('.complete-change-review')");assert.equal((await call('list',[])).find(p=>p.id===proposal.id).approval,null);return {requestCanceled:true,dialogClosed:true,approvalUnchanged:true};
  });
  await check('legacy-caller-retains-request-admission-and-direct-approval',async()=>{
    const legacy=(await call('list',[])).find(p=>p.id===config.legacy.id);assert.equal(legacy.proposalHash,config.legacy.proposalHash);assert.equal(legacy.reviewProtocol,undefined);assert.equal(legacy.status,'awaitingApproval');
    const invalid=await js(`${api}.requestApproval(${q(legacy.id)},undefined,'invalid request id')`);assert.equal(invalid.ok,false);assert.equal(invalid.error.code,'MODEL_IMPORT_PREVIEW_REQUEST');assert.equal((await call('list',[])).find(p=>p.id===legacy.id).approval,null);
    const approved=await call('requestApproval',[legacy.id,legacy.operations.map(op=>op.id),'valid-legacy-request']);assert.equal(approved.status,'approved');assert.equal(approved.reviewProtocol,undefined);assert.equal(await js("Boolean(document.querySelector('.complete-change-review'))"),false);return {legacyVersionUnchanged:true,invalidRequestRejectedBeforeApproval:true,legacyDirectApprovalPreserved:true};
  });
  await check('two-medium-files-complete-ui-apply-inverse',()=>applyAndRestore(proposal,'complete-text'));
  const specs=[
    {id:'combined-before-after',before:'a'.repeat(133120),operations:[{command:'project.file.write',input:{path:'complete-existing.txt',content:'b'.repeat(133120),baseHash:sha('a'.repeat(133120))}}]},
    {id:'json-escaped-text',operations:[{command:'project.file.create',input:{path:'complete-escaped.txt',content:'\t'.repeat(140000)}}]},
    {id:'sixteen-small-files',operations:Array.from({length:16},(_,i)=>({command:'project.file.create',input:{path:`complete-small-${i}.txt`,content:'x'.repeat(20480)}}))},
  ];
  for(const spec of specs)await check(spec.id+'-complete-ui-apply-inverse',async()=>{if(spec.before)writeFileSync(root+'/complete-existing.txt',spec.before);try{const p=await call('propose',[{summary:spec.id,operations:spec.operations}]);const result=await applyAndRestore(p);if(spec.before)assert.equal(readFileSync(root+'/complete-existing.txt','utf8'),spec.before);return result;}finally{if(spec.before)rmSync(root+'/complete-existing.txt');}});
  for(const spec of [...config.prepared,...config.extraFormats].filter(p=>p.side==='after'&&['image','audio','model'].includes(p.kind))){await check('complete-native-'+spec.name,async()=>{
    const existing=(await call('list',[])).find(p=>p.id===spec.id);assert(existing);
    const operations=existing.operations.map(({command,input,description})=>({command,input:{...input,sourcePath:root+'/.aigame/local/asset-candidates/'+spec.name,outputName:'complete-'+spec.name},description}));
    const p=await call('propose',[{summary:'Complete media '+spec.name,operations}]);assert(p.files.some(f=>f.path.endsWith('/complete-'+spec.name)));return applyAndRestore(p,'complete-'+spec.kind);
  });}
  await check('complete-textured-model-before-after-and-two-inverses',async()=>{
    const original=(await call('list',[])).find(p=>p.id===config.prepared.find(p=>p.kind==='model').id);
    const make=async(index)=>{const input={...original.operations[0].input,sourcePath:config.textured[index].path,expectedSha256:config.textured[index].hash,outputName:'complete-textured.glb'};return call('propose',[{summary:'Complete textured model '+index,operations:[{command:'asset.generated.import',input}]}]);};
    const before=await make(0);await review(before);const applied=await call('apply',[before.id]);
    const after=await make(1),file=after.files.find(f=>f.path.endsWith('complete-textured.glb'));assert.equal(file.beforeHash,config.textured[0].hash);assert.equal(file.afterHash,config.textured[1].hash);
    await applyAndRestore(after,'complete-textured');const inverse=await call('proposeRollback',[{id:before.id,expectedProposalHash:applied.proposalHash,summary:'Restore before textured model'}]);await review(inverse);await call('apply',[inverse.id]);
    return {beforeHash:file.beforeHash,afterHash:file.afterHash,actualBeforeAfterModelFrames:true,twoAddressedInverses:true};
  });
}catch(error){errors.push(String(error.stack??error));}
finally{writeFileSync(out+'/ui-result.json',JSON.stringify({status:errors.length||cases.some(c=>c.status!=='PASS')?'FAIL':'PASS',cases,errors,reads,versions:process.versions,qualification:'NOT_RUN'},null,2));writeFileSync(out+'/dom.txt',await js('document.body.innerText'));win.destroy();app.exit(errors.length||cases.some(c=>c.status!=='PASS')?1:0);}}
mkdirSync(out,{recursive:true});app.on('browser-window-created',(_event,window)=>{win=window;win.webContents.once('did-finish-load',()=>{win.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
