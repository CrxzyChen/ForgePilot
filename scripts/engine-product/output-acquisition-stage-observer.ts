type Token = {id:number;start:number;last:number;waitStart?:number;waitMs:number;phases:Record<string,number>;requests:number};
export class OutputAcquisitionStageObserver {
  private enabled=false;
  private begun=0;
  private evicted=0;
  private failed=0;
  private rows:unknown[]=[];
  private live=new Set<Token>();
  private readonly now:()=>number;
  constructor(now:()=>number=()=>performance.now()){this.now=now;}
  start(){if(this.enabled||this.begun)throw Error('ACQUIRE_TRACE_ALREADY_STARTED');this.enabled=true;}
  begin(requests:number):Token|undefined{
    if(!this.enabled)return;
    if(this.live.size>=16)throw Error('ACQUIRE_TRACE_CAPACITY');
    const at=this.now(),t:Token={id:++this.begun,start:at,last:at,waitMs:0,phases:{},requests};this.live.add(t);return t;
  }
  mark(t:Token|undefined,name:string){
    if(!t)return;if(!this.live.has(t)||t.waitStart!==undefined)throw Error('ACQUIRE_TRACE_PHASE_STATE');
    const at=this.now();if(at<t.last)throw Error('ACQUIRE_TRACE_CLOCK');
    t.phases[name]=(t.phases[name]??0)+at-t.last;t.last=at;
  }
  pause(t:Token|undefined){if(!t)return;this.mark(t,'yield_overhead');t.waitStart=t.last;}
  resume(t:Token|undefined){
    if(!t)return;if(!this.live.has(t)||t.waitStart===undefined)throw Error('ACQUIRE_TRACE_RESUME');
    const at=this.now();if(at<t.waitStart)throw Error('ACQUIRE_TRACE_CLOCK');t.waitMs+=at-t.waitStart;t.waitStart=undefined;t.last=at;
  }
  finish(t:Token|undefined,completed:boolean,reused=false){
    if(!t)return;if(t.waitStart!==undefined)this.resume(t);this.mark(t,reused?'reuse_leases':'publish_cleanup');
    const elapsed=t.last-t.start,active=Object.values(t.phases).reduce((a,b)=>a+b,0);
    if(Math.abs(elapsed-active-t.waitMs)>.001)throw Error('ACQUIRE_TRACE_CONSERVATION');
    this.live.delete(t);if(!completed)this.failed++;
    if(this.rows.length===128){this.rows.shift();this.evicted++;}
    this.rows.push({id:t.id,requests:t.requests,completed,reused,elapsedMs:elapsed,activeMs:active,waitMs:t.waitMs,phases:{...t.phases}});
  }
  stop(){this.enabled=false;return this.report();}
  report(){return{begun:this.begun,evicted:this.evicted,failed:this.failed,rows:structuredClone(this.rows),active:[...this.live].map(t=>({id:t.id,requests:t.requests,waiting:t.waitStart!==undefined})),scope:'LAST128_ACQUISITIONS_CPU_SCOPES_EXCLUDING_GENERATOR_YIELD_WAIT_NOT_FULL_FRAME'};}
}
