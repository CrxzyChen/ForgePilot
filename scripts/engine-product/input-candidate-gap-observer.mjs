/** Observe existing callbacks/fences only; never schedules or queries GL. */
export function createCandidateGapObserver(now=()=>performance.now()) {
 const owners=new WeakMap();let active=false,canvas,owner,rows=[],overflow=0,invalid=0,last=-Infinity,nextCallback=0,nextFence=0,fences=new WeakMap();
 const add=(kind,id,a=0)=>{if(!active)return;const time=now();if(!Number.isFinite(time)||time<last||![kind,id,a].every(Number.isSafeInteger)){invalid++;return;}last=time;if(rows.length>=32768){overflow++;return;}rows.push([kind,time,id,a]);};
 const selected=c=>active&&c===canvas;
 const identify=(c,f,tick)=>{if(!selected(c))return 0;let id=fences.get(f);if(!id){id=++nextFence;fences.set(f,id);add(12,id,tick);}return id;};
 return {
  register(c,o){owners.set(c,o);},
  begin(c){if(active||!c||!owners.has(c))throw Error('GAP_OWNER_NOT_REGISTERED');active=true;canvas=c;owner=owners.get(c);rows=[];overflow=invalid=nextCallback=nextFence=0;last=-Infinity;fences=new WeakMap();},
  queued(o,kind,delay){if(!active||o!==owner)return 0;const id=++nextCallback;add(kind,id,delay);return id;},
  callback(kind,id){if(id)add(kind,id);},
  reason(o,kind){if(active&&o===owner)add(kind,0);},
  canvasReason(c,kind){if(selected(c))add(kind,0);},
  submitted(c,f,tick){if(!selected(c))return;const id=++nextFence;fences.set(f,id);add(9,id,tick);},
  pollStart(c,f,tick){const id=identify(c,f,tick);if(id)add(10,id);return id;},
  pollEnd(id,pending){if(id)add(11,id,pending?1:2);},
  canceled(c,f,tick){const id=identify(c,f,tick);if(id)add(13,id);},
  end(){if(!active)throw Error('GAP_INACTIVE');active=false;canvas=owner=undefined;fences=new WeakMap();return{identity:'n08-input-candidate-gap/1',rows,overflow,invalid,retired:true};},
 };
}
