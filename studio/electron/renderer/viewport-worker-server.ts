import {ViewportWorkerResourceOwner,ViewportWorkerFrameOwner} from './viewport-worker-content.ts';
import {ViewportWorkerImageOwner} from './viewport-worker-images.ts';
import {createViewportWorkerPresenter,type ViewportWorkerDrawInput} from './viewport-worker-presenter.ts';
import {webGlSelectedAnimationWork,webGlVisibilityLastFrameWork} from './webgl3d-renderer.ts';
import {drawWebGl2d} from './webgl2d-sprites.ts';
import type {ViewportWorkerCommand,ViewportWorkerReply,ViewportWorkerSubmission} from './viewport-worker-protocol.ts';
import type {ViewportPresentationClock} from './viewport-presentation-scheduler.ts';
import type {RuntimeRenderSnapshot} from '../../contracts/runtime-session-protocol.ts';

/** One dedicated Worker lifetime. A failed decoder/session is never resumed. */
export function createViewportWorkerServer(options:{clock:ViewportPresentationClock;send(reply:ViewportWorkerReply,transfer?:Transferable[]):void}){
  const resources=new ViewportWorkerResourceOwner(),images=new ViewportWorkerImageOwner();
  let epoch:number|undefined,closed=false,frames:ViewportWorkerFrameOwner|undefined,presenter:ReturnType<typeof createViewportWorkerPresenter>|undefined;
  let snapshot:RuntimeRenderSnapshot|undefined,submission=0,pictures=0,frameCount=0,canvas:OffscreenCanvas|undefined;
  let earlyPreparation=false,preparedSerial:number|undefined;
  const send=(reply:ViewportWorkerReply)=>options.send(reply);
  const dispose=()=>{
    if(closed)return;closed=true;
    try{presenter?.dispose();}finally{frames?.dispose();resources.dispose();images.dispose();snapshot=undefined;presenter=undefined;frames=undefined;}
  };
  const fail=(error:unknown)=>{if(closed)return;try{dispose();}finally{if(epoch!==undefined)send({version:'viewport-worker-channel/1',epoch,kind:'failed',message:error instanceof Error?error.message:String(error)});}};
  const submit=(value:ViewportWorkerSubmission)=>{
    if(!presenter||!frames||!canvas)throw Error('VIEWPORT_WORKER_NOT_INITIALIZED');
    if(presenter.work.held)throw Error('VIEWPORT_WORKER_BACKBUFFER_HELD');
    if(!Number.isSafeInteger(value.submission)||value.submission<=submission)throw Error('VIEWPORT_WORKER_SUBMISSION_ORDER');
    const v=value.view;
    if(!v||Object.keys(v).some(k=>!['width','height','pixelRatio','showBounds','weightBoneId','collectHitRegions','editorNavigation','selected2d','inputPresentationRevision'].includes(k))||
        !Number.isSafeInteger(v.width)||v.width<1||!Number.isSafeInteger(v.height)||v.height<1||!Number.isFinite(v.pixelRatio)||v.pixelRatio<=0||
        !Number.isSafeInteger(Math.round(v.width*v.pixelRatio))||!Number.isSafeInteger(Math.round(v.height*v.pixelRatio))||typeof v.selected2d!=='boolean')throw Error('VIEWPORT_WORKER_VIEW');
    if((v.showBounds!==undefined&&typeof v.showBounds!=='boolean')||(v.collectHitRegions!==undefined&&typeof v.collectHitRegions!=='boolean')||
        (v.inputPresentationRevision!==undefined&&(typeof v.inputPresentationRevision!=='string'||!v.inputPresentationRevision||v.inputPresentationRevision.length>32768))||
        (v.weightBoneId!==undefined&&(typeof v.weightBoneId!=='string'||v.weightBoneId.length>32768))||
        (v.editorNavigation&&(Object.keys(v.editorNavigation).sort().join()!=='distance,panX,panY,pitch,yaw'||Object.values(v.editorNavigation).some(n=>!Number.isFinite(n))||v.editorNavigation.distance<=0)))throw Error('VIEWPORT_WORKER_VIEW');
    if(value.frame){snapshot=frames.accept(value.frame,resources);frameCount++;}
    if(!snapshot)throw Error('VIEWPORT_WORKER_NO_FRAME');
    const r=resources.current(1),current=snapshot,surface=canvas;
    const input:ViewportWorkerDrawInput={...v,snapshot:current,modelResources:r.models,animationResources:r.animations,assetSources:r.assetSources,images:images.materials};
    if(v.selected2d){
      const camera=current.payload.cameras.find(c=>c.space==='2d'&&c.primary)??current.payload.cameras.find(c=>c.space==='2d'),height=camera?.orthographicHeight??18;
      input.drawSelected2dOverlay=()=>drawWebGl2d({canvas:surface,snapshot:current,width:v.width,height:v.height,pixelRatio:v.pixelRatio,
        view:{center:camera?.transform2d?.position??[16,9],width:height*v.width/v.height,height,viewBasis:camera?.viewBasis2d??[1,0,0,1]},images:images.sprites,overlayIntoCurrentFrame:true});
    }
    submission=value.submission;presenter.submit(input,submission);
  };
  return {
    receive(command:ViewportWorkerCommand){
      try{
        if(command.version!=='viewport-worker-channel/1'||!Number.isSafeInteger(command.epoch)||command.epoch<1)throw Error('VIEWPORT_WORKER_CHANNEL_VERSION');
        if(epoch===undefined)epoch=command.epoch;
        if(command.epoch!==epoch)throw Error('VIEWPORT_WORKER_CHANNEL_EPOCH');
        if(command.kind==='close'){
          dispose();send({version:'viewport-worker-channel/1',epoch,kind:'closed',frames:frameCount,submissions:submission,pictures,resources:resources.work,images:images.work});return;
        }
        if(closed)throw Error('VIEWPORT_WORKER_CHANNEL_CLOSED');
        if(command.kind==='init'){
          if(presenter)throw Error('VIEWPORT_WORKER_ALREADY_INITIALIZED');
          if(command.preparation!==undefined&&command.preparation!=='before-host-ack/1'&&command.preparation!=='draw-before-host-ack/1')throw Error('VIEWPORT_WORKER_PREPARATION_CAPABILITY');
          earlyPreparation=command.preparation!==undefined;
          resources.install(command.resources);images.install(command.images,1,resources.current(1).assetSources,resources.work.decodedBytes);
          frames=new ViewportWorkerFrameOwner(command.identity);canvas=new OffscreenCanvas(1,1);
          const context=canvas.getContext('webgl2',{antialias:true,alpha:false,preserveDrawingBuffer:true,desynchronized:false});
          if(!context)throw Error('VIEWPORT_WORKER_CONTEXT_UNAVAILABLE');
          const attributes=context.getContextAttributes();
          presenter=createViewportWorkerPresenter({canvas,clock:options.clock,drawBeforeAck:command.preparation==='draw-before-host-ack/1',publish(p){
            const {snapshot:drawn,...picture}=p;
            pictures++;
            options.send({version:'viewport-worker-channel/1',epoch:epoch!,kind:'picture',picture:{...picture,sessionId:drawn.sessionId,generation:drawn.generation,sequence:drawn.sequence,tick:drawn.tick},
              context:{attributes,lost:context.isContextLost(),width:context.drawingBufferWidth,height:context.drawingBufferHeight},
              work:webGlSelectedAnimationWork(canvas!),visibility:webGlVisibilityLastFrameWork(canvas!)},p.bitmap?[p.bitmap]:[]);
          },failed:fail});
          send({version:'viewport-worker-channel/1',epoch,kind:'ready'});
        }else if(command.kind==='prepare-next'){
          if(!earlyPreparation||!presenter||presenter.work.awaiting===null||command.serial!==presenter.work.awaiting||preparedSerial===command.serial)
            throw Error('VIEWPORT_WORKER_PREPARATION_CREDIT');
          submit(command.value);preparedSerial=command.serial;presenter.prepareBeforeAcknowledgement(command.serial);
        }else if(command.kind==='submit')submit(command.value);
        else if(command.kind==='ack'){
          if(command.next)submit(command.next);
          if(!presenter)throw Error('VIEWPORT_WORKER_NOT_INITIALIZED');presenter.acknowledge(command.serial);
        }else throw Error('VIEWPORT_WORKER_CHANNEL_COMMAND');
      }catch(error){fail(error);}
    },
    dispose,
  };
}
