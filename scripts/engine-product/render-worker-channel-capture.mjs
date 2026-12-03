import {ViewportWorkerClient} from '../../studio/electron/renderer/viewport-worker-client.ts';
import {selectedOverlay} from './render-worker-picture-support.ts';
import {disposeWebGl2d} from '../../studio/electron/renderer/webgl2d-sprites.ts';

export function installWorkerPictureCapture(workerSource,createOracle){
  const check=(v,label)=>{if(!v)throw Error(label);},w=window,rows=[],publications=[];
  const surface=document.createElement('canvas'),oracleCanvas=document.createElement('canvas');
  surface.width=1280;surface.height=720;surface.style.cssText='position:fixed;left:0;top:0;width:1280px;height:720px;z-index:100';document.body.appendChild(surface);
  const oracle=createOracle(oracleCanvas),url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
  let client,image,assets,failure,waiter,lastFrame,lastReply,sourceObservation,textureDifferences=0;
  const pixels=()=>{
    const canvas=new OffscreenCanvas(surface.width,surface.height),context=canvas.getContext('2d');context.drawImage(surface,0,0);
    const a=context.getImageData(0,0,canvas.width,canvas.height).data,b=new Uint8Array(a.length),stride=canvas.width*4;
    for(let y=0;y<canvas.height;y++)b.set(a.subarray(y*stride,(y+1)*stride),(canvas.height-y-1)*stride);return b;
  };
  const fail=e=>{failure=e;if(waiter){clearTimeout(waiter.timer);waiter.reject(e);waiter=undefined;}};
  const waitFor=(snapshot,view,content)=>new Promise((resolve,reject)=>{
    if(failure){reject(failure);return;}check(!waiter,'CHANNEL_TEST_REQUEST_BOUND');
    const timer=setTimeout(()=>{waiter=undefined;reject(Error('CHANNEL_TEST_TIMEOUT'));},30000);waiter={snapshot,view,content,resolve,reject,timer};client.submit(snapshot,view,content);
  });
  const initialize=identity=>new ViewportWorkerClient({canvas:surface,identity,assets,createWorker:()=>new Worker(url),
    overlay(frame,reply){
      check(frame.snapshot.sequence===reply.picture.sequence&&frame.snapshot.tick===reply.picture.tick,'CHANNEL_OVERLAY_WRONG_FRAME');
      check(frame.snapshot.commitObservation===sourceObservation,'CHANNEL_LOST_HOST_OBSERVATION');surface.dataset.overlay=String(frame.content);
    },published(frame,reply){
      check(surface.dataset.overlay===String(frame.content),'CHANNEL_BITMAP_OVERLAY_ORDER');lastFrame=frame;lastReply=reply;
      publications.push({submission:reply.picture.submission,serial:reply.picture.serial,tick:frame.snapshot.tick,content:frame.content,retained:reply.picture.reusedPixels,sent:client.work.sent});
      check(client.work.sent<=2,'CHANNEL_SNAPSHOT_BOUND');
      const pending=waiter;if(pending&&frame.snapshot===pending.snapshot&&frame.content===pending.content&&reply.work?.cadence.pendingActors===0){clearTimeout(pending.timer);waiter=undefined;pending.resolve(reply);}
    },failed:fail});
  const normal=w.drawNext;
  w.drawNext=async()=>{
    const result=await normal(),input=globalThis.__n08Last3dInput;check(input.snapshot.tick===result.tick,'CHANNEL_SOURCE_IDENTITY');
    if(!image){
      const c=document.createElement('canvas');c.width=c.height=4;const ctx=c.getContext('2d');
      for(let y=0;y<4;y++)for(let x=0;x<4;x++){ctx.fillStyle=`rgba(${x*80},${y*80},${(x+y)%2*240},${(x+y)%3?1:0.5})`;ctx.fillRect(x,y,1,1);}
      image=new Image();image.src=c.toDataURL();await image.decode();
      assets={models:input.modelResources,animations:input.animationResources,assetSources:{...input.assetSources,'channel.png':image.src},images:new Map([['channel.png',image]])};
      const identity={session:input.snapshot.sessionId,revision:input.snapshot.payload.controller.observation.revision,generation:input.snapshot.generation};client=initialize(identity);
    }
    const snapshot=structuredClone(input.snapshot);sourceObservation={version:'host-observation-test/1',tick:snapshot.tick};snapshot.commitObservation=sourceObservation;
    const asset={id:'asset:channel',kind:'image',sourceHash:'1'.repeat(64),projectPath:'channel.png'};
    const transform2d={position:[14+rows.length,8],rotation:-11,scale:[1,1]};
    snapshot.payload.drawables.push({id:'draw:channel-shape',objectId:'fixture:channel-shape',space:'2d',primitive:'shape2d',visible:true,layer:800,transform2d:{...transform2d,rotation:17},size:[7,5],tint:[0.2,0.7,0.3,0.55]});
    snapshot.payload.drawables.push({id:'draw:channel-sprite',objectId:'fixture:channel-sprite',space:'2d',primitive:'sprite2d',visible:true,layer:801,transform2d,size:[5,5],pivot:[0.3,0.6],tint:[0.9,0.7,1,0.8],filter:'nearest',atlasRegion:[0,1,4,3],atlasRegionUnits:'pixels',asset});
    const ordered=snapshot.payload.drawables.filter(d=>d.transform3d).sort((a,b)=>{
      const score=d=>d.transform3d.position[0]**2+d.transform3d.position[2]**2;return score(a)-score(b);});
    const generic=ordered.find(d=>d.asset?.projectPath.endsWith('.obj')),gltf=ordered.find(d=>d.asset?.projectPath.endsWith('.glb'));
    check(generic&&gltf,'CHANNEL_TEXTURE_FIXTURE');generic.texture=asset;gltf.texture=asset;gltf.materialBinding={...gltf.materialBinding,normalTexture:asset,metallicRoughnessTexture:asset};
    const view={width:1280,height:720,pixelRatio:1,selected2d:true,collectHitRegions:true};
    await waitFor(snapshot,view,'initial:'+snapshot.tick);
    const finalView={...view,width:rows.length===1?960:1280,height:rows.length===1?540:720};
    const reply=await waitFor(snapshot,finalView,'view-only:'+snapshot.tick);
    check(lastFrame.snapshot===snapshot&&lastReply===reply,'CHANNEL_ORIGINAL_FRAME_REFERENCE');
    const data={...input,...finalView,canvas:oracleCanvas,snapshot,modelResources:input.modelResources,assetSources:assets.assetSources,images:assets.images};
    data.drawSelected2dOverlay=selectedOverlay(data,assets.images);
    const reference=await oracle.draw(data),a=new Uint8Array(reference.pixels),b=pixels();check(a.length===b.length,'CHANNEL_PIXEL_SIZE');
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])throw Error('CHANNEL_PIXEL_MISMATCH:'+i+':'+a[i]+':'+b[i]);
    if(rows.length===0){
      const without=structuredClone(snapshot),g=without.payload.drawables.find(d=>d.id===generic.id),m=without.payload.drawables.find(d=>d.id===gltf.id);
      delete g.texture;delete m.texture;delete m.materialBinding.normalTexture;delete m.materialBinding.metallicRoughnessTexture;
      const control={...data,snapshot:without};control.drawSelected2dOverlay=selectedOverlay(control,assets.images);
      const noOverride=new Uint8Array((await oracle.draw(control)).pixels);for(let i=0;i<a.length;i++)if(a[i]!==noOverride[i])textureDifferences++;
      check(textureDifferences>0,'CHANNEL_3D_OVERRIDES_NOT_VISIBLE');
    }
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a))).map(v=>v.toString(16).padStart(2,'0')).join('');
    rows.push({tick:snapshot.tick,width:finalView.width,height:finalView.height,pixelBytes:a.length,allPixelsEqual:true,pixelSha256:digest,work:reply.work,visibility:reply.visibility,submission:reply.picture.submission,observedSnapshotRetained:true});return result;
  };
  const release=w.release;
  w.release=async()=>{
    try{
      const retired=await client.retire();check(!retired.forced&&retired.reply.resources.bytes===0&&retired.reply.images.bytes===0,'CHANNEL_RETIREMENT');
      check(retired.reply.frames===3&&retired.reply.submissions===6,'CHANNEL_VIEW_REPLAYED_FRAME');
      disposeWebGl2d(oracleCanvas);const direct=oracle.close();check(direct.owned===0,'CHANNEL_ORACLE_LEAK');
      w.__n08WorkerResult={rows,publications,textureDifferences,retired,direct,client:client.work,pending:waiter?1:0,terminated:true};
    }finally{await client?.retire();URL.revokeObjectURL(url);surface.remove();}
    return release();
  };
}
