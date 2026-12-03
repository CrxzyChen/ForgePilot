type Ext={TIME_ELAPSED_EXT:number;GPU_DISJOINT_EXT:number};
const stages=['clear-shadow','main-setup','main-draw','overlay-composite']as const;
type Stage=typeof stages[number];
type Interval={stage:Stage;beginMs:number;endMs?:number;nanoseconds?:number;resultAtMs?:number};
type Frame={id:number;tick:number;stages:Interval[];fenceAtMs?:number;readyAtMs?:number;pendingPolls:number};
type Handle={gl:WebGL2RenderingContext;ext:Ext;row:Frame;queries:Array<{query:WebGLQuery;row:Interval;ended:boolean}>;ended:boolean};
/** Bounded diagnostic only. No extra fences, timers, waits or visible mutations. */
export class MainFrameGpuObserver{
  private status='IDLE';private rows:Frame[]=[];private handles=new Set<Handle>();
  private ended=new WeakMap<WebGL2RenderingContext,Handle>();private byId=new Map<number,Handle>();
  private created=0;private deleted=0;private errors:string[]=[];
  private readonly limit:number;private readonly now:()=>number;
  constructor(limit=128,now=()=>performance.now()){this.limit=limit;this.now=now;}
  start(){if(this.status!=='IDLE')throw Error('MAIN_GPU_ALREADY_STARTED');this.status='COLLECTING';}
  state(){return{status:this.status,frames:this.rows.length,live:this.created-this.deleted};}
  private remove(h:Handle){
    for(const q of h.queries){if(!q.ended&&h.gl.getQuery(h.ext.TIME_ELAPSED_EXT,h.gl.CURRENT_QUERY)===q.query)h.gl.endQuery(h.ext.TIME_ELAPSED_EXT);h.gl.deleteQuery(q.query);this.deleted++;}
    h.queries=[];this.handles.delete(h);
  }
  private invalid(message:string){this.status='INVALID';this.errors.push(message);for(const h of this.handles)this.remove(h);}
  private check(gl:WebGL2RenderingContext,ext:Ext){if(gl.isContextLost()||gl.getParameter(ext.GPU_DISJOINT_EXT)){this.invalid('MAIN_GPU_LOST_OR_DISJOINT');return false;}return true;}
  private open(h:Handle,stage:Stage){
    if(h.gl.getQuery(h.ext.TIME_ELAPSED_EXT,h.gl.CURRENT_QUERY)){this.invalid('MAIN_GPU_FOREIGN_QUERY');return;}
    const query=h.gl.createQuery();if(!query){this.invalid('MAIN_GPU_ALLOCATION');return;}
    const row:Interval={stage,beginMs:this.now()};h.row.stages.push(row);h.queries.push({query,row,ended:false});this.created++;
    h.gl.beginQuery(h.ext.TIME_ELAPSED_EXT,query);
  }
  begin(gl:WebGL2RenderingContext,tick:number):Handle|undefined{
    if(this.status!=='COLLECTING'||this.rows.length>=this.limit)return;
    if(!Number.isSafeInteger(tick)||tick<0){this.invalid('MAIN_GPU_TICK');return;}
    const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')as Ext|null;
    if(!ext){this.status='UNAVAILABLE';return;}
    if(!this.check(gl,ext))return;
    if(this.handles.size>=4){this.invalid('MAIN_GPU_LIVE_CAPACITY');return;}
    const row:Frame={id:this.rows.length+1,tick,stages:[],pendingPolls:0},h:Handle={gl,ext,row,queries:[],ended:false};
    this.rows.push(row);this.handles.add(h);this.byId.set(row.id,h);this.open(h,stages[0]);return h;
  }
  private close(h:Handle){
    if(!this.handles.has(h)||this.status!=='COLLECTING')return false;
    const q=h.queries.at(-1);
    if(!q||q.ended||!this.check(h.gl,h.ext))return false;
    if(h.gl.getQuery(h.ext.TIME_ELAPSED_EXT,h.gl.CURRENT_QUERY)!==q.query){this.invalid('MAIN_GPU_QUERY_OWNER');return false;}
    h.gl.endQuery(h.ext.TIME_ELAPSED_EXT);q.ended=true;q.row.endMs=this.now();return true;
  }
  next(h:Handle|undefined,stage:Stage){
    if(!h||this.status!=='COLLECTING')return;
    if(stages[h.row.stages.length]!==stage){this.invalid('MAIN_GPU_STAGE_ORDER');return;}
    if(this.close(h))this.open(h,stage);
  }
  end(h:Handle|undefined){
    if(!h||this.status!=='COLLECTING')return;
    if(h.row.stages.length!==4){this.invalid('MAIN_GPU_STAGE_INCOMPLETE');return;}
    if(this.close(h)){h.ended=true;this.ended.set(h.gl,h);}
  }
  fence(gl:WebGL2RenderingContext){
    const h=this.ended.get(gl);this.ended.delete(gl);
    if(!h||this.status!=='COLLECTING')return 0;
    if(!h.ended||h.row.fenceAtMs!==undefined){this.invalid('MAIN_GPU_FENCE_ORDER');return 0;}
    h.row.fenceAtMs=this.now();return h.row.id;
  }
  poll(gl:WebGL2RenderingContext,id:number,status:number){
    if(this.status!=='COLLECTING')return;
    const owner=this.byId.get(id);
    if(owner&&owner.gl!==gl){this.invalid('MAIN_GPU_FOREIGN_FENCE');return;}
    if(owner){
      if(owner.row.fenceAtMs===undefined||(status!==gl.TIMEOUT_EXPIRED&&status!==gl.ALREADY_SIGNALED&&status!==gl.CONDITION_SATISFIED)){this.invalid('MAIN_GPU_FENCE_STATUS');return;}
      if(status===gl.TIMEOUT_EXPIRED)owner.row.pendingPolls++;else owner.row.readyAtMs??=this.now();
    }
    for(const h of this.handles){
      if(h.gl!==gl||!h.ended)continue;
      if(!this.check(gl,h.ext))return;
      for(const q of h.queries){
        if(q.row.nanoseconds!==undefined||!gl.getQueryParameter(q.query,gl.QUERY_RESULT_AVAILABLE))continue;
        const ns:unknown=gl.getQueryParameter(q.query,gl.QUERY_RESULT);
        if(typeof ns!=='number'||!Number.isFinite(ns)||ns<0){this.invalid('MAIN_GPU_RESULT');return;}
        q.row.nanoseconds=ns;q.row.resultAtMs=this.now();
      }
      if(h.row.readyAtMs!==undefined&&h.queries.every(q=>q.row.nanoseconds!==undefined))this.remove(h);
    }
    if(this.rows.length===this.limit&&!this.handles.size)this.status='COMPLETE';
  }
  abort(h:Handle|undefined){if(h&&this.handles.has(h))this.invalid('MAIN_GPU_ABORTED_FRAME');}
  stop(){for(const h of this.handles)this.remove(h);if(this.status==='COLLECTING')this.status='INCOMPLETE';this.ended=new WeakMap();this.byId.clear();}
  report(){return{version:'n08-main-frame-gpu/1',...this.state(),limit:this.limit,rows:structuredClone(this.rows),created:this.created,deleted:this.deleted,errors:[...this.errors],scope:'Four sequential GPU command intervals of actual3Dframe, excluding deformation/preparation,2Dcanvas/browser raster/OSpresentation. Queryelapsed canincludeGPUidle betweencommands; observedfencereadiness includespoll scheduling.'};}
}
