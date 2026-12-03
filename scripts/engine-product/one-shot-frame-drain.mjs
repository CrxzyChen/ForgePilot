/** Diagnostic only: hold application RAF callbacks once while native ticks continue. */
export function installOneShotFrameDrain(win, {enabled, afterFrames=8, holdMs=50}){
 if(typeof enabled!=='boolean'||afterFrames!==8||holdMs!==50)throw Error('FRAME_DRAIN_CONFIGURATION');
 const request=win.requestAnimationFrame,cancel=win.cancelAnimationFrame,owned=new Map(),marks=[];
 let phase='ARMED',nextId=-1,activatedAt,releaseAt,restoredAt,deferrals=0,delivered=0,cancelled=0;
 const held=new Set();
 const now=()=>win.performance.now();
 const mark=name=>{
  const at=now(),detail={phase,frames:win.__n08MainGpu.state().frames,tick:win.__n08Tick};
  win.performance.mark('n08-frame-drain-'+name,{startTime:at,detail});
  marks.push({name,at,...detail});
 };
 const finish=()=>{
  if(phase!=='DRAINING'||owned.size)return;
  phase='RESTORED';restoredAt=now();
  if(win.requestAnimationFrame!==wrappedRequest||win.cancelAnimationFrame!==wrappedCancel)throw Error('FRAME_DRAIN_OWNER_CHANGED');
  win.requestAnimationFrame=request;win.cancelAnimationFrame=cancel;mark('restored');
 };
 function invoke(id,timestamp){
  const row=owned.get(id);if(!row)return;
  row.native=undefined;
  if(phase==='ARMED'&&win.__n08MainGpu.state().frames>=afterFrames){
   activatedAt=now();phase=enabled?'HOLDING':'DRAINING';mark('activated');
   if(!enabled){releaseAt=activatedAt;mark('released');}
  }
  if(phase==='HOLDING'){
   if(now()<activatedAt+holdMs){
    deferrals++;held.add(id);
    row.native=request.call(win,t=>invoke(id,t));return;
   }
   releaseAt=now();phase='DRAINING';mark('released');
  }
  owned.delete(id);delivered++;
  try{row.callback.call(win,timestamp);}finally{finish();}
 }
 function wrappedRequest(callback){
  if(phase==='DRAINING'||phase==='RESTORED')return request.call(win,callback);
  if(typeof callback!=='function')throw TypeError('RAF_CALLBACK');
  if(owned.size>=256)throw Error('FRAME_DRAIN_CAPACITY');
  const id=nextId--,row={callback,native:undefined};owned.set(id,row);
  row.native=request.call(win,t=>invoke(id,t));return id;
 }
 function wrappedCancel(id){
  const row=owned.get(id);
  if(!row){if(id>=0)cancel.call(win,id);return;}
  owned.delete(id);cancelled++;
  if(row.native!==undefined)cancel.call(win,row.native);
  finish();
 }
 win.requestAnimationFrame=wrappedRequest;win.cancelAnimationFrame=wrappedCancel;mark('installed');
 return{report:()=>({version:'n08-one-shot-frame-drain/1',enabled,afterFrames,holdMs,phase,
  activatedAt,releaseAt,restoredAt,heldCallbacks:held.size,deferrals,delivered,cancelled,pending:owned.size,
  functionsRestored:win.requestAnimationFrame===request&&win.cancelAnimationFrame===cancel,marks:[...marks]})};
}
