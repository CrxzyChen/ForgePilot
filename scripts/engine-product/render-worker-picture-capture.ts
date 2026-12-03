import {ViewportWorkerFrameEncoder} from '../../studio/electron/renderer/viewport-worker-content.ts';
import {nativeWorkerRenderBuffer} from '../../studio/presentation/native-worker-controller-layout.ts';
import {createViewportPictureConsumer} from '../../studio/electron/renderer/viewport-worker-picture-consumer.ts';
import {selectedOverlay} from './render-worker-picture-support.ts';
import {disposeWebGl2d} from '../../studio/electron/renderer/webgl2d-sprites.ts';
import type {WebGl3DInput} from '../../studio/electron/renderer/webgl3d-renderer.ts';
import type {createRenderWorkerProbe} from './render-worker-probe.ts';
import type {ViewportPictureReceipt} from '../../studio/electron/renderer/viewport-worker-picture-consumer.ts';

type Picture=ViewportPictureReceipt & {tick:number;sequence:number};
type Response=Record<string,unknown> & {serial:number;awaiting:number;publications:number;owned:number;imagesClosed:boolean;retained:number};
type Pending={timer:number;resolve(value:Response):void;reject(reason:unknown):void};

// Loaded only by the isolated Electron fixture. The normal viewport remains the
// source of admitted resources; this extra visible canvas exercises handoff.
export function installWorkerPictureCapture(workerSource:string,createOracle:typeof createRenderWorkerProbe){
  const w=window as unknown as {drawNext:(this:void)=>Promise<{tick:number}>;release:(this:void)=>Promise<unknown>;__n08WorkerResult:unknown};
  const rows:Record<string,unknown>[]=[],url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));
  const worker=new Worker(url);URL.revokeObjectURL(url);
  const canvas=document.createElement('canvas'),overlay=document.createElement('canvas'),oracleCanvas=document.createElement('canvas');
  canvas.style.cssText='position:fixed;left:0;top:0;width:1280px;height:720px;z-index:100';
  overlay.style.cssText='position:fixed;left:0;top:0;width:1280px;height:720px;z-index:101;pointer-events:none';
  canvas.width=overlay.width=1280;canvas.height=overlay.height=720;document.body.appendChild(canvas);document.body.appendChild(overlay);
  const oracle=createOracle(oracleCanvas),pending=new Map<number,Pending>();
  let request=0,encoder:ViewportWorkerFrameEncoder,htmlImage:HTMLImageElement,hash:string,resourceSends=0,frameDetaches=0,bitmapDetaches=0;
  let held=0,receipts=0,retained=0,consumed=0,failure:Error|undefined,lastTick:number|undefined,lastSequence:number|undefined;
  let pendingClose:Promise<Response>|undefined;
  const next=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
  const insist=(condition:unknown,message:string)=>{if(!condition)throw Error(message);};
  const fail=(error:unknown)=>{failure=error instanceof Error?error:Error(String(error));for(const p of pending.values()){clearTimeout(p.timer);p.reject(failure);}pending.clear();};
  const read=()=>{
    const c=new OffscreenCanvas(canvas.width,canvas.height),context=c.getContext('2d')!;context.drawImage(canvas,0,0);
    const source=context.getImageData(0,0,c.width,c.height).data,bytes=new Uint8Array(source.length),stride=c.width*4;
    for(let row=0;row<c.height;row++)bytes.set(source.subarray(row*stride,(row+1)*stride),(c.height-row-1)*stride);
    return bytes;
  };
  const equal=(a:Uint8Array,b:Uint8Array,label:string)=>{insist(a.length===b.length,label+':length');for(let i=0;i<a.length;i++)if(a[i]!==b[i])throw Error(label+':'+i+':'+a[i]+':'+b[i]);};
  const send=(op:string,input?:unknown,transfer:Transferable[]=[])=>new Promise<Response>((resolve,reject)=>{
    if(failure){reject(failure);return;}const id=++request,timer=window.setTimeout(()=>{pending.delete(id);reject(Error('PICTURE_WORKER_TIMEOUT:'+op));},30000);
    pending.set(id,{timer,resolve,reject});try{worker.postMessage({id,op,input},transfer);}catch(error){clearTimeout(timer);pending.delete(id);reject(error);}
  });
  const consumer=createViewportPictureConsumer<Picture>({canvas,clock:{frame:f=>requestAnimationFrame(f),cancelFrame:h=>cancelAnimationFrame(h)},
    overlay(p){
      overlay.width=p.width;overlay.height=p.height;
      overlay.dataset.renderTick=String(p.tick);overlay.dataset.renderSequence=String(p.sequence);
      lastTick=p.tick;lastSequence=p.sequence;
    },acknowledge(serial){
      insist(overlay.dataset.renderTick===String(lastTick)&&overlay.dataset.renderSequence===String(lastSequence),'PICTURE_OVERLAY_IDENTITY');
      consumed++;worker.postMessage({op:'ack',serial});
    },failed:fail});
  worker.onmessage=async({data})=>{
    try{
      if(data.kind==='failed'){fail(data.error);return;}
      if(data.kind==='picture'){
        const p=data.picture,before=read(),tick=overlay.dataset.renderTick,sequence=overlay.dataset.renderSequence;
        const pre=await send('status');await next();await next();const post=await send('status');
        insist(pre.awaiting===p.serial&&post.awaiting===p.serial&&pre.publications===post.publications,'PICTURE_UNBOUNDED_OUTPUT');
        equal(before,read(),'PICTURE_CHANGED_WHILE_WAITING');
        insist(overlay.dataset.renderTick===tick&&overlay.dataset.renderSequence===sequence,'OVERLAY_CHANGED_WHILE_WAITING');held++;
        consumer.accept(p);equal(before,read(),'PICTURE_PUBLISHED_OUTSIDE_RAF');
        receipts++;if(p.reusedPixels)retained++;
        return;
      }
      const p=pending.get(data.id);if(!p)throw Error('PICTURE_REPLY_ID');pending.delete(data.id);clearTimeout(p.timer);
      if(data.error)p.reject(Error(data.error+' '+data.stack));else p.resolve(data.result);
    }catch(error){fail(error);}
  };
  worker.onerror=e=>fail(Error(e.message));
  const normal=w.drawNext;
  w.drawNext=async()=>{
    const result=await normal(),input=(globalThis as unknown as {__n08Last3dInput:WebGl3DInput}).__n08Last3dInput;
    insist(input&&input.snapshot.tick===result.tick,'PICTURE_INPUT_IDENTITY');
    if(!htmlImage){
      const source=document.createElement('canvas');source.width=source.height=4;const c=source.getContext('2d')!;
      for(let y=0;y<4;y++)for(let x=0;x<4;x++){c.fillStyle=`rgba(${x*80},${y*80},${(x+y)%2*240},${(x+y)%3===0?0.5:1})`;c.fillRect(x,y,1,1);}
      htmlImage=new Image();htmlImage.src=source.toDataURL();await htmlImage.decode();
      hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(htmlImage.src)))).map(v=>v.toString(16).padStart(2,'0')).join('');
    }
    const {canvas:_,presentationOwner:_owner,presentationEpoch:_epoch,drawSelected2dOverlay:_overlay,animationBatch,...rest}=input;
    const original=structuredClone(input.snapshot),snapshot={...original,payload:{...original.payload,drawables:[...original.payload.drawables]}},position:[number,number]=[11+rows.length,7];
    snapshot.payload.drawables.push({id:'draw:worker-picture-shape',objectId:'fixture:worker-picture-shape',space:'2d',primitive:'shape2d',visible:true,layer:800,
      transform2d:{position:[16,9],rotation:17,scale:[1,1]},size:[7,5],tint:[0.2,0.7,0.3,0.55]});
    snapshot.payload.drawables.push({id:'draw:worker-picture-sprite',objectId:'fixture:worker-picture-sprite',space:'2d',primitive:'sprite2d',visible:true,layer:801,
      transform2d:{position,rotation:-11,scale:[1,1]},size:[5,5],pivot:[0.3,0.6],tint:[0.9,0.7,1,0.8],filter:'nearest',atlasRegion:[0,1,4,3],atlasRegionUnits:'pixels',
      asset:{id:'asset:worker-picture',kind:'image',sourceHash:hash,projectPath:'worker-picture.png'}});
    const data={...rest,snapshot,width:rows.length===1?960:1280,height:rows.length===1?540:720,
      animationBatch:animationBatch?{enabled:animationBatch.enabled}:undefined,
      modelResources:input.modelResources!.map(r=>({key:r.key,status:r.status,resourceId:r.resourceId,expectedArtifactHash:r.expectedArtifactHash,message:r.message,data:r.data,textures:r.textures?{bindings:r.textures.bindings}:undefined})),
      animationResources:input.animationResources!.map(r=>({key:r.key,status:r.status,resourceId:r.resourceId,expectedArtifactHash:r.expectedArtifactHash,message:r.message,data:r.data,controller:r.controller,binding:r.binding,constraints:r.constraints,morph:r.morph,animationLod:r.animationLod,boneLod:r.boneLod}))};
    if(!encoder){
      const identity={session:snapshot.sessionId,revision:snapshot.payload.controller!.observation.revision,generation:snapshot.generation};encoder=new ViewportWorkerFrameEncoder(identity);
      const bitmap=await createImageBitmap(htmlImage,{imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion:'none'});
      await send('init',{identity,resources:{version:'viewport-worker-resources/1',revision:1,models:data.modelResources,animations:data.animationResources,assetSources:data.assetSources??{}},images:new Map([['worker-picture.png',bitmap]])},[bitmap]);
      insist(bitmap.width===0,'SPRITE_BITMAP_NOT_DETACHED');bitmapDetaches++;resourceSends++;
      // A fresh Worker is forced to yield at an actual GL fence, then disposed
      // before any bitmap reaches the host. It owns its own cloned resources.
      pendingClose=new Promise((resolve,reject)=>{
        const u=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'})),child=new Worker(u);URL.revokeObjectURL(u);
        const timer=window.setTimeout(()=>{child.terminate();reject(Error('PICTURE_PENDING_CLOSE_TIMEOUT'));},30000);
        const done=(error?:unknown,result?:Response)=>{clearTimeout(timer);child.terminate();if(error)reject(error);else resolve(result!);};
        child.onerror=e=>done(e.message);
        child.onmessage=({data:message})=>{
          try{
            if(message.error||message.kind==='failed')throw Error(message.error);
            if(message.kind==='picture')throw Error('PENDING_GPU_PUBLISHED_PICTURE');
            if(message.id===1)child.postMessage({id:2,op:'hold'});
            else if(message.id===2){
              const packet=new ViewportWorkerFrameEncoder(identity).encode(snapshot,1),buffer=nativeWorkerRenderBuffer(packet.render);
              child.postMessage({id:3,op:'draw',input:{frame:packet,view:{width:1280,height:720,pixelRatio:1}}},buffer?[buffer]:[]);
            }else if(message.kind==='blocked'){
              insist(message.work?.gpu.pendingOutputs>0,'PENDING_GPU_FENCE_NOT_LIVE');child.postMessage({id:4,op:'close'});
            }else if(message.id===4){
              const r=message.result;insist(r.closed&&r.owned===0&&r.resources.bytes===0&&r.imagesClosed&&r.publications===0&&r.blocked>0&&!r.hasInput,'PENDING_GPU_CLOSE_LEAK');done(undefined,r);
            }
          }catch(error){done(error);}
        };
        child.postMessage({id:1,op:'init',input:{identity,resources:{version:'viewport-worker-resources/1',revision:1,models:data.modelResources,animations:data.animationResources,assetSources:data.assetSources??{}},images:new Map()}});
      });
      // Finish the cancellation check before continuing the pixel test so its
      // diagnostic hold cannot interfere with the later renderer comparison.
      await pendingClose;
    }
    const frame=encoder.encode(snapshot,1),buffer=nativeWorkerRenderBuffer(frame.render),{snapshot:__,modelResources:_models,animationResources:_animations,assetSources:_assets,...view}=data;
    const remotePromise=send('draw',{frame,view},buffer?[buffer]:[]);
    if(buffer){insist(buffer.byteLength===0,'PICTURE_FRAME_NOT_DETACHED');frameDetaches++;}
    const remote=await remotePromise,visible=read(),directInput:WebGl3DInput={...data,canvas:oracleCanvas,modelResources:input.modelResources};
    directInput.drawSelected2dOverlay=selectedOverlay(directInput,new Map([['worker-picture.png',htmlImage]]));
    const direct=await oracle.draw(directInput),bytes=new Uint8Array(direct.pixels);equal(bytes,visible,'PICTURE_COMPLETE_PIXELS');
    insist(lastTick===snapshot.tick&&lastSequence===snapshot.sequence,'PICTURE_DRAWN_IDENTITY');
    const before=read(),reuse=await send('redraw');equal(before,read(),'PICTURE_REUSE_PIXELS');
    insist(reuse.serial===remote.serial+1,'PICTURE_REUSE_SERIAL');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');
    const {pixels:_pixels,...directSummary}=direct;
    rows.push({tick:snapshot.tick,sequence:snapshot.sequence,width:data.width,height:data.height,pixelBytes:bytes.length,pixelSha256:digest,
      allPixelsEqual:true,drawables:snapshot.payload.drawables.length,actors:snapshot.payload.controller!.observation.actors.length,remote,direct:directSummary});
    return result;
  };
  const release=w.release;
  w.release=async()=>{
    try{
      const remote=await send('close');consumer.dispose();consumer.dispose();disposeWebGl2d(oracleCanvas);const direct=oracle.close();
      insist(remote.owned===0&&direct.owned===0&&remote.imagesClosed,'PICTURE_RETIREMENT');
      insist(receipts===consumed&&held===receipts&&retained>=3&&remote.retained===retained,'PICTURE_HANDOFF_COUNTS');
      w.__n08WorkerResult={rows,remote,direct,pendingGpuClose:await pendingClose,resourceSends,frameDetaches,bitmapDetaches,held,receipts,retained,consumed,consumer:consumer.work,pending:pending.size,terminated:true,
        scope:'Real mixed Worker bitmap handoff and resize; diagnostic waits; not ordinary-entry or input-budget qualification'};
    }finally{worker.terminate();consumer.dispose();canvas.remove();overlay.remove();for(const p of pending.values())clearTimeout(p.timer);pending.clear();}
    return release();
  };
}
