import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

type Row = { ordinal:number; tick:number; candidateTick:number; session:string; generation:number;
  startMs:number; endMs:number; reused:boolean };
let active: { canvas:HTMLCanvasElement; target:number; status:string; failure?:string;
  attempts:number; pending:number; rows:Row[] } | undefined;
const safe = (n:number) => Number.isSafeInteger(n) && n>=0;

/** Private common probe, never a product/public observer or presentation ID. */
export function startCommonDrawCost(canvas:HTMLCanvasElement,target:number) {
  if(active?.status==='COLLECTING'||!Number.isSafeInteger(target)||target<1||target>4200)throw Error('COMMON_CAPTURE_SELECTION');
  active={canvas,target,status:'COLLECTING',attempts:0,pending:0,rows:[]};
}
export function commonDrawCostStatus(){return active?{status:active.status,count:active.rows.length,attempts:active.attempts,failure:active.failure}:null;}
export function commonDrawCostReport(){return active?{version:'studio-common-draw-cost/1',target:active.target,status:active.status,failure:active.failure,attempts:active.attempts,pending:active.pending,rows:active.rows.map(r=>({...r})),timeOrigin:performance.timeOrigin}:null;}
export function beginCommonDrawCost(canvas:HTMLCanvasElement,candidate:RuntimeRenderSnapshot){
  const owner=active;if(!owner||owner.canvas!==canvas||owner.status!=='COLLECTING')return undefined;
  const invalid=(why:string)=>{owner.status='INVALID';owner.failure??=why;};
  if(++owner.attempts>43200){invalid('ATTEMPT_CAPACITY');return undefined;}
  const start=performance.now();let settled=false;
  const settle=()=>{if(settled||owner.status!=='COLLECTING')return false;settled=true;return true;};
  return{
    pending(){if(settle())owner.pending++;},
    failed(){if(settle())invalid('DRAW_FAILED');},
    success(drawn:RuntimeRenderSnapshot,reused=false){
      const end=performance.now();if(!settle())return;
      const prior=owner.rows.at(-1);
      if(!safe(drawn.tick)||!safe(candidate.tick)||drawn.tick>candidate.tick||!safe(drawn.generation)||drawn.generation<1||
        drawn.sessionId!==candidate.sessionId||drawn.generation!==candidate.generation||
        (prior&&(prior.session!==drawn.sessionId||prior.generation!==drawn.generation||prior.tick>drawn.tick||prior.candidateTick>candidate.tick||prior.endMs>start))){invalid('DRAW_IDENTITY');return;}
      owner.rows.push({ordinal:owner.rows.length+1,tick:drawn.tick,candidateTick:candidate.tick,session:drawn.sessionId,generation:drawn.generation,startMs:start,endMs:end,reused});
      if(owner.rows.length===owner.target)owner.status='CAPTURED';
    },
  };
}
