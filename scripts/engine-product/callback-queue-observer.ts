type Clock = { frame(cb: () => void): number; cancelFrame(id: number): void; task(cb: () => void, delay: number): number; cancelTask(id: number): void };
type Row = { id: number; owner: number; kind: 'frame'|'task'; delay: number; queuedAt: number; startBoundary?: boolean; startedAt?: number; endedAt?: number; cancelledAt?: number };
/** Diagnostic-only transparent wrapper. Owns no native callback or GPU poll. */
export function createCallbackQueueObserver(now=()=>performance.now(),capacity=4096) {
  let enabled=false,used=false,next=0,owners=0,overflow=0,startedAt:number|undefined,endedAt:number|undefined;
  const rows:Row[]=[];
  const include=(row:Row)=>{if(rows.length>=capacity){overflow++;return false;}rows.push(row);return true;};
  return {
    begin(){if(used)throw Error('CALLBACK_QUEUE_ALREADY_STARTED');used=true;enabled=true;startedAt=now();},
    end(){if(!enabled)throw Error('CALLBACK_QUEUE_NOT_ACTIVE');endedAt=now();enabled=false;},
    report(){return{version:'n08-callback-queue/1',capacity,startedAt,endedAt,overflow,rows:rows.map(r=>({...r}))};},
    wrap(base:Clock):Clock {
      const owner=++owners,frames=new Map<number,{row:Row;recorded:boolean}>(),tasks=new Map<number,{row:Row;recorded:boolean}>();
      const schedule=(kind:'frame'|'task',cb:()=>void,delay:number)=>{
        const row:Row={id:++next,owner,kind,delay,queuedAt:now()},entry={row,recorded:enabled&&include(row)},live=kind==='frame'?frames:tasks;
        const run=(...args:[])=>{
          live.delete(handle);
          if(enabled&&!entry.recorded){row.startBoundary=row.queuedAt<startedAt!;entry.recorded=include(row);}
          if(enabled&&entry.recorded)row.startedAt=now();
          try{return cb(...args);}finally{if(enabled&&entry.recorded)row.endedAt=now();}
        };
        const handle=kind==='frame'?base.frame(run):base.task(run,delay);live.set(handle,entry);return handle;
      };
      const cancel=(kind:'frame'|'task',handle:number)=>{
        const live=kind==='frame'?frames:tasks,entry=live.get(handle);
        if(entry){live.delete(handle);if(enabled&&!entry.recorded){entry.row.startBoundary=entry.row.queuedAt<startedAt!;entry.recorded=include(entry.row);}if(enabled&&entry.recorded)entry.row.cancelledAt=now();}
        if(kind==='frame')base.cancelFrame(handle);else base.cancelTask(handle);
      };
      return{frame:cb=>schedule('frame',cb,0),cancelFrame:id=>cancel('frame',id),task:(cb,delay)=>schedule('task',cb,delay),cancelTask:id=>cancel('task',id)};
    },
  };
}
