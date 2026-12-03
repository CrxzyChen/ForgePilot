/** Bounded passive records; no extra RAF, timers, GPU calls or forced GC. */
export function installCadenceObserver() {
  let serial=0,active=false,status='IDLE',frames=0,overflow=0;
  const rows=[],marks=[];
  const mark=name=>{const at=performance.now();performance.mark(name,{startTime:at,detail:{frames}});marks.push({name,at,frames});};
  const event=(kind,id,value=0,extra=0)=>{
    if(!active||!id)return;
    if(rows.length>=16384){overflow++;status='OVERFLOW';active=false;return;}
    rows.push([kind,performance.now(),id,value,extra]);
  };
  globalThis.__n08Cadence={
    next:()=>++serial,event,
    begin(){if(status!=='IDLE')throw Error('CADENCE_ALREADY_STARTED');active=true;status='COLLECTING';mark('n08-cadence-start');},
    frameEnd(id){event('raf-end',id);if(active&&++frames===256){mark('n08-cadence-end');active=false;status='CAPTURED';}},
    report:()=>({version:'n08-cadence/1',status,capacity:16384,overflow,frames,rows,marks}),
  };
}
