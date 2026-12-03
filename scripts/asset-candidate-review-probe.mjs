/** Real Electron UI probe for isolated, unselected candidate fixtures. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {app,ipcMain} from 'electron';
const config=JSON.parse(readFileSync(process.argv[2],'utf8')),{out,root,appRoot,mainEntry}=config;
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=out+'/compute';delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const cases=[],errors=[],network=[],ipc=[];let win,started=false,holdNext=false,held=[];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const safeHost=url=>{try{return new URL(String(url)).hostname;}catch{return 'invalid';}};
const remote=url=>/^https?:|^wss?:/i.test(String(url))&&!['localhost','127.0.0.1','::1','[::1]'].includes(safeHost(url));
const fetch=globalThis.fetch;globalThis.fetch=async(input,...args)=>{const url=typeof input==='string'||input instanceof URL?String(input):input.url;if(remote(url)){network.push({layer:'node-fetch',host:safeHost(url),blocked:true});throw Error('CANDIDATE_UI_GATE_REMOTE_NETWORK_BLOCKED');}return fetch(input,...args);};
app.on('web-contents-created',(_event,contents)=>{contents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(details,reply)=>{const blocked=remote(details.url);if(blocked)network.push({layer:'chromium',host:safeHost(details.url),blocked});reply({cancel:blocked});});});
const handle=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>handle(channel,async(event,...args)=>{
 if(channel!=='studio:asset-candidate:model-preview')return listener(event,...args);
 const input=args[0],record={requestId:input?.requestId,candidateId:input?.candidateId,expectedSha256:input?.expectedSha256,startedAt:Date.now(),held:holdNext};ipc.push(record);const hold=holdNext;holdNext=false;
 try{const result=await listener(event,...args);record.finishedAt=Date.now();record.ok=result?.ok;record.actualSha256=result?.value?.sha256;record.error=result?.error?.code??result?.error?.message;
  if(hold)await new Promise(resolve=>held.push({record,release:resolve}));record.deliveredAt=Date.now();return result;
 }catch(error){record.error=String(error);throw error;}
});
const js=code=>win.webContents.executeJavaScript(code);
async function wait(code,ms=30000){const end=Date.now()+ms;while(Date.now()<end){if(await js(`Boolean(${code})`))return;await sleep(40);}throw Error('Timed out: '+code);}
async function until(fn,ms=30000){const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await sleep(40);}throw Error('Timed out awaiting real main-process preview completion');}
async function check(id,run){try{const details=await run();cases.push({id,status:'PASS',details});console.log(JSON.stringify({id,status:'PASS'}));}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});console.log(JSON.stringify({id,status:'FAIL',error:String(error)}));}}
const dialog='.asset-candidate-review[aria-label="模型候选审阅"]';
const viewer=dialog+' .changeset-model-review';const canvas=viewer+' canvas';
const item=key=>{const result=config.items.find(i=>i.key===key);assert(result,key);return result;};
async function click(selector){await wait(`document.querySelector(${JSON.stringify(selector)})`);await js(`document.querySelector(${JSON.stringify(selector)}).click()`);}
async function open(key){const spec=item(key);await click(`button[data-action="review-model"][data-candidate-id="${spec.candidateId}"]`);await wait(`document.querySelector(${JSON.stringify(dialog)})`);return spec;}
async function ready(key){await wait(`document.querySelector(${JSON.stringify(viewer)})?.dataset.modelState==='ready'`);const spec=item(key);await wait(`document.querySelector(${JSON.stringify(dialog)})?.dataset.candidateId===${JSON.stringify(spec.candidateId)}`);assert(ipc.some(i=>i.candidateId===spec.candidateId&&i.actualSha256===spec.sha256&&i.ok));}
async function close(){if(await js(`!!document.querySelector(${JSON.stringify(dialog)})`))await click(dialog+' button[aria-label="关闭模型审阅"]');await wait(`!document.querySelector(${JSON.stringify(dialog)})`);}
async function frame(name){
 await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
 const rect=await js(`(()=>{const r=document.querySelector(${JSON.stringify(canvas)}).getBoundingClientRect();return{x:Math.ceil(r.x+2),y:Math.ceil(r.y+2),width:Math.floor(r.width-4),height:Math.floor(r.height-4)};})()`);
 assert(rect.width>80&&rect.height>80,JSON.stringify(rect));const zoom=win.webContents.getZoomFactor();
 const image=await win.webContents.capturePage(Object.fromEntries(Object.entries(rect).map(([k,v])=>[k,Math.round(v*zoom)]))),pixels=image.toBitmap();let different=0;const colors=new Set();
 for(let i=4;i<pixels.length;i+=4){if(Math.abs(pixels[i]-pixels[0])+Math.abs(pixels[i+1]-pixels[1])+Math.abs(pixels[i+2]-pixels[2])>30)different++;colors.add(`${pixels[i]},${pixels[i+1]},${pixels[i+2]}`);}
 const result={...image.getSize(),different,colors:colors.size,sha256:createHash('sha256').update(pixels).digest('hex')};writeFileSync(out+'/'+name+'.png',image.toPNG());assert(different>500&&colors.size>100,JSON.stringify(result));return result;
}
async function resources(){return js('({buffers:__candidateGL.buffers.size,textures:__candidateGL.textures.size,programs:__candidateGL.programs.size,bitmaps:__candidateGL.bitmaps.size,contexts:__candidateGL.contexts.size,liveContexts:[...__candidateGL.contexts].filter(c=>!c.isContextLost()).length,draws:__candidateGL.draws})');}
async function released(){await wait('__candidateGL.buffers.size===0&&__candidateGL.textures.size===0&&__candidateGL.programs.size===0&&__candidateGL.bitmaps.size===0&&[...__candidateGL.contexts].every(c=>c.isContextLost())');return resources();}
async function observe(){await js(`(()=>{
 const state={buffers:new Set(),textures:new Set(),programs:new Set(),bitmaps:new Set(),contexts:new Set(),draws:0};window.__candidateGL=state;
 for(const[create,remove,key]of[['createBuffer','deleteBuffer','buffers'],['createTexture','deleteTexture','textures'],['createProgram','deleteProgram','programs']]){const a=WebGL2RenderingContext.prototype[create],b=WebGL2RenderingContext.prototype[remove];WebGL2RenderingContext.prototype[create]=function(...args){const value=a.apply(this,args);if(this.canvas.closest('.asset-candidate-review')){state.contexts.add(this);if(value)state[key].add(value);}return value;};WebGL2RenderingContext.prototype[remove]=function(value){state[key].delete(value);return b.call(this,value);};}
 for(const name of ['drawArrays','drawElements']){const original=WebGL2RenderingContext.prototype[name];WebGL2RenderingContext.prototype[name]=function(...args){if(state.contexts.has(this))state.draws++;return original.apply(this,args);};}
 const bitmap=createImageBitmap,close=ImageBitmap.prototype.close;window.createImageBitmap=async(...args)=>{const value=await bitmap(...args);state.bitmaps.add(value);if(window.__holdCandidateBitmap)await new Promise(resolve=>(window.__candidateBitmapReleases??=[]).push(resolve));return value;};ImageBitmap.prototype.close=function(){state.bitmaps.delete(this);return close.call(this);};
 })()`);}
async function probe(){if(started)return;started=true;try{
 await wait("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");await observe();
 await click('button[title="资源"]');await wait("document.querySelector('.asset-workflow')");
 await check('actual-pbr-candidates-reference-and-no-thumbnail',async()=>{
  const observations=[];for(const key of ['rock','water-tank','scanner']){const spec=await open(key);await ready(key);const actual=await frame(key+'-initial');
   await wait(`(()=>{const e=document.querySelector(${JSON.stringify(dialog+' .asset-candidate-reference img')});return e?.complete&&e.naturalWidth>0;})()`);
   const reference=await js(`(()=>{const e=document.querySelector(${JSON.stringify(dialog+' .asset-candidate-reference img')});return e?{loaded:e.complete&&e.naturalWidth>0,src:e.currentSrc,width:e.naturalWidth,height:e.naturalHeight}:null;})()`);
   assert(spec.reference&&reference?.loaded,'Expected bound reference image');assert(reference.src.startsWith('data:image/'),'Reference must use locally bound bytes');
   const gl=await resources();assert(gl.textures>0&&gl.buffers>0&&gl.draws>0,'Expected actual textured WebGL draws');
   if(key==='scanner')assert.equal(spec.thumbnail,false,'Scanner fixture must have no previewImage');
   writeFileSync(out+'/'+key+'-dialog.png',(await win.webContents.capturePage()).toPNG());observations.push({key,actual,reference:{...reference,src:'local-data-url'},gl,noThumbnail:!spec.thumbnail});await close();await released();}
  return observations;
 });
 await check('orbit-zoom-and-reset-change-actual-compositor-frame',async()=>{
  await open('rock');await ready('rock');const initial=await frame('orbit-before');await click(dialog+' button[aria-label="右转候选模型"]');const rotated=await frame('orbit-after');assert.notEqual(initial.sha256,rotated.sha256);
  await click(dialog+' button[aria-label="放大候选模型"]');const zoomed=await frame('zoom-after');assert.notEqual(rotated.sha256,zoomed.sha256);await click(dialog+' button[data-action="reset-model-camera"]');const reset=await frame('camera-reset');assert.equal(reset.sha256,initial.sha256);
  return{initial,rotated,zoomed,reset};
 });
 await check('960-width-and-150-percent-no-horizontal-overflow',async()=>{
  if(!await js(`!!document.querySelector(${JSON.stringify(dialog)})`)){await open('water-tank');await ready('water-tank');}
  const observations=[];for(const zoom of [1,1.5]){win.setSize(960,800);win.webContents.setZoomFactor(zoom);await sleep(180);
   const geometry=await js(`(()=>{const e=document.querySelector(${JSON.stringify(dialog)}),r=e.getBoundingClientRect(),c=e.querySelector('canvas').getBoundingClientRect(),m=e.querySelector('.asset-candidate-model').getBoundingClientRect(),a=e.querySelector('.asset-candidate-reference').getBoundingClientRect();return{root:{scroll:document.documentElement.scrollWidth,width:innerWidth},dialog:{scroll:e.scrollWidth,width:e.clientWidth,x:r.x,right:r.right,height:r.height},canvas:{width:c.width,height:c.height,top:c.top,bottom:c.bottom},model:{top:m.top,bottom:m.bottom,height:m.height},reference:{top:a.top,bottom:a.bottom},viewport:[innerWidth,innerHeight]};})()`);
   assert(geometry.root.scroll<=geometry.root.width+1,JSON.stringify(geometry));assert(geometry.dialog.scroll<=geometry.dialog.width+1,JSON.stringify(geometry));assert(geometry.dialog.x>=-1&&geometry.dialog.right<=geometry.viewport[0]+1,JSON.stringify(geometry));assert(geometry.canvas.width>=160&&geometry.canvas.height>=140,JSON.stringify(geometry));
   assert(geometry.canvas.top>=geometry.model.top-1&&geometry.canvas.bottom<=geometry.model.bottom+1,'Canvas escaped its model section: '+JSON.stringify(geometry));
   if(geometry.viewport[0]<=700)assert(geometry.reference.top>=geometry.model.bottom-1,'Reference overlaps model at narrow width: '+JSON.stringify(geometry));
   const rendered=await frame('layout-'+zoom);writeFileSync(out+'/layout-full-'+zoom+'.png',(await win.webContents.capturePage()).toPNG());observations.push({zoom,geometry,rendered});}
  win.webContents.setZoomFactor(1);win.setSize(1440,920);await sleep(100);return observations;
 });
 await check('close-disposes-gpu-objects-and-decoded-bitmaps',async()=>{const before=await resources();assert(before.buffers>0&&before.textures>0);await close();return{before,after:await released()};});
 await check('switch-keeps-new-identity-when-real-old-result-arrives-late',async()=>{
  await close();holdNext=true;await open('rock');await until(()=>held.length===1);const old=held[0];
  await js(`Array.from(document.querySelectorAll(${JSON.stringify(dialog+' nav button')})).find(e=>e.textContent.includes('下一件')).click()`);await ready('water-tank');const before=await frame('switched-before-late');old.release();held=[];await sleep(150);
  await ready('water-tank');const after=await frame('switched-after-late');assert.equal(before.sha256,after.sha256);await close();const cleanup=await released();return{old:old.record,newCandidate:item('water-tank').candidateId,before,after,cleanup};
 });
 await check('close-before-real-result-delivery-does-not-reopen-or-allocate-gpu',async()=>{
  await close();holdNext=true;await open('scanner');await until(()=>held.length===1);const delayed=held[0];await close();delayed.release();held=[];await sleep(120);assert.equal(await js(`!!document.querySelector(${JSON.stringify(dialog)})`),false);return{delayed:delayed.record,after:await released()};
 });
 await check('close-during-real-texture-decode-closes-late-bitmap',async()=>{
  await close();await js('window.__holdCandidateBitmap=true');await open('water-tank');await wait('window.__candidateBitmapReleases?.length');await close();
  await js('window.__holdCandidateBitmap=false;window.__candidateBitmapReleases.splice(0).forEach(release=>release())');return{realDecodeHeld:true,after:await released()};
 });
 await check('rigged-and-corrupt-models-have-explicit-errors',async()=>{
  const observations=[];for(const key of ['rigged','corrupt']){await close();await open(key);await wait(`document.querySelector(${JSON.stringify(dialog+' [role="alert"]')})`);const message=await js(`document.querySelector(${JSON.stringify(dialog+' [role="alert"]')}).textContent`);assert(message.trim().length>10,message);if(key==='rigged')assert.match(message,/骨骼|动画|蒙皮|ANIMATION_UNSUPPORTED/);assert.equal(await js(`!!document.querySelector(${JSON.stringify(viewer+'[data-model-state="ready"]')})`),false);
   writeFileSync(out+'/'+key+'-error.png',(await win.webContents.capturePage()).toPNG());observations.push({key,message});await close();await released();}return observations;
 });
 await check('preview-only-no-source-or-job-mutations-no-provider-network',async()=>{assert.equal(createHash('sha256').update(readFileSync(config.jobsPath)).digest('hex'),config.jobsSha256);assert.equal(network.length,0,JSON.stringify(network));assert(ipc.length>=10);return{jobsUnchanged:true,providerRequests:0,actualModelPreviewCalls:ipc.length};});
 }catch(error){errors.push(String(error.stack??error));}finally{
  held.splice(0).forEach(item=>item.release());try{await js('window.__holdCandidateBitmap=false;window.__candidateBitmapReleases?.splice(0).forEach(release=>release())');await close();}catch{}
  try{writeFileSync(out+'/final.png',(await win.webContents.capturePage()).toPNG());writeFileSync(out+'/dom.txt',await js('document.body.innerText'));}catch{}
  const status=errors.length||cases.length!==9||cases.some(c=>c.status!=='PASS')?'FAIL':'PASS';
  writeFileSync(out+'/ui-result.json',JSON.stringify({status,cases,errors,network,ipc,versions:process.versions,scope:config.scope,providerOperations:'FORBIDDEN',nativePlayerGameQualification:'NOT_RUN'},null,2));
  win?.destroy();app.exit(status==='PASS'?0:1);
 }}
app.on('browser-window-created',(_event,window)=>{if(win)return;win=window;win.setSize(1440,920);win.webContents.once('did-finish-load',()=>{win.showInactive();void probe();});});
await import(pathToFileURL(mainEntry).href);
