import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import {createViewportPresentationOwner,type ViewportPresentationClock} from './viewport-presentation-scheduler.ts';
import {drawWebGl3DPresentation,prepareWebGl3DPresentation,preparePendingWebGl3DPresentation,
  webGlNeedsAnimationPresentation,webGlNeedsInputPresentation,disposeWebGl3D,type WebGl3DInput} from './webgl3d-renderer.ts';
import {disposeWebGl2d} from './webgl2d-sprites.ts';
import {rememberWebGlContext,retireWorkerWebGlContext} from './webgl-context-lifecycle.ts';

type DrawResult = Extract<ReturnType<typeof drawWebGl3DPresentation>,{status:'ready'}>;
export type ViewportWorkerPicture = {
  serial:number; submission:number; snapshot:RuntimeRenderSnapshot; regions:DrawResult['regions'];
  width:number; height:number; bitmap?:ImageBitmap; reusedPixels:boolean;
};
export type ViewportWorkerDrawInput = Omit<WebGl3DInput,'canvas'|'presentationOwner'|'presentationEpoch'>;

/** Internal Worker renderer. Admission and bitmap resource ownership belong to
 * its content channel. A picture remains in flight until the host publishes it;
 * only the latest requested presentation is retained, never simulation ticks. */
export function createViewportWorkerPresenter(options:{
  canvas:OffscreenCanvas; clock:ViewportPresentationClock; drawBeforeAck?:boolean;
  publish(picture:ViewportWorkerPicture):void; failed(error:unknown):void;
}) {
  const {canvas}=options;
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false,preserveDrawingBuffer:true,desynchronized:false});
  if(!context||context.isContextLost())throw Error('VIEWPORT_WORKER_CONTEXT_UNAVAILABLE');
  const attributes=context.getContextAttributes();
  if(!attributes?.preserveDrawingBuffer||attributes.desynchronized)throw Error('VIEWPORT_WORKER_CONTEXT_ATTRIBUTES');
  rememberWebGlContext(canvas,context);
  const scheduler=createViewportPresentationOwner(options.clock);
  let input:WebGl3DInput|undefined,closed=false,dirty=false,presented=false;
  let serial=0,awaiting:number|undefined;
  let preparationCredit=false,earlyPreparations=0,earlyReady=0;
  let held:Omit<ViewportWorkerPicture,'serial'|'bitmap'>|undefined,heldPictures=0,heldTransfers=0;
  const submissions=new WeakMap<object,number>();
  const dispose=()=>{
    if(closed)return;
    closed=true;input=undefined;held=undefined;awaiting=undefined;preparationCredit=false;scheduler.dispose();
    canvas.removeEventListener('webglcontextlost',lost);
    try{disposeWebGl3D(canvas);}finally{
      try{disposeWebGl2d(canvas);}finally{retireWorkerWebGlContext(canvas);}
    }
  };
  const fail=(error:unknown)=>{
    if(closed)return;
    try{dispose();}finally{options.failed(error);}
  };
  function lost(event:Event){event.preventDefault();fail(Error('VIEWPORT_WORKER_CONTEXT_LOST'));}
  canvas.addEventListener('webglcontextlost',lost);
  const canDraw=()=>!closed&&!held&&!!input&&(awaiting===undefined||(options.drawBeforeAck===true&&preparationCredit));
  const needs=()=>canDraw()&&(dirty||webGlNeedsAnimationPresentation(canvas));
  const canPrepare=()=>!closed&&!held&&!!input&&presented&&(awaiting===undefined||preparationCredit)
    &&(dirty||webGlNeedsAnimationPresentation(canvas));
  const publish=(picture:Omit<ViewportWorkerPicture,'serial'|'bitmap'>)=>{
    let bitmap:ImageBitmap|undefined;
    try{
      // Detaching an already drawn backbuffer does not draw or publish a host
      // surface. The consumer still publishes bitmap and overlay in its RAF.
      if(!picture.reusedPixels)bitmap=canvas.transferToImageBitmap();
      awaiting=++serial;preparationCredit=false;presented=true;
      options.publish({...picture,serial,bitmap});
      bitmap=undefined;
    }catch(error){if(bitmap?.width)bitmap.close();fail(error);}
  };
  scheduler.install({
    draw(){
      if(!canDraw()||!input)return;
      try{
        const result=drawWebGl3DPresentation(input);
        if(result.status==='pending')return;
        // transferToImageBitmap discards the default buffer. A retained-picture
        // receipt refers to the host's old pixels, never that discarded buffer.
        if(result.reusedPixels&&!presented)throw Error('VIEWPORT_WORKER_NO_RETAINED_PICTURE');
        dirty=result.snapshot!==input.snapshot;
        const submission=result.presentationEpoch?submissions.get(result.presentationEpoch):undefined;
        if(submission===undefined)throw Error('VIEWPORT_WORKER_PICTURE_SUBMISSION');
        const picture={submission,snapshot:result.snapshot,regions:result.regions,
          width:canvas.width,height:canvas.height,reusedPixels:!!result.reusedPixels};
        if(awaiting!==undefined){held=picture;heldPictures++;}
        else publish(picture);
      }catch(error){fail(error);}
    },
    needsFrame:needs,
    canPrepare,
    prepare(){
      if(!canPrepare()||!input)return'idle';
      if(awaiting!==undefined)earlyPreparations++;
      const pending=webGlNeedsInputPresentation(canvas,input.inputPresentationRevision)?'idle':preparePendingWebGl3DPresentation(canvas,scheduler.token);
      const result=pending==='idle'?prepareWebGl3DPresentation(input):pending;
      if(awaiting!==undefined&&result==='ready')earlyReady++;
      return result;
    },
    failed:fail,
  });
  return {
    submit(value:ViewportWorkerDrawInput,submission=0){
      if(closed)throw Error('VIEWPORT_WORKER_PRESENTER_CLOSED');
      if(held)throw Error('VIEWPORT_WORKER_BACKBUFFER_HELD');
      if(!Number.isSafeInteger(submission)||submission<0)throw Error('VIEWPORT_WORKER_SUBMISSION');
      const epoch={};submissions.set(epoch,submission);
      input={...value,canvas,presentationOwner:scheduler.token,presentationEpoch:epoch};
      dirty=true;
      if(awaiting===undefined)scheduler.requestPreparation();
    },
    prepareBeforeAcknowledgement(value:number){
      if(closed)throw Error('VIEWPORT_WORKER_PRESENTER_CLOSED');
      if(awaiting===undefined||value!==awaiting||preparationCredit){
        const error=Error('VIEWPORT_WORKER_PREPARATION_CREDIT');fail(error);throw error;
      }
      preparationCredit=true;scheduler.requestPreparation();
    },
    acknowledge(value:number){
      if(closed)throw Error('VIEWPORT_WORKER_PRESENTER_CLOSED');
      if(awaiting===undefined||value!==awaiting){
        const error=Error('VIEWPORT_WORKER_PICTURE_ACK');fail(error);throw error;
      }
      awaiting=undefined;preparationCredit=false;
      if(held){const picture=held;held=undefined;heldTransfers++;publish(picture);}
      if(needs())scheduler.requestPreparation();
    },
    request(){
      if(closed)throw Error('VIEWPORT_WORKER_PRESENTER_CLOSED');
      if(awaiting===undefined&&input)scheduler.request();
    },
    get work(){return{closed,serial,awaiting:awaiting??null,hasInput:!!input,preparationCredit,earlyPreparations,earlyReady,
      held:!!held,heldPictures,heldTransfers,heldPixelBytes:held&&!held.reusedPixels?held.width*held.height*4:0};},
    dispose,
  };
}
