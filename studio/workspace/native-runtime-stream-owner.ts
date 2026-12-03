import {ProjectError} from '../contracts/project.ts';
import type {NativeInput} from '../contracts/session-data.ts';
import type {NativeSessionHost} from './session-host-service.ts';
import type {NativeRunLoopAdmission, NativeRunLoopPersistenceReport} from '../runtime-host/native-project-session.ts';
import type {RunLoopInput} from '../runtime-host/adapters/native-run-loop-session-client.ts';
import type {NativeStudioInputAudit} from '../runtime-host/native-studio-input-audit.ts';
import type {NativeInputRecording} from '../runtime-host/native-input-recording.ts';

/** One controller session's input ownership and commit accounting. Native owns
 * Tick admission; this consumer never dispatches the following continuous Tick. */
export class NativeRuntimeStreamOwner {
  readonly #host: NativeSessionHost;
  readonly #audit: NativeStudioInputAudit;
  readonly #recording: NativeInputRecording | undefined;
  readonly #inputs = new Map<number,{receipt:RunLoopInput;sequence:number}>();
  readonly #pending = new Set<Promise<unknown>>();
  #ordinary = 0;
  #releases = 0;
  #unconfirmedAdmissions = 0;
  #maintaining = false;
  #observationDone: Promise<void> | undefined;
  #retiring = false;
  #failure: unknown;
  #retirement: Promise<void> | undefined;
  readonly #failed: (error:unknown)=>void;
  constructor(host:NativeSessionHost,audit:NativeStudioInputAudit,recording:NativeInputRecording|undefined,
    callbacks:{commit(value:NativeRunLoopAdmission):void;paused(value:unknown):void;failed(error:unknown):void}) {
    this.#host=host;this.#audit=audit;this.#recording=recording;this.#failed=error=>callbacks.failed(error);
    host.installRunLoopConsumer({
      commit:value=>{
        const sequences=value.inputs.map(input=>{
          const owned=this.#inputs.get(input.token);
          if(!owned||owned.receipt.tick!==input.tick||owned.receipt.release!==input.release)
            throw new ProjectError('NATIVE_STREAM_INPUT_RECEIPT','No controller ownership for applied input.');
          return owned.sequence;
        });
        this.#recording?.commit(value.summary.start_tick,[value.inputs.map(i=>i.input)],value.summary.committedTicks);
        this.#audit.apply(sequences,value.summary.start_tick);
        for(const input of value.inputs)this.#remove(input.token);
        callbacks.commit(value);
      },
      paused:value=>callbacks.paused(value),
      failed:error=>{this.#fail(error);},
    });
  }
  get pendingInputs(){return this.#inputs.size;}
  get admitting(){return this.#pending.size;}
  get maintaining(){return this.#maintaining;}
  get retiring(){return this.#retiring;}
  get work(){return{version:'native-controller-stream/1' as const,pendingInputs:this.#inputs.size,
    admitting:this.#pending.size,ordinary:this.#ordinary,releases:this.#releases,
    unconfirmedAdmissions:this.#unconfirmedAdmissions,maintaining:this.#maintaining,retiring:this.#retiring};}
  queuedFrames(){
    const frames=new Map<number,NativeInput[]>();
    for(const {receipt} of this.#inputs.values()){
      const frame=frames.get(receipt.tick)??[];frame.push(structuredClone(receipt.input));frames.set(receipt.tick,frame);
    }
    return [...frames].sort(([a],[b])=>a-b).map(([tick,frame])=>({tick,frame}));
  }
  #remove(token:number){
    const row=this.#inputs.get(token);if(!row)throw new ProjectError('NATIVE_STREAM_INPUT_RECEIPT','Unknown input token.');
    this.#inputs.delete(token);if(row.receipt.release)this.#releases--;else this.#ordinary--;
  }
  #fail(error:unknown){
    this.#failure??=error;this.#audit.uncertain([...this.#inputs.values()].map(i=>i.sequence),'native-stream-outcome-unavailable');
    try{this.#failed(error);}finally{void this.retire().catch(()=>{});}
  }
  input(input:NativeInput,source:string,value:number|boolean,release=false,targetTick?:number){
    if(this.#retiring||this.#failure)throw new ProjectError('NATIVE_LIFECYCLE_CLOSED','Input owner is unavailable.');
    if(this.#maintaining)throw new ProjectError('NATIVE_RUN_LOOP_BUSY','Persistence owns the input boundary.');
    if((release?this.#releases:this.#ordinary)>=256||this.#pending.size>=(release?272:16)){
      const error=new ProjectError('NATIVE_INPUT_QUEUE_LIMIT','Controller input reservation is full.');
      if(release)this.#fail(error);throw error;
    }
    if(release)this.#releases++;else this.#ordinary++;
    const pending=(async()=>{
      let receipt:RunLoopInput;
      try{receipt=await this.#host.queueRunLoopInput(input,release,targetTick);}
      catch(error){
        if(release)this.#releases--;else this.#ordinary--;
        const code=(error as {code?:string})?.code??'';
        // These replies prove no native acceptance. All transport failures,
        // invalid receipts and unknown errors remain unresolved admissions.
        if(!['RUN_INPUT_TARGET','RUN_INPUT_CAPACITY','RUN_INPUT_TICK_CAPACITY','SDK_INPUT_INVALID',
          'RUN_INPUT_TOKEN','RUN_RELEASE_VALUE','NATIVE_LIFECYCLE_INPUT'].includes(code)){
          this.#unconfirmedAdmissions++;this.#fail(error);
        }
        throw error;
      }
      const sequence=this.#audit.accept(receipt.tick,input.action,value,source);
      this.#audit.submit([sequence],receipt.tick);
      this.#inputs.set(receipt.token,{receipt,sequence});
      return{receipt,sequence};
    })();
    this.#pending.add(pending);void pending.finally(()=>this.#pending.delete(pending)).catch(()=>{});
    return pending;
  }
  async joinAdmissions(){await Promise.allSettled(this.#pending);}
  async observe(components:Parameters<NativeSessionHost['observeNative']>[0]) {
    if(this.#maintaining||this.#retiring)throw new ProjectError('NATIVE_RUN_LOOP_BUSY','Input boundary is already owned.');
    this.#maintaining=true;
    let finish!:()=>void;
    this.#observationDone=new Promise(resolve=>{finish=resolve;});
    try{
      await this.joinAdmissions();if(this.#failure)throw this.#failure;
      const cancelled=await this.#host.cancelRunLoopInputs();
      let result:Awaited<ReturnType<NativeSessionHost['observeNative']>>|undefined,error:unknown;
      try{result=await this.#host.observeNative(components);}catch(cause){error=cause;}
      for(let index=0;index<cancelled.length;index++){
        const previous=cancelled[index]!;
        if(this.#retiring){
          this.#cancel(cancelled.slice(index),'stopped-before-apply');
          throw new ProjectError('NATIVE_LIFECYCLE_CLOSED','Observation retired before re-admission.');
        }
        const row=this.#inputs.get(previous.token);
        if(!row)throw new ProjectError('NATIVE_STREAM_INPUT_RECEIPT','Observation cancelled an unknown input.');
        const current=await this.#host.queueRunLoopInput(previous.input,previous.release,previous.tick);
        this.#inputs.delete(previous.token);this.#inputs.set(current.token,{receipt:current,sequence:row.sequence});
      }
      if(error)throw error;
      return result!;
    }catch(error){
      if(!(this.#retiring&&error instanceof ProjectError&&error.code==='NATIVE_LIFECYCLE_CLOSED'))this.#fail(error);
      throw error;
    }finally{this.#maintaining=false;this.#observationDone=undefined;finish();}
  }
  async servicePersistence():Promise<NativeRunLoopPersistenceReport>{
    if(this.#maintaining||this.#retiring)throw new ProjectError('NATIVE_RUN_LOOP_BUSY','Input boundary is already owned.');
    this.#maintaining=true;
    try{
      await this.joinAdmissions();if(this.#failure)throw this.#failure;
      const report=await this.#host.serviceRunLoopPersistence();
      for(const {previous,current} of report.requeued){
        const row=this.#inputs.get(previous.token);
        if(!row||row.receipt.tick!==previous.tick||current.tick!==previous.tick||current.release!==previous.release)
          throw new ProjectError('NATIVE_STREAM_INPUT_RECEIPT','Input re-admission does not match controller ownership.');
        this.#inputs.delete(previous.token);this.#inputs.set(current.token,{receipt:current,sequence:row.sequence});
      }
      this.#cancel(report.cancelled,'world-replaced');
      if(report.status==='replaced')this.#recording?.invalidate('WORLD_REPLACED');
      return report;
    }catch(error){this.#fail(error);throw error;}
    finally{this.#maintaining=false;}
  }
  #cancel(inputs:RunLoopInput[],reason:string){
    for(const input of inputs){
      const row=this.#inputs.get(input.token);
      if(!row||row.receipt.tick!==input.tick)throw new ProjectError('NATIVE_STREAM_INPUT_RECEIPT','Unknown cancellation.');
      this.#audit.cancel([row.sequence],reason);this.#remove(input.token);
    }
  }
  retire():Promise<void>{
    this.#retiring=true;
    this.#retirement??=(async()=>{
      try{
        await this.joinAdmissions();
        // Observation temporarily owns native cancellation receipts. Let it
        // settle those receipts before close reports the remaining inputs.
        await this.#observationDone;
        await this.#host.close('retire-compiler');
        const retirement=this.#host.runLoopRetirement;
        if(retirement)this.#cancel(retirement.cancelled,'stopped-before-apply');
        if(this.#inputs.size){
          if(retirement)throw new ProjectError('NATIVE_STREAM_RETIREMENT','Confirmed retirement omitted input ownership.');
          this.#audit.uncertain([...this.#inputs.values()].map(i=>i.sequence),'retired-without-native-outcome');
        }
      }finally{this.#audit.stop();}
    })().catch(error=>{this.#retirement=undefined;throw error;});
    return this.#retirement;
  }
}
