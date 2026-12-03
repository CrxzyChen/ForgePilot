/** Internal presentation fence. This never advances Runtime or publishes GPU
 * data by itself; the owning transaction must validate its whole actual output. */
export type ControllerGpuTransaction<T> = {
  validateAndPublish(): T;
  cancel(): void;
};
export class ControllerGpuCandidateError extends Error {
  constructor(readonly code: string, cause?: unknown) {
    super(code, cause === undefined ? undefined : {cause});
  }
}
export type ControllerGpuCandidateResult<T> =
  | {status:'pending'}
  | {status:'ready';value:T};

export class ControllerGpuCandidate<T> {
  private sync:WebGLSync|null=null;
  private closed=false;
  private readonly started:number;
  private polls=0;
  constructor(
    private readonly gl:WebGL2RenderingContext,
    readonly identity:string,
    private readonly transaction:ControllerGpuTransaction<T>,
    private readonly now:()=>number=()=>performance.now(),
    // Already-submitted main frames may be idle between polls. Animation output
    // transactions retain their original absolute submission deadline.
    private readonly timeoutPolicy:'submission'|'pending'='submission',
  ) {
    this.started=now();
    try{
      if(typeof identity!=='string'||!identity||identity.length>32768||!Number.isFinite(this.started))
        throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_IDENTITY_INVALID');
      if(gl.isContextLost())throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_DEVICE_LOST');
      this.sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if(!this.sync)throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_FENCE_UNAVAILABLE');
      gl.flush();
    }catch(error){this.cancel();throw error;}
  }
  report(){return{pending:!this.closed,polls:this.polls,blockingWaits:0,timeoutNanoseconds:0};}
  poll(identity:string):ControllerGpuCandidateResult<T>{
    if(this.closed)throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_CLOSED');
    try{
      if(identity!==this.identity)throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_STALE');
      if(this.gl.isContextLost())throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_DEVICE_LOST');
      const elapsed=this.now()-this.started;
      if(!Number.isFinite(elapsed)||elapsed<0||(elapsed>5000&&this.timeoutPolicy==='submission'))
        throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_COMPLETION_TIMEOUT');
      this.polls++;
      const status=this.gl.clientWaitSync(this.sync!,0,0);
      if(status===this.gl.TIMEOUT_EXPIRED){
        if(elapsed>5000)throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_COMPLETION_TIMEOUT');
        return{status:'pending'};
      }
      if(status!==this.gl.ALREADY_SIGNALED&&status!==this.gl.CONDITION_SATISFIED)
        throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_WAIT_FAILED');
      const error=this.gl.getError();
      if(error!==this.gl.NO_ERROR)
        throw new ControllerGpuCandidateError('CONTROLLER_GPU_CANDIDATE_GL_ERROR:'+error);
      // Fence cleanup also precedes publication: even an injected cleanup
      // failure cannot turn a failed candidate into visible output.
      this.releaseFence();
      const value=this.transaction.validateAndPublish();
      this.closed=true;
      return{status:'ready',value};
    }catch(error){this.cancel();throw error;}
  }
  private releaseFence(){if(this.sync){const sync=this.sync;this.sync=null;this.gl.deleteSync(sync);}}
  cancel(){
    if(this.closed)return;
    this.closed=true;
    try{this.releaseFence();}finally{this.transaction.cancel();}
  }
}
