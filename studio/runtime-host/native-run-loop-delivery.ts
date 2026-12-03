import {ProjectError} from '../contracts/project.ts';

export const RUN_LOOP_DELIVERY_LIMITS = Object.freeze({count:64,bytes:64*1024*1024,message:4*1024*1024,timeoutMs:5000});

/** Bounded cumulative credit for an already admitted stream. This owns only
 * delivery metadata, never authority, presentation payloads or a Tick clock. */
export class NativeRunLoopDelivery {
  readonly #pending = new Map<number,{bytes:number;at:number}>();
  readonly #fail: (error: ProjectError) => void;
  #issued = 0;
  #acknowledged = 0;
  #bytes = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failure: ProjectError | undefined;
  #waiters: Array<{resolve():void;reject(error:unknown):void}> = [];
  constructor(fail: (error: ProjectError) => void) {this.#fail=fail;}
  get residency() {return{messages:this.#pending.size,bytes:this.#bytes,timers:Number(this.#timer!==undefined),waiters:this.#waiters.length};}
  get issued() {return this.#issued;}
  #error(code: string, detail: string): never {
    const error=new ProjectError(code,detail);this.abandon(error);throw error;
  }
  issue(serial: number, bytes: number) {
    if(this.#failure)throw this.#failure;
    if(serial!==this.#issued+1 || !Number.isSafeInteger(serial))this.#error('NATIVE_RUN_DELIVERY_ORDER','Nonconsecutive commit publication.');
    if(!Number.isSafeInteger(bytes)||bytes<1||bytes>RUN_LOOP_DELIVERY_LIMITS.message||
      this.#pending.size>=RUN_LOOP_DELIVERY_LIMITS.count||this.#bytes+bytes>RUN_LOOP_DELIVERY_LIMITS.bytes)
      this.#error('NATIVE_RUN_DELIVERY_LIMIT','Run-loop publication credit exhausted.');
    this.#pending.set(serial,{bytes,at:performance.now()});this.#issued=serial;this.#bytes+=bytes;this.#watch();
  }
  acknowledge(through: number) {
    if(this.#failure)throw this.#failure;
    if(!Number.isSafeInteger(through)||through<=this.#acknowledged||through>this.#issued)
      this.#error('NATIVE_RUN_DELIVERY_ACK','Invalid cumulative publication credit.');
    for(const [serial,row] of this.#pending){if(serial>through)break;this.#bytes-=row.bytes;this.#pending.delete(serial);}
    this.#acknowledged=through;
    if(!this.#pending.size){clearTimeout(this.#timer);this.#timer=undefined;for(const waiter of this.#waiters)waiter.resolve();this.#waiters=[];}
  }
  drained(): Promise<void> {
    if(this.#failure)return Promise.reject(this.#failure);
    if(!this.#pending.size)return Promise.resolve();
    if(this.#waiters.length>=16)return Promise.reject(new ProjectError('NATIVE_RUN_DELIVERY_WAITERS','Delivery wait capacity exceeded.'));
    return new Promise((resolve,reject)=>this.#waiters.push({resolve,reject}));
  }
  #watch() {
    if(this.#timer||!this.#pending.size)return;
    const remaining=RUN_LOOP_DELIVERY_LIMITS.timeoutMs-(performance.now()-this.#pending.values().next().value!.at);
    this.#timer=setTimeout(()=>{
      this.#timer=undefined;
      const first=this.#pending.values().next().value;
      if(first&&performance.now()-first.at>=RUN_LOOP_DELIVERY_LIMITS.timeoutMs){
        const error=new ProjectError('NATIVE_RUN_DELIVERY_TIMEOUT','Committed publication delivery is unconfirmed.');
        this.abandon(error);this.#fail(error);
      }else this.#watch();
    },Math.max(1,remaining));
    this.#timer.unref();
  }
  abandon(error: ProjectError) {
    this.#failure??=error;clearTimeout(this.#timer);this.#timer=undefined;
    for(const waiter of this.#waiters)waiter.reject(this.#failure);
    this.#waiters=[];this.#pending.clear();this.#bytes=0;
  }
}
