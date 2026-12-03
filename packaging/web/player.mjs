import {CanvasPort} from './platform/canvas.mjs';
import {StoragePort} from './platform/storage.mjs';
import {AudioPort} from './platform/audio.mjs';
import {connectInput} from './platform/input.mjs';
import {BrowserActions} from './interaction/browser.mjs';
export class BrowserPlayer {
  #worker;#canvas;#storage;#audio;#pending=new Map();#sequence=0;#closed=false;#closing=false;#disconnect;#queue=Promise.resolve();#queued=0;#state;#failure=null;#actions;
  constructor(canvas){this.element=canvas;}
  async open(bundle,wasmBytes){
    if(this.#worker||this.#closed)throw Error('WEB_ALREADY_OPEN');
    if(!(wasmBytes instanceof ArrayBuffer)||wasmBytes.byteLength>64*1024*1024)throw Error('WEB_WASM_LIMIT');
    try {
    this.#canvas=new CanvasPort(this.element,bundle.width,bundle.height);this.#audio=new AudioPort();this.#storage=new StoragePort();await this.#storage.open();
    this.#worker=new Worker('./worker.mjs',{type:'module'});this.#worker.onerror=e=>{this.#failure=e.message;for(const p of this.#pending.values())p.reject(Error(e.message));this.#pending.clear();};
    this.#worker.onmessage=({data})=>{
      if(this.#closed)return;
      if(data.kind==='reply'){const p=this.#pending.get(data.id);if(!p)return;this.#pending.delete(data.id);data.ok?p.resolve(data.value):p.reject(Error(data.error));}
      else if(data.kind==='frame'){this.#canvas.present(data.values);this.#worker.postMessage({kind:'frame-ack'});}
      else if(data.kind==='storage')this.#io(data.request);
      else if(data.kind==='failure')this.#failure=data.error;
      else if(data.kind==='log')console.info(data.text);
    };
    this.#state=await this.request({op:'boot',package:bundle,wasmBytes});
    this.#actions=new BrowserActions(bundle.inputBindings);
    const send=actions=>{if(actions.length)this.request({op:'input',actions}).catch(e=>{this.#failure=String(e)});return !!actions.length;};
    const release=()=>send(this.#actions.release());
    this.#disconnect=connectInput(this.element,{key:event=>send(this.#actions.event(event)),blur:release,
      visibility:visible=>{if(!visible){release();void this.#audio.background();}this.request({op:'visibility',visible}).catch(e=>{this.#failure=String(e)});},pagehide:()=>{void this.close()}});
    return this.observe();
    }catch(error){this.#failure=String(error);await this.close().catch(()=>{});throw error;}
  }
  request(request){
    if(this.#queued>=32)return Promise.reject(Error('WEB_QUEUE_LIMIT'));this.#queued++;
    // One in-flight owner command. This also orders release-before-background.
    const job=this.#queue.then(()=>new Promise((resolve,reject)=>{
      if(this.#closed||!this.#worker){reject(Error('WEB_PLAYER_CLOSED'));return;}
      if(this.#pending.size>=32){reject(Error('WEB_QUEUE_LIMIT'));return;}
      const id=++this.#sequence;const timeout=setTimeout(()=>{this.#pending.delete(id);reject(Error('WEB_REPLY_TIMEOUT'));},15000);
      this.#pending.set(id,{resolve:v=>{clearTimeout(timeout);resolve(v)},reject:e=>{clearTimeout(timeout);reject(e)}});this.#worker.postMessage({id,request},request.op==='boot'?[request.wasmBytes]:[]);
    })).finally(()=>{this.#queued--});this.#queue=job.catch(()=>{});return job;
  }
  async #io(request){
    let result;try{result=await this.#storage.execute(request);}catch(e){result={error:e.message??String(e)}}
    if(this.#closing||this.#closed)return;
    try{await this.request({op:'storage-complete',token:request.token,generation:request.generation,...result})}catch(e){this.#failure=String(e)}
  }
  unlock(event){return this.#audio.unlock(event)}
  async observe(){if(!this.#closed)this.#state=await this.request({op:'observe'});return {session:this.#state,canvas:this.#canvas?.observe(),audio:this.#audio?.observe(),failure:this.#failure,closed:this.#closed};}
  async close(){
    if(this.#closed||this.#closing)return;this.#closing=true;
    this.#disconnect?.();this.#disconnect=null;
    this.#storage?.close();let failure;
    try{this.#state=await this.request({op:'close'})}catch(e){failure=e}
    try{await this.#audio?.close()}catch(e){failure??=e}
    this.#canvas?.close();this.#worker?.terminate();this.#worker=null;this.#actions?.release();this.#closed=true;
    for(const p of this.#pending.values())p.reject(Error('WEB_PLAYER_CLOSED'));this.#pending.clear();
    if(failure)throw failure;return this.observe();
  }
}
