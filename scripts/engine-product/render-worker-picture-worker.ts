import {createViewportWorkerPresenter} from '../../studio/electron/renderer/viewport-worker-presenter.ts';
import {ViewportWorkerResourceOwner,ViewportWorkerFrameOwner,type ViewportWorkerFrame,type ViewportWorkerResources,type ViewportWorkerIdentity} from '../../studio/electron/renderer/viewport-worker-content.ts';
import type {ViewportWorkerDrawInput} from '../../studio/electron/renderer/viewport-worker-presenter.ts';
import {webGlSelectedAnimationWork} from '../../studio/electron/renderer/webgl3d-renderer.ts';
import {spriteWebGlWork} from '../../studio/electron/renderer/webgl2d-sprites.ts';
import {selectedOverlay,observeOwnedGl} from './render-worker-picture-support.ts';

// Actual Worker test channel; it exercises the production presenter with the
// existing admitted resident resources and frame decoder, not a fake renderer.
type Command={op:'init';id:number;input:{resources:ViewportWorkerResources;identity:ViewportWorkerIdentity;images:Map<string,ImageBitmap>}}|
  {op:'draw';id:number;input:{frame:ViewportWorkerFrame;view:Omit<ViewportWorkerDrawInput,'snapshot'>}}|
  {op:'ack';serial:number;id?:number}|{op:'redraw'|'status'|'close'|'hold';id:number};
const scope=globalThis as unknown as {
  requestAnimationFrame(callback:()=>void):number;cancelAnimationFrame(handle:number):void;
  setTimeout(callback:()=>void,delay:number):number;clearTimeout(handle:number):void;
  postMessage(value:unknown,transfer?:Transferable[]):void;onmessage:((event:MessageEvent<Command>)=>void)|null;
};
const canvas=new OffscreenCanvas(1280,720);
const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true,desynchronized:false})!;
const owned=observeOwnedGl(gl),resources=new ViewportWorkerResourceOwner();
let frames:ViewportWorkerFrameOwner,images:Map<string,ImageBitmap>,request:number|undefined,last:Record<string,unknown>|undefined;
let transfers=0,publications=0,retained=0,failures=0,hold=false,blocked=0;
const originalWait=gl.clientWaitSync.bind(gl);
gl.clientWaitSync=(sync,flags,timeout)=>{
  if(hold){blocked++;if(blocked===1)scope.postMessage({kind:'blocked',work:webGlSelectedAnimationWork(canvas)});return gl.TIMEOUT_EXPIRED;}
  return originalWait(sync,flags,timeout);
};
const presenter=createViewportWorkerPresenter({canvas,clock:{
  frame:f=>scope.requestAnimationFrame(f),cancelFrame:h=>scope.cancelAnimationFrame(h),
  task:(f,d)=>scope.setTimeout(f,d),cancelTask:h=>scope.clearTimeout(h),
},publish(p){
  const work=webGlSelectedAnimationWork(canvas),sprite=spriteWebGlWork(canvas);
  last={work,sprite,tick:p.snapshot.tick,sequence:p.snapshot.sequence,serial:p.serial,attributes:gl.getContextAttributes(),thread:'worker'};
  publications++;if(p.reusedPixels)retained++;
  scope.postMessage({kind:'picture',picture:{...p,snapshot:undefined,tick:p.snapshot.tick,sequence:p.snapshot.sequence},details:last},p.bitmap?[p.bitmap]:[]);
  if(p.bitmap){if(p.bitmap.width!==0)throw Error('PICTURE_NOT_DETACHED');transfers++;}
},failed(error){failures++;scope.postMessage({kind:'failed',error:String(error)});}});
scope.onmessage=({data})=>{
  try{
    if(data.op==='init'){
      resources.install(data.input.resources);frames=new ViewportWorkerFrameOwner(data.input.identity);images=data.input.images;
      scope.postMessage({id:data.id,result:resources.work});
    }else if(data.op==='draw'){
      if(request!==undefined)throw Error('PICTURE_REQUEST_BOUND');request=data.id;
      const snapshot=frames.accept(data.input.frame,resources),r=resources.current(data.input.frame.resourceRevision);
      const input:ViewportWorkerDrawInput={...data.input.view,snapshot,modelResources:r.models,animationResources:r.animations,assetSources:r.assetSources};
      input.drawSelected2dOverlay=selectedOverlay({...input,canvas},images);presenter.submit(input);
    }else if(data.op==='ack'){
      presenter.acknowledge(data.serial);
      if(request!==undefined&&!webGlSelectedAnimationWork(canvas)?.cadence.pendingActors){
        scope.postMessage({id:request,result:last});request=undefined;
      }
    }else if(data.op==='redraw'){
      request=data.id;presenter.request();
    }else if(data.op==='status'){
      scope.postMessage({id:data.id,result:{...presenter.work,transfers,publications,retained,failures}});
    }else if(data.op==='hold'){
      hold=true;scope.postMessage({id:data.id,result:{hold}});
    }else if(data.op==='close'){
      presenter.dispose();presenter.dispose();frames.dispose();resources.dispose();
      for(const image of images.values())image.close();
      const result={...presenter.work,transfers,publications,retained,failures,blocked,owned:owned.count,
        imagesClosed:[...images.values()].every(i=>i.width===0),resources:resources.work};
      owned.restore();scope.postMessage({id:data.id,result});
    }else throw Error('PICTURE_COMMAND');
  }catch(error){scope.postMessage({id:data.id,error:String(error),stack:(error as Error).stack});}
};
