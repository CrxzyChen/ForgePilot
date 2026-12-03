/** Diagnostic only: six scalar milestones, no GL queries or scheduling. */
export function createInputPublicationMilestones(now=()=>performance.now()) {
  let active=false,canvas,rows=[],overflow=0,invalid=0,nextId=0,lastTime=-Infinity,last;
  const pending=new Map();
  const add=(kind,tick,sequence,id)=>{
    if(!active)return false;
    if(rows.length>=8192){overflow++;return false;}
    const at=now();
    if(!Number.isFinite(at)||at<lastTime||![tick,sequence,id].every(v=>Number.isSafeInteger(v)&&v>=0)){invalid++;return false;}
    lastTime=at;rows.push([kind,at,tick,sequence,id]);return true;
  };
  return {
    begin(target){if(active)throw Error('MILESTONES_ACTIVE');active=true;canvas=target;rows=[];overflow=invalid=nextId=0;lastTime=-Infinity;last=undefined;pending.clear();},
    applied(tick,sequence,input){add(1,tick,sequence,input);},
    frame(tick,sequence){add(2,tick,sequence,0);},
    candidate(target,tick,sequence){if(!active||target!==canvas)return 0;const id=nextId+1;if(!add(3,tick,sequence,id))return 0;nextId=id;pending.set(id,{tick,sequence,ready:false});return id;},
    ready(id,tick,sequence){if(!active||!id)return;const p=pending.get(id);if(!p||p.ready||p.tick!==tick||p.sequence!==sequence){invalid++;return;}if(add(4,tick,sequence,id))p.ready=true;},
    complete(target,id,tick,sequence){if(!active||!id||target!==canvas)return;const p=pending.get(id);if(!p?.ready||p.tick!==tick||p.sequence!==sequence){invalid++;return;}add(5,tick,sequence,id);pending.delete(id);last={id,tick,sequence};},
    publish(target,tick,sequence,reused){if(!active||target!==canvas)return;const id=!reused&&last?.tick===tick&&last.sequence===sequence?last.id:0;add(6,tick,sequence,id);if(id)last=undefined;},
    end(){if(!active)throw Error('MILESTONES_INACTIVE');const open=[...pending].map(([id,p])=>({id,...p}));active=false;canvas=undefined;last=undefined;pending.clear();return{version:'n08-input-publication-milestones/1',rows,overflow,invalid,open,retired:true};},
  };
}
