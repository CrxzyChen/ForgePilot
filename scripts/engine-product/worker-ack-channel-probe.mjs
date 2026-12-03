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
 let current,assets;
 const view={width:1280,height:720,pixelRatio:1,selected2d:false,collectHitRegions:true};
 const create=(input,mode='normal')=>{
  const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
  const messages=[],received=[],failures=[],shown=[];let worker;
  const client=new ViewportWorkerClient({canvas,identity:{session:input.snapshot.sessionId,revision:input.snapshot.payload.controller.observation.revision,generation:input.snapshot.generation},assets,prepareBeforeAck:true,
   createWorker(){worker=new Worker(url);const post=worker.postMessage.bind(worker);
    worker.postMessage=(command,transfer)=>{messages.push({kind:command.kind,serial:command.serial,submission:command.value?.submission,next:command.next?.submission});
     if(mode==='without-capability'&&command.kind==='init'){command={...command};delete command.preparation;}
     if(mode==='wrong-serial'&&command.kind==='prepare-next')command={...command,serial:command.serial+1};
     if(mode.startsWith('revision-')&&command.kind==='prepare-next')command={...command,value:{...command.value,view:{...command.value.view,inputPresentationRevision:mode==='revision-object'?{}:mode==='revision-empty'?'':'x'.repeat(32769)}}};
     post(command,transfer);
     if(mode==='duplicate'&&command.kind==='prepare-next')post({...command,value:{submission:command.value.submission+1,view:command.value.view}});
    };
    worker.addEventListener('message',event=>{if(event.data.kind==='picture')received.push(event.data.picture);});return worker;
   },overlay(frame,reply){check(frame.snapshot.tick===reply.picture.tick&&frame.snapshot.sequence===reply.picture.sequence,'overlay identity');canvas.dataset.overlay=String(frame.content);},
   published(frame,reply){check(canvas.dataset.overlay===String(frame.content),'overlay before bitmap');check(client.work.sent<=2,'snapshot bound');shown.push({snapshot:frame.snapshot,serial:reply.picture.serial,content:frame.content});},
   failed:e=>failures.push(String(e))});
  return{client,canvas,messages,received,failures,shown,get worker(){return worker;}};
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
   check(current.shown.length===0&&!current.messages.some(m=>m.kind==='ack'),'no early host publication');
  }else if(saved.length===2){
   submit(current,input,'successor');await until(()=>current.messages.some(m=>m.kind==='prepare-next'));
   // Give the real Worker its existing0/4ms tasks while holding host RAF.
   await new Promise(r=>setTimeout(r,100));check(current.received.length===1&&current.shown.length===0&&!current.failures.length,'worker published before ACK');
   drain();check(current.shown[0].snapshot===saved[0].snapshot,'first exact host snapshot');
   check(current.client.work.waiting,'prefetched successor must remain outstanding after ACK');
   await until(()=>current.received.length===2&&frames.size===1);check(current.shown.length===1,'second RAF boundary');drain();
   check(current.shown[1].snapshot===input.snapshot,'successor exact host snapshot');
   const oracle=createRenderWorkerProbe(document.createElement('canvas'));
   const reference=await oracle.draw(input),expected=new Uint8Array(reference.pixels),actual=pixels(current.canvas);
   check(expected.length===actual.length&&expected.every((v,i)=>v===actual[i]),'all successor pixels');check(oracle.close().owned===0,'oracle cleanup');
   const retired=await close(current),d=retired.reply.ackDiagnostics;
   check(d.earlyFences>=1&&d.earlyPreparations>=1,'real animation preparation before host ACK');
   check(d.maxPendingPictures===1,'single bitmap');
   cases.push({name:'actual-successor-before-host-ack',pixelBytes:actual.length,diagnostics:d,messages:current.messages});publications.push(...current.shown.map(p=>({serial:p.serial,tick:p.snapshot.tick,sequence:p.snapshot.sequence})));
  }
  return sample;
 };
 const release=window.release;
 window.release=async()=>{
  try{
   for(const mode of ['coalesced-successors','close-pending','wrong-serial','duplicate','without-capability','revision-object','revision-empty','revision-large','device-loss']){
    const x=create(saved[0],mode);submit(x,saved[0],'first');await until(()=>x.received.length===1&&frames.size===1);submit(x,saved[1],'next');
    await until(()=>x.messages.some(m=>m.kind==='prepare-next'));
    if(mode==='coalesced-successors'){
     submit(x,saved[2],'superseded');submit(x,saved[2],'latest-before-ack');
     check(x.messages.filter(m=>m.kind==='prepare-next').length===1,'one early successor credit');
     drain();check(x.client.work.waiting,'early successor still pending');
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
    if(mode==='device-loss'){await new Promise(r=>setTimeout(r,50));x.worker.postMessage({kind:'test-lose-context'});}
    if(mode==='close-pending')await new Promise(r=>setTimeout(r,50));else await until(()=>x.failures.length>0);
    check(x.shown.length===0&&x.received.length===1,'failure/pending published');
    const retired=await close(x),d=retired.reply.ackDiagnostics;
    if(mode==='wrong-serial'||mode==='without-capability'||mode.startsWith('revision-'))check(retired.reply.frames===1&&d.earlyFences===0,'bad command admitted successor');
    if(mode==='duplicate')check(retired.reply.frames===2,'duplicate admitted twice');
    if(mode==='device-loss')check(x.failures.some(e=>e.includes('CONTEXT_LOST')),'actual device loss');
    if(mode==='close-pending')check(d.earlyFences>=1,'cancel actual early GPU');
    cases.push({name:mode,failures:x.failures,frames:retired.reply.frames,diagnostics:d,messages:x.messages});
   }
   window.__n08AckResult={cases,publications,pending:frames.size,scope:'Actual Worker,128parts,held host RAF,full successor pixels and failure/retirement. Not throughput/input qualification.'};
  }finally{await current?.client.retire();URL.revokeObjectURL(url);delete globalThis.__n08AckHostClock;}
  return release();
 };
}
