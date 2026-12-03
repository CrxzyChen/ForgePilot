import {ControllerGpuTimelineObserver as IntervalObserver} from './controller-gpu-timeline-observer.ts';

type StageWork = Parameters<IntervalObserver['begin']>[1];
type StageHandle = {gl:WebGL2RenderingContext;work:StageWork;first:ReturnType<IntervalObserver['begin']>;
  second?:ReturnType<IntervalObserver['begin']>;phase:0|1|2};

/** Diagnostic-only sequential intervals sharing a production completion fence. */
export class ControllerGpuStageObserver {
  private readonly deformation:IntervalObserver;
  private readonly gatherInterval:IntervalObserver;
  constructor(now:()=>number=()=>performance.now()) {
    this.deformation=new IntervalObserver(now);this.gatherInterval=new IntervalObserver(now);
  }
  start(){this.deformation.start();this.gatherInterval.start();}
  begin(gl:WebGL2RenderingContext,work:StageWork):StageHandle|undefined {
    const first=this.deformation.begin(gl,work);
    return first?{gl,work:{...work},first,phase:0}:undefined;
  }
  gather(handle:StageHandle|undefined){
    if(!handle)return;
    if(handle.phase!==0)throw Error('GPU_STAGE_GATHER_ORDER');
    this.deformation.end(handle.first);handle.phase=1;
    handle.second=this.gatherInterval.begin(handle.gl,handle.work);
  }
  end(handle:StageHandle|undefined){
    if(!handle)return;
    if(handle.phase!==1)throw Error('GPU_STAGE_END_ORDER');
    this.gatherInterval.end(handle.second);handle.phase=2;
  }
  fence(gl:WebGL2RenderingContext,id:number){this.deformation.fence(gl,id);this.gatherInterval.fence(gl,id);}
  poll(gl:WebGL2RenderingContext){this.deformation.poll(gl);this.gatherInterval.poll(gl);}
  cancel(handle:StageHandle|undefined){
    if(!handle)return;
    this.deformation.cancel(handle.first);this.gatherInterval.cancel(handle.second);
  }
  stop(){this.deformation.stop();this.gatherInterval.stop();}
  report(){return{version:'n08-controller-gpu-stages/1',deformation:this.deformation.report(),gather:this.gatherInterval.report(),
    scope:'SEQUENTIAL_DEFORMATION_AND_FIRST_GATHER_NOT_FULL_FRAME_OR_PHYSICAL_PRESENTATION'};}
}
