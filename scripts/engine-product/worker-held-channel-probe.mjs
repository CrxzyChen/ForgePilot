import {ViewportWorkerClient} from '../../studio/electron/renderer/viewport-worker-client.ts';
import {createRenderWorkerProbe} from './render-worker-probe.ts';

/** Real Worker; only host RAF delivery is manually held. No timing qualification. */
export function installAckProbe(workerSource){
 const check=(v,m)=>{if(!v)throw Error('ACK_PROBE:'+m);},delay=()=>new Promise(r=>setTimeout(r,5));
 const until=async(fn)=>{for(let i=0;i<2000;i++){if(fn())return;await delay();}throw Error('ACK_PROBE_TIMEOUT');};
 const frames=new Map();let nextFrame=0;
 globalThis.__n08AckHostClock={frame:f=>{frames.set(++nextFrame,f);return nextFrame;},cancelFrame:id=>frames.delete(id)};
 const drain=()=>{const row=frames.entries().next().value;check(row,'missing host RAF');frames.delete(row[0]);row[1]();};
 const url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'})),saved=[],cases=[],publications=[];
 let current,assets,firstPixels;
 const view={width:1280,height:720,pixelRatio:1,selected2d:false,collectHitRegions:true};
 const create=(input,mode='normal')=>{
  const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
  const messages=[],received=[],failures=[],shown=[],held=[];let worker;
  const client=new ViewportWorkerClient({canvas,identity:{session:input.snapshot.sessionId,revision:input.snapshot.payload.controller.observation.revision,generation:input.snapshot.generation},assets,prepareBeforeAck:true,drawBeforeAck:true,
   createWorker(){worker=new Worker(url);const post=worker.postMessage.bind(worker);
    worker.postMessage=(command,transfer)=>{messages.push({kind:command.kind,serial:command.serial,submission:command.value?.submission,next:command.next?.submission});
     if(mode==='without-capability'&&command.kind==='init'){command={...command};delete command.preparation;}
     if(mode==='bad-capability'&&command.kind==='init')command={...command,preparation:'draw-before-host-ack/0'};
     if(mode==='wrong-serial'&&command.kind==='prepare-next')command={...command,serial:command.serial+1};
     if(mode.startsWith('revision-')&&command.kind==='prepare-next')command={...command,value:{...command.value,view:{...command.value.view,inputPresentationRevision:mode==='revision-object'?{}:mode==='revision-empty'?'':'x'.repeat(32769)}}};
     if(mode==='held-wrong-ack'&&command.kind==='ack')command={...command,serial:command.serial+1};
     if(mode==='held-stale-ack'&&command.kind==='ack')command={...command,serial:0};
     post(command,transfer);
     if(mode==='duplicate'&&command.kind==='prepare-next')post({...command,value:{submission:command.value.submission+1,view:command.value.view}});
     if(mode==='held-duplicate-ack'&&command.kind==='ack')post(command);
    };
    worker.addEventListener('message',event=>{if(event.data.kind==='test-held'){held.push(event.data);event.stopImmediatePropagation();}else if(event.data.kind==='picture')received.push(event.data.picture);});return worker;
   },overlay(frame,reply){check(frame.snapshot.tick===reply.picture.tick&&frame.snapshot.sequence===reply.picture.sequence,'overlay identity');canvas.dataset.overlay=String(frame.content);},
   published(frame,reply){check(canvas.dataset.overlay===String(frame.content),'overlay before bitmap');check(client.work.sent<=2,'snapshot bound');shown.push({snapshot:frame.snapshot,serial:reply.picture.serial,content:frame.content});},
   failed:e=>failures.push(String(e))});
  return{client,canvas,messages,received,failures,shown,held,get worker(){return worker;}};
 };
 const submit=(x,input,label)=>x.client.submit(input.snapshot,{...view,inputPresentationRevision:'input:'+input.snapshot.tick},label);
 const pixels=canvas=>{const target=new OffscreenCanvas(canvas.width,canvas.height),ctx=target.getContext('2d');ctx.drawImage(canvas,0,0);const a=ctx.getImageData(0,0,target.width,target.height).data,b=new Uint8Array(a.length),stride=target.width*4;for(let y=0;y<target.height;y++)b.set(a.subarray(y*stride,(y+1)*stride),(target.height-y-1)*stride);return b;};
 const close=async(x)=>{const r=await x.client.retire();check(!r.forced&&r.reply.resources.bytes===0&&r.reply.images.bytes===0,'graceful resources');check(r.reply.ackDiagnostics.owned===0,'GPU retirement');check(!frames.size&&x.client.work.sent===0,'host retirement');return r;};
 const normal=window.drawNext;
 window.drawNext=async()=>{
  const sample=await normal(),input=globalThis.__n08Last3dInput;saved.push(input);
  if(saved.length===1){
   assets={models:input.modelResources,animations:input.animationResources,assetSources:input.assetSources??{},images:input.images??new Map()};
   current=create(input);submit(current,input,'first');await until(()=>current.received.length===1&&frames.size===1);
   firstPixels=pixels(current.received[0].bitmap);
   check(current.shown.length===0&&!current.messages.some(m=>m.kind==='ack'),'no early host publication');
  }else if(saved.length===2){
   submit(current,input,'successor');await until(()=>current.messages.some(m=>m.kind==='prepare-next'));
   // Give the real Worker its existing0/4ms tasks while holding host RAF.
   await until(()=>current.held.length===1);check(current.received.length===1&&current.shown.length===0&&!current.failures.length,'worker published before ACK');
   const unchanged=pixels(current.received[0].bitmap);check(firstPixels.every((v,i)=>v===unchanged[i]),'detached old bitmap changed during held draw');
   const oracle=createRenderWorkerProbe(document.createElement('canvas'));const firstReference=new Uint8Array((await oracle.draw(saved[0])).pixels);check(firstReference.every((v,i)=>v===firstPixels[i]),'first full pixels');
   drain();check(current.shown[0].snapshot===saved[0].snapshot,'first exact host snapshot');
   check(current.client.work.waiting,'prefetched successor must remain outstanding after ACK');
   await until(()=>current.received.length===2&&frames.size===1);check(current.shown.length===1,'second RAF boundary');drain();
   check(current.shown[1].snapshot===input.snapshot,'successor exact host snapshot');
   const reference=await oracle.draw(input),expected=new Uint8Array(reference.pixels),actual=pixels(current.canvas);
   check(expected.length===actual.length&&expected.every((v,i)=>v===actual[i]),'all successor pixels');check(oracle.close().owned===0,'oracle cleanup');
   const retired=await close(current),d=retired.reply.ackDiagnostics;
   check(d.earlyFences>=1&&d.earlyPreparations>=1,'real animation preparation before host ACK');
   check(d.maxPendingPictures===1,'single bitmap');
   check(d.presenter.heldPictures===1&&d.presenter.heldTransfers===1,'held transfer without producer RAF');
   cases.push({name:'actual-held-successor',pixelBytes:actual.length,firstPixelBytes:firstPixels.length,held:current.held,producerRafFrozen:true,diagnostics:d,messages:current.messages});publications.push(...current.shown.map(p=>({serial:p.serial,tick:p.snapshot.tick,sequence:p.snapshot.sequence})));
  }
  return sample;
 };
 const release=window.release;
 window.release=async()=>{
  try{
   for(const mode of ['coalesced-successors','close-pending','wrong-serial','duplicate','without-capability','revision-object','revision-empty','revision-large','device-loss','held-wrong-ack','held-stale-ack','held-duplicate-ack','held-extra-submit','bad-capability','held-resize']){
    const x=create(saved[0],mode);submit(x,saved[0],'first');
    if(mode==='bad-capability'){await until(()=>x.failures.length>0);check(x.received.length===0,'bad init published');const retired=await close(x);check(retired.reply.frames===0,'bad init admitted');cases.push({name:mode,diagnostics:retired.reply.ackDiagnostics,failures:x.failures});continue;}
    await until(()=>x.received.length===1&&frames.size===1);
    if(mode==='held-resize')x.client.submit(saved[1].snapshot,{...view,width:960,height:540,inputPresentationRevision:'input:'+saved[1].snapshot.tick},'resized');else submit(x,saved[1],'next');
    await until(()=>x.messages.some(m=>m.kind==='prepare-next'));
    if(mode==='held-resize'){
     await until(()=>x.held.length===1);check(x.received[0].bitmap.width===1280&&x.held[0].bytes===960*540*4,'separate old/new dimensions');
     drain();await until(()=>x.received.length===2&&frames.size===1);drain();check(x.canvas.width===960&&x.canvas.height===540,'resized publication');
     const oracle=createRenderWorkerProbe(document.createElement('canvas')),expected=new Uint8Array((await oracle.draw({...saved[1],width:960,height:540})).pixels),actual=pixels(x.canvas);check(expected.length===actual.length&&expected.every((v,i)=>v===actual[i]),'resized full pixels');check(oracle.close().owned===0,'resize oracle retirement');
     const retired=await close(x);cases.push({name:mode,diagnostics:retired.reply.ackDiagnostics,held:x.held,pixelBytes:actual.length});continue;
    }
    if(mode==='coalesced-successors'){
     await until(()=>x.held.length===1);
     submit(x,saved[2],'superseded');submit(x,saved[2],'latest-before-ack');
     check(x.messages.filter(m=>m.kind==='prepare-next').length===1,'one early successor credit');
     drain();check(x.client.work.waiting,'early successor still pending');
     x.worker.postMessage({kind:'test-resume-raf'});
     check(x.messages.find(m=>m.kind==='ack').next===undefined,'ACK cannot spend successor credit twice');
     submit(x,saved[2],'latest-after-ack');
     check(x.messages.filter(m=>m.kind==='submit').length===1,'no extra submission before successor receipt');
     await until(()=>x.received.length===2&&frames.size===1);drain();
     await until(()=>x.received.length===3&&frames.size===1);drain();
     check(x.shown.length===3&&x.shown[1].snapshot===saved[1].snapshot&&x.shown[2].snapshot===saved[2].snapshot&&x.shown[2].content==='latest-after-ack','ordered exact coalesced snapshots');
     check(!x.failures.length,'coalesced failure');const retired=await close(x);
     check(retired.reply.frames===3&&retired.reply.submissions===3,'three bounded submissions');
     cases.push({name:mode,diagnostics:retired.reply.ackDiagnostics,messages:x.messages,publications:x.shown.map(p=>({tick:p.snapshot.tick,content:p.content}))});continue;
    }
    if(mode==='device-loss'||mode==='close-pending'||mode.startsWith('held-'))await until(()=>x.held.length===1);
    if(mode==='device-loss')x.worker.postMessage({kind:'test-lose-context'});
    if(mode.startsWith('held-')&&mode!=='held-extra-submit')drain();
    if(mode==='held-extra-submit')x.worker.postMessage({version:'viewport-worker-channel/1',epoch:x.client.work.epoch,kind:'submit',value:{submission:3,view}});
    if(mode!=='close-pending')await until(()=>x.failures.length>0);
    check(x.shown.length===(mode.startsWith('held-')&&mode!=='held-extra-submit'?1:0),'failure/pending published');
    check(x.received.length===(mode==='held-duplicate-ack'?2:1),'unexpected transferred picture');
    const retired=await close(x),d=retired.reply.ackDiagnostics;
    if(mode==='wrong-serial'||mode==='without-capability'||mode.startsWith('revision-'))check(retired.reply.frames===1&&d.earlyFences===0,'bad command admitted successor');
    if(mode==='duplicate')check(retired.reply.frames===2,'duplicate admitted twice');
    if(mode==='device-loss')check(x.failures.some(e=>e.includes('CONTEXT_LOST')),'actual device loss');
    if(mode==='close-pending')check(d.earlyFences>=1,'cancel actual early GPU');
    if(mode==='close-pending'||mode==='device-loss'||mode.startsWith('held-'))check(d.presenter.heldPictures===1,'held boundary not reached');
    cases.push({name:mode,failures:x.failures,frames:retired.reply.frames,diagnostics:d,messages:x.messages});
   }
   window.__n08AckResult={cases,publications,pending:frames.size,scope:'Actual Worker,128parts,held host RAF,full successor pixels and failure/retirement. Not throughput/input qualification.'};
  }finally{await current?.client.retire();URL.revokeObjectURL(url);delete globalThis.__n08AckHostClock;}
  return release();
 };
}
