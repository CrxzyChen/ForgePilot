import {GpuOutputSummaryPrototype} from './gpu-output-raster-summary-prototype.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
const reject=(work,part)=>{let error;try{work();}catch(e){error=String(e);}check(error?.includes(part),'Expected '+part+', got '+error);return error;};
const wait=async(candidate,id)=>{const deadline=performance.now()+5000;while(true){const r=candidate.poll(id);if(r.status==='ready')return r.value;check(performance.now()<deadline,'Deadline');await new Promise(r=>setTimeout(r,0));}};
window.run=async()=>{
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'WebGL2');
 const live=new Set(),pattern=[];let allocated=0,deleted=0,faultAt=0,attempt=0,record=false;
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Sampler','Framebuffer']){
  const name=type==='Sync'?'fenceSync':'create'+type,make=gl[name].bind(gl),remove=gl['delete'+type].bind(gl);
  gl[name]=(...args)=>{attempt++;if(record)pattern.push(type);if(faultAt&&attempt===faultAt)return null;const value=make(...args);if(value){live.add(value);allocated++;}return value;};
  gl['delete'+type]=value=>{if(value){check(live.delete(value),'Duplicate delete '+type);deleted++;}return remove(value);};
 }
 const state=()=>[gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.TRANSFORM_FEEDBACK_BINDING,gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,gl.ARRAY_BUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.PIXEL_PACK_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.ACTIVE_TEXTURE,gl.DRAW_FRAMEBUFFER_BINDING,gl.READ_FRAMEBUFFER_BINDING].map(p=>gl.getParameter(p));
 const original=state();const unchanged=()=>check(state().every((v,i)=>v===original[i]),'State changed after failure');
 record=true;const first=new GpuOutputSummaryPrototype(gl);record=false;first.dispose();check(live.size===0,'Initial cleanup');
 const faults=[];
 for(let at=1;at<=pattern.length;at++){
  faultAt=at;attempt=0;const error=reject(()=>new GpuOutputSummaryPrototype(gl),'ALLOCATION');faultAt=0;
  check(live.size===0,'Allocation failure leak '+at);unchanged();check(gl.getError()===gl.NO_ERROR,'Allocation GL error');faults.push({at,type:pattern[at-1],error,owned:live.size});
 }
 for(const [method,param,label]of [['getShaderParameter',gl.COMPILE_STATUS,'SHADER'],['getProgramParameter',gl.LINK_STATUS,'LINK']]){
  const originalMethod=gl[method].bind(gl);gl[method]=(object,p)=>p===param?false:originalMethod(object,p);let error;
  try{error=reject(()=>new GpuOutputSummaryPrototype(gl),'SUMMARY_'+label);}finally{gl[method]=originalMethod;}
  check(live.size===0,'Compile/link failure leak');unchanged();faults.push({type:label,error,owned:live.size});
 }
 const pixels=new Float32Array(32);pixels[0]=1;pixels[7]=1;pixels[16]=-2;pixels[23]=1;
 const makeSource=()=>{const source=gl.createBuffer();gl.bindBuffer(gl.COPY_WRITE_BUFFER,source);gl.bufferData(gl.COPY_WRITE_BUFFER,pixels,gl.DYNAMIC_READ);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);return source;};
 let source=makeSource(),q=new GpuOutputSummaryPrototype(gl);
 const pending=q.submit(source,2,[{start:0,count:2}],'close');q.dispose();q.dispose();reject(()=>pending.poll('close'),'CLOSED');check(live.size===1&&live.has(source),'Pending close leaked');gl.deleteBuffer(source);check(live.size===0,'Close cleanup');
 // A null fence is a real constructor failure path; the transaction must become reusable.
 source=makeSource();q=new GpuOutputSummaryPrototype(gl);const before=live.size;faultAt=1;attempt=0;
 reject(()=>q.submit(source,2,[{start:0,count:2}],'null-fence'),'FENCE_UNAVAILABLE');faultAt=0;check(live.size===before,'Null fence leak');
 const recovered=await wait(q.submit(source,2,[{start:0,count:2}],'recover'),'recover');check(recovered.length===8&&recovered[3]===0,'Fence failure recovery');q.dispose();gl.deleteBuffer(source);check(live.size===0,'Fence recovery cleanup');
 const extension=gl.getExtension('WEBGL_lose_context');check(extension,'Device-loss extension');
 let lostEvent=false,restored=false;canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lostEvent=true;},{once:true});canvas.addEventListener('webglcontextrestored',()=>{restored=true;},{once:true});
 source=makeSource();q=new GpuOutputSummaryPrototype(gl);const lostCandidate=q.submit(source,2,[{start:0,count:2}],'loss');extension.loseContext();reject(()=>lostCandidate.poll('loss'),'DEVICE_LOST');q.dispose();gl.deleteBuffer(source);check(live.size===0,'Pending loss cleanup');
 let deadline=performance.now()+5000;while(!lostEvent&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));check(lostEvent,'Loss event');extension.restoreContext();deadline=performance.now()+5000;while(!restored&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));check(restored,'Restore event');
 source=makeSource();q=new GpuOutputSummaryPrototype(gl);const rebuilt=await wait(q.submit(source,2,[{start:0,count:2}],'rebuilt'),'rebuilt');check(rebuilt.length===8&&rebuilt[3]===0,'Actual output after restore');q.dispose();gl.deleteBuffer(source);
 check(live.size===0&&allocated===deleted,'Final ownership');check(gl.getError()===gl.NO_ERROR,'Final GL');
 return{status:'PASS',allocationPattern:pattern,faults,pendingClose:true,nullFenceRecovery:true,pendingDeviceLoss:true,actualOutputAfterRestore:true,allocated,deleted,ownedAfterClose:live.size,qualification:'NOT_RUN',scope:'Isolated raster summary allocation/link/compile/fence failure and pending-close/device-loss ownership; not production budget or ordinary input qualification.'};
};
