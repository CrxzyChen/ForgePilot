/** Read-only diagnostics for the last picture actually transferred to the host
 * canvas. Work values originate in its real Worker WebGL context. */
type Observation={epoch:number;serial:number;tick:number;work:unknown;visibility:unknown;
  context:{attributes:WebGLContextAttributes|null;lost:boolean;width:number;height:number}};
const pictures=new WeakMap<HTMLCanvasElement,Observation>();
type Lifetime={epoch:number;phase:'started'|'retired';forced?:boolean;reply?:unknown};
const observers=new Set<(event:Lifetime)=>void>();
/** Explicit bounded diagnostics, disabled unless a host observer subscribes. */
export function observeViewportWorkerLifetimes(listener:(event:Lifetime)=>void){
  if(observers.size>=16)throw Error('VIEWPORT_WORKER_OBSERVER_BOUND');observers.add(listener);return()=>{observers.delete(listener);};
}
export function recordViewportWorkerLifetime(event:Lifetime){
  for(const listener of observers)try{listener(event);}catch{observers.delete(listener);}
}
export function recordViewportWorkerPicture(canvas:HTMLCanvasElement,value:Observation){pictures.set(canvas,value);}
export function forgetViewportWorkerPicture(canvas:HTMLCanvasElement){pictures.delete(canvas);}
export function viewportWorkerPicture(canvas:HTMLCanvasElement){return pictures.get(canvas);}
export function viewportWorkerMetric<T>(canvas:HTMLCanvasElement|OffscreenCanvas,key:'work'|'visibility'):T|undefined{
  return 'ownerDocument' in canvas?pictures.get(canvas)?.[key] as T|undefined:undefined;
}
