import type {RuntimeRenderSnapshot} from '../../contracts/runtime-session-protocol.ts';
import {ViewportWorkerFrameEncoder,type ViewportWorkerIdentity} from './viewport-worker-content.ts';
import {nativeWorkerRenderBuffer} from '../../presentation/native-worker-controller-layout.ts';
import {createViewportPictureConsumer} from './viewport-worker-picture-consumer.ts';
import {prepareViewportWorkerResourcePacket,type ViewportWorkerAssetSet} from './viewport-worker-resource-packet.ts';
import type {ViewportWorkerCommand,ViewportWorkerReply,ViewportWorkerSubmission,ViewportWorkerView} from './viewport-worker-protocol.ts';
import {recordViewportWorkerPicture,forgetViewportWorkerPicture,recordViewportWorkerLifetime} from './viewport-worker-observation.ts';

export type ViewportWorkerPublished=Extract<ViewportWorkerReply,{kind:'picture'}>;
export type ViewportWorkerHostFrame<T>={snapshot:RuntimeRenderSnapshot;view:ViewportWorkerView;content:T};
export type ViewportWorkerRetirement={forced:boolean;reply?:Extract<ViewportWorkerReply,{kind:'closed'}>};
let epochSerial=0;

/** One resource/identity lifetime. The host retains original snapshots (including
 * observation metadata) and at most two submitted views plus the latest request.
 * Only presentation requests coalesce; native simulation/input remain upstream. */
export class ViewportWorkerClient<T> {
  readonly #epoch=++epochSerial;readonly #worker:Worker;readonly #encoder:ViewportWorkerFrameEncoder;
  readonly #abort=new AbortController();readonly #consumer:ReturnType<typeof createViewportPictureConsumer<ViewportWorkerPublished['picture']>>;
  readonly #sent=new Map<number,ViewportWorkerHostFrame<T>>();readonly #options;
  #latest:ViewportWorkerHostFrame<T>|undefined;#transport:RuntimeRenderSnapshot|undefined;
  #submission=0;#lastWireSubmission=0;#lastPicture=0;#ready=false;#waiting=false;#closed=false;
  #preparedSerial:number|undefined;
  #publishing:{frame:ViewportWorkerHostFrame<T>;reply:ViewportWorkerPublished}|undefined;
  #retirement:Promise<ViewportWorkerRetirement>|undefined;#retired:((value:ViewportWorkerRetirement)=>void)|undefined;
  #timeout:ReturnType<typeof setTimeout>|undefined;
  #preparation:Promise<void>=Promise.resolve();
  constructor(options:{
    canvas:HTMLCanvasElement;identity:ViewportWorkerIdentity;assets:ViewportWorkerAssetSet;
    overlay(frame:ViewportWorkerHostFrame<T>,reply:ViewportWorkerPublished):void;
    published(frame:ViewportWorkerHostFrame<T>,reply:ViewportWorkerPublished):void;
    failed(error:unknown):void;createWorker?:()=>Worker;prepareBeforeAck?:boolean;drawBeforeAck?:boolean;
  }){
    this.#options=options;this.#encoder=new ViewportWorkerFrameEncoder(options.identity);
    this.#consumer=createViewportPictureConsumer({canvas:options.canvas,clock:{frame:f=>window.requestAnimationFrame(f),cancelFrame:h=>window.cancelAnimationFrame(h)},
      overlay:()=>{const p=this.#publishing;if(!p)throw Error('VIEWPORT_WORKER_HOST_FRAME');options.overlay(p.frame,p.reply);},
      acknowledge:serial=>this.#published(serial),failed:error=>this.#fail(error)});
    try{this.#worker=options.createWorker?.()??new Worker(new URL('./viewport-render.worker.ts',import.meta.url),{type:'module'});}
    catch(error){this.#consumer.dispose();throw error;}
    this.#worker.onmessage=event=>this.#receive(event.data as ViewportWorkerReply);
    this.#worker.onerror=event=>this.#fail(Error(event.message));
    this.#worker.onmessageerror=()=>this.#fail(Error('VIEWPORT_WORKER_MESSAGE_DECODE'));
    this.#timeout=setTimeout(()=>this.#fail(Error('VIEWPORT_WORKER_INITIALIZATION_TIMEOUT')),30000);
    recordViewportWorkerLifetime({epoch:this.#epoch,phase:'started'});
    this.#preparation=prepareViewportWorkerResourcePacket(options.assets,this.#abort.signal).then(packet=>{
      try{if(!this.#closed)this.#post({version:'viewport-worker-channel/1',epoch:this.#epoch,kind:'init',identity:options.identity,resources:packet.resources,images:packet.images,
        ...(options.drawBeforeAck?{preparation:'draw-before-host-ack/1' as const}:options.prepareBeforeAck?{preparation:'before-host-ack/1' as const}:{})},packet.transfer);}
      finally{packet.close();}
    }).catch(error=>{if(!this.#closed)this.#fail(error);});
  }
  get work(){return{epoch:this.#epoch,ready:this.#ready,closed:this.#closed,waiting:this.#waiting,sent:this.#sent.size,queued:!!this.#latest,picture:this.#lastPicture};}
  submit(snapshot:RuntimeRenderSnapshot,view:ViewportWorkerView,content:T){
    if(this.#closed)throw Error('VIEWPORT_WORKER_CLIENT_CLOSED');
    this.#latest={snapshot,view,content};
    if(this.#publishing){try{this.#prepareNext();}catch(error){this.#fail(error);}return;}
    if(this.#ready&&!this.#waiting){
      try{const value=this.#take();if(value)this.#post({version:'viewport-worker-channel/1',epoch:this.#epoch,kind:'submit',value},this.#frameTransfer(value));}
      catch(error){this.#fail(error);}
    }
  }
  #frameTransfer(value:ViewportWorkerSubmission){const buffer=value.frame?nativeWorkerRenderBuffer(value.frame.render):undefined;return buffer?[buffer]:[];}
  #take():ViewportWorkerSubmission|undefined{
    const next=this.#latest;if(!next)return;this.#latest=undefined;
    let frame;
    if(!this.#transport||next.snapshot.sequence!==this.#transport.sequence){frame=this.#encoder.encode(next.snapshot,1);this.#transport=next.snapshot;}
    else if(next.snapshot.tick!==this.#transport.tick||next.snapshot.payload!==this.#transport.payload||next.snapshot.sessionId!==this.#transport.sessionId||next.snapshot.generation!==this.#transport.generation)
      throw Error('VIEWPORT_WORKER_REPLAYED_FRAME_CHANGED');
    // The last accepted submission can still be the GPU candidate. Keep its
    // original host snapshot until the next picture identifies what was drawn.
    for(const key of this.#sent.keys())if(key!==this.#lastWireSubmission)this.#sent.delete(key);
    const submission=++this.#submission;this.#lastWireSubmission=submission;this.#sent.set(submission,next);this.#waiting=true;
    return{submission,frame,view:next.view};
  }
  #post(command:ViewportWorkerCommand,transfer:Transferable[]=[]){this.#worker.postMessage(command,transfer);}
  #prepareNext(){
    const serial=this.#publishing?.reply.picture.serial;
    if(!(this.#options.prepareBeforeAck||this.#options.drawBeforeAck)||serial===undefined||this.#preparedSerial===serial||this.#closed)return;
    const value=this.#take();if(!value)return;
    this.#preparedSerial=serial;
    this.#post({version:'viewport-worker-channel/1',epoch:this.#epoch,kind:'prepare-next',serial,value},this.#frameTransfer(value));
  }
  #receive(reply:ViewportWorkerReply){
    const bitmap=reply.kind==='picture'?reply.picture?.bitmap:undefined;
    if(this.#closed){
      bitmap?.close();
      if(reply.version==='viewport-worker-channel/1'&&reply.epoch===this.#epoch&&reply.kind==='closed')this.#finishRetirement({forced:false,reply});
      return;
    }
    try{
      if(reply.version!=='viewport-worker-channel/1'||reply.epoch!==this.#epoch)throw Error('VIEWPORT_WORKER_REPLY_EPOCH');
      if(reply.kind==='failed')throw Error(reply.message);
      if(reply.kind==='ready'){
        if(this.#ready)throw Error('VIEWPORT_WORKER_DUPLICATE_READY');this.#ready=true;clearTimeout(this.#timeout);this.#timeout=undefined;
        const value=this.#take();if(value)this.#post({version:'viewport-worker-channel/1',epoch:this.#epoch,kind:'submit',value},this.#frameTransfer(value));
      }else if(reply.kind==='picture'){
        if(this.#publishing||!this.#ready||reply.picture.serial!==this.#lastPicture+1)throw Error('VIEWPORT_WORKER_PICTURE_ORDER');
        const p=reply.picture,frame=this.#sent.get(p.submission);
        if(!frame||p.sessionId!==frame.snapshot.sessionId||p.generation!==frame.snapshot.generation||p.tick!==frame.snapshot.tick||p.sequence!==frame.snapshot.sequence||
            p.width!==Math.max(1,Math.round(frame.view.width*frame.view.pixelRatio))||p.height!==Math.max(1,Math.round(frame.view.height*frame.view.pixelRatio)))throw Error('VIEWPORT_WORKER_PUBLISHED_IDENTITY');
        this.#publishing={frame,reply};this.#waiting=true;this.#consumer.accept(p);this.#prepareNext();
      }else throw Error('VIEWPORT_WORKER_REPLY_KIND');
    }catch(error){if(bitmap?.width)bitmap.close();this.#fail(error);}
  }
  #published(serial:number){
    const p=this.#publishing;if(!p||p.reply.picture.serial!==serial)throw Error('VIEWPORT_WORKER_PUBLISHED_ACK');
    recordViewportWorkerPicture(this.#options.canvas,{epoch:this.#epoch,serial,tick:p.frame.snapshot.tick,work:p.reply.work,visibility:p.reply.visibility,context:p.reply.context});
    this.#options.published(p.frame,p.reply);
    if(this.#closed)return;
    // Early preparation already spent this picture's successor credit. Its
    // snapshot must remain outstanding until the Worker identifies that picture;
    // newer views stay coalesced instead of also riding the acknowledgement.
    const prepared=this.#preparedSerial===serial;
    this.#lastPicture=serial;this.#publishing=undefined;this.#waiting=prepared;
    for(const key of this.#sent.keys())if(key!==this.#lastWireSubmission)this.#sent.delete(key);
    const next=prepared?undefined:this.#take();this.#post({version:'viewport-worker-channel/1',epoch:this.#epoch,kind:'ack',serial,next},next?this.#frameTransfer(next):[]);
  }
  #fail(error:unknown){if(this.#closed)return;void this.retire();this.#options.failed(error);}
  retire():Promise<ViewportWorkerRetirement>{
    if(this.#retirement)return this.#retirement;
    this.#retirement=new Promise(resolve=>{this.#retired=resolve;});this.#closed=true;this.#ready=false;this.#waiting=false;
    this.#abort.abort();this.#consumer.dispose();this.#sent.clear();this.#latest=undefined;this.#transport=undefined;this.#publishing=undefined;
    forgetViewportWorkerPicture(this.#options.canvas);
    clearTimeout(this.#timeout);this.#timeout=setTimeout(()=>this.#finishRetirement({forced:true}),2000);
    try{this.#post({version:'viewport-worker-channel/1',epoch:this.#epoch,kind:'close'});}catch{this.#finishRetirement({forced:true});}
    return this.#retirement;
  }
  #finishRetirement(value:ViewportWorkerRetirement){
    if(!this.#retired)return;clearTimeout(this.#timeout);this.#timeout=undefined;
    this.#worker.onmessage=null;this.#worker.onerror=null;this.#worker.onmessageerror=null;this.#worker.terminate();
    const done=this.#retired;this.#retired=undefined;
    const complete=()=>{
      recordViewportWorkerLifetime({epoch:this.#epoch,phase:'retired',forced:value.forced,reply:value.reply});done(value);
    };
    void this.#preparation.then(complete,complete);
  }
}
