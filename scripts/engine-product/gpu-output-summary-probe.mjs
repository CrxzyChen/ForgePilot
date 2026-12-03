import {GpuOutputSummaryPrototype,applyGpuOutputSummary} from './gpu-output-summary-prototype.ts';
import {validateSkinOutputSegment} from '../../studio/electron/renderer/skin-output-numeric-kernel.ts';
import {WebGlSkinner} from '../../studio/electron/renderer/webgl-animation-skinner.ts';
import {ControllerGpuCandidate} from '../../studio/electron/renderer/controller-gpu-candidate.ts';
const check=(value,message)=>{if(!value)throw Error(message);};
const exact=(a,b)=>{if(typeof a==='number'&&typeof b==='number')return Object.is(a,b);if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>exact(v,b[i]));if(a&&b&&typeof a==='object'&&typeof b==='object'){const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&exact(a[k],b[k]));}return a===b;};
const reject=(fn,match)=>{let error;try{fn();}catch(e){error=e.message;}check(error?.includes(match),'Expected '+match+', got '+error);};
const wait=async(candidate,id)=>{const start=performance.now();let polls=0;while(true){polls++;const r=candidate.poll(id);if(r.status==='ready')return{value:r.value,polls};check(performance.now()-start<5000,'Diagnostic wait timeout');await new Promise(r=>setTimeout(r,0));}};
const bounds=(segments,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity])=>segments.map(()=>({min:[...min],max:[...max]}));
function cpu(values,segments,min,max){const result={bounds:bounds(segments,min,max),error:undefined};try{segments.forEach((s,i)=>validateSkinOutputSegment(values,s.start*16,(s.start+s.count)*16,false,result.bounds[i].min,result.bounds[i].max));}catch(e){result.error=e.message;}return result;}
function summary(values,segments,min,max){const result={bounds:bounds(segments,min,max),error:undefined};try{applyGpuOutputSummary(values,segments,result.bounds);}catch(e){result.error=e.message;}return result;}

window.run=async()=>{
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'Actual WebGL2');
 const live=new Set();let allocated=0,deleted=0;
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Sampler','Framebuffer']){
  const make=gl['create'+type]?.bind(gl)??gl.fenceSync.bind(gl),remove=gl['delete'+type].bind(gl),name=type==='Sync'?'fenceSync':'create'+type;
  gl[name]=(...args)=>{const v=make(...args);if(v){live.add(v);allocated++;}return v;};
  gl['delete'+type]=v=>{if(v){check(live.delete(v),'Duplicate delete '+type);deleted++;}return remove(v);};
 }
 const reduction=new GpuOutputSummaryPrototype(gl),source=gl.createBuffer();let ordinal=0,comparisons=0,rejections=0,polls=0;
 const upload=values=>{const old=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_WRITE_BUFFER,source);gl.bufferData(gl.COPY_WRITE_BUFFER,values,gl.DYNAMIC_READ);}finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,old);}check(gl.getError()===gl.NO_ERROR,'Fixture upload');};
 const read=(buffer,values)=>{check(!gl.isContextLost(),'Readback context already lost');const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,values);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old);}check(!gl.isContextLost(),'Readback context lost');check(gl.getError()===gl.NO_ERROR,'Full readback');return values;};
 const compare=async(values,segments=[{start:0,count:values.length/16}],min,max,buffer=source)=>{
  if(buffer===source)upload(values);const id='summary:'+ ++ordinal;
  const uploaded=read(buffer,new Uint32Array(values.length)),uploadedExpected=new Uint32Array(values.buffer,values.byteOffset,values.length),uploadMismatch=uploaded.findIndex((v,i)=>v!==uploadedExpected[i]);check(uploadMismatch===-1,'Before reduction source mismatch '+JSON.stringify({ordinal,index:uploadMismatch,expected:uploadedExpected[uploadMismatch],actual:uploaded[uploadMismatch]}));
  const ready=await wait(reduction.submit(buffer,values.length/16,segments,id),id);polls+=ready.polls;
  const expected=cpu(values,segments,min,max),actual=summary(ready.value,segments,min,max);
  check(exact(actual,expected),'Exact output mismatch '+JSON.stringify({ordinal,expected,actual}));comparisons++;if(expected.error)rejections++;
  const copy=new Uint32Array(values.length);read(buffer,copy);const expectedBits=new Uint32Array(values.buffer,values.byteOffset,values.length),mismatch=copy.findIndex((v,i)=>v!==expectedBits[i]);
  if(mismatch!==-1){const tf=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),generic=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);const isolated=read(buffer,new Uint32Array(values.length));gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,tf);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,generic);await new Promise(r=>setTimeout(r,10));throw Error('Source bytes mutated '+JSON.stringify({ordinal,index:mismatch,expected:expectedBits[mismatch],actual:copy[mismatch],isolated:isolated[mismatch],mismatches:copy.filter((v,i)=>v!==expectedBits[i]).length,first:Array.from(copy.slice(0,16)),lost:gl.isContextLost()}));}
  return ready.value;
 };
 const data=new Float32Array(513*16),bits=new Uint32Array(data.buffer),finite=[0,0x80000000,1,0x80000001,0x007fffff,0x807fffff,0x00800000,0x80800000,0x7f7fffff,0xff7fffff,0x3f800000,0xbf800000];
 for(let v=0;v<513;v++){for(let lane=0;lane<16;lane++)bits[v*16+lane]=finite[(v+lane)%finite.length];data[v*16+7]=1;}
 await compare(data);await compare(data,[{start:1,count:255},{start:256,count:257},{start:0,count:0}]);
 for(const at of [0,17,255,256,512])for(const lane of [0,1,2,7])for(const poison of [0x7f800000,0xff800000,0x7fc00001,0xffc01234]){
  const old=bits[at*16+lane];bits[at*16+lane]=poison;await compare(data);bits[at*16+lane]=old;
 }
 for(const lane of [3,4,5,6,8,9,10,11,12,13,14,15]){const old=bits[lane];bits[lane]=0x7fc12345;await compare(data);bits[lane]=old;}
 for(const at of [0,255,256,512]){const x=bits[at*16],sentinel=bits[at*16+7];bits[at*16]=0x7fc00001;bits[at*16+7]=0;await compare(data);bits[at*16]=x;bits[at*16+7]=sentinel;}
 const old0=bits[0],old7=bits[512*16+7];bits[0]=0x7f800000;bits[512*16+7]=0;await compare(data);bits[0]=old0;bits[512*16+7]=old7;
 for(const value of [0,-0,NaN,Infinity,-Infinity])await compare(data,[{start:0,count:513}],[value,value,value],[value,value,value]);
 const zeros=new Float32Array(3*16);zeros[7]=zeros[23]=zeros[39]=1;zeros[0]=-0;zeros[17]=-0;zeros[34]=-0;await compare(zeros);
 const empty=bounds([{start:0,count:0}],[-0,0,NaN],[0,-0,NaN]);const preserved=structuredClone(empty);applyGpuOutputSummary(new Uint32Array(),[{start:0,count:0}],empty);check(exact(empty,preserved),'Empty bounds changed');
 upload(data);const liveBefore=live.size;
 reject(()=>reduction.submit(source,65537,[{start:0,count:1}],'bad'),'CAPACITY');
 reject(()=>reduction.submit(source,513,[{start:512,count:2}],'bad'),'RANGE');
 reject(()=>reduction.submit(source,513,[{start:0,count:0}],'bad'),'EMPTY');check(live.size===liveBefore,'Rejected input allocated');
 const pending=reduction.submit(source,513,[{start:0,count:513}],'cancel');reject(()=>reduction.submit(source,513,[{start:0,count:1}],'busy'),'LIFETIME');reduction.cancel();reject(()=>pending.poll('cancel'),'CLOSED');
 const stale=reduction.submit(source,513,[{start:0,count:513}],'correct');reject(()=>stale.poll('wrong'),'STALE');check(live.size===liveBefore,'Canceled fence leak');
 await compare(data);

 // Deliberately populate unrelated GL state before submission and readback.
 const dummy=gl.createBuffer(),vao=gl.createVertexArray(),feedback=gl.createTransformFeedback(),texture=gl.createTexture(),sampler=gl.createSampler(),framebuffer=gl.createFramebuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);gl.bindVertexArray(vao);gl.vertexAttribDivisor(8,7);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);
 gl.bindBuffer(gl.COPY_READ_BUFFER,dummy);gl.bindBuffer(gl.COPY_WRITE_BUFFER,dummy);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,dummy);
 gl.bindBuffer(gl.PIXEL_PACK_BUFFER,dummy);gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.viewport(4,5,6,7);gl.colorMask(false,true,false,true);
 for(const p of [gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER])gl.enable(p);
 for(const[p,v]of [[gl.PACK_ROW_LENGTH,9],[gl.PACK_SKIP_ROWS,1],[gl.PACK_SKIP_PIXELS,2],[gl.PACK_ALIGNMENT,8]])gl.pixelStorei(p,v);
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.bindSampler(0,sampler);gl.activeTexture(gl.TEXTURE3);gl.enable(gl.RASTERIZER_DISCARD);
 for(const[p,v]of [[gl.UNPACK_ROW_LENGTH,9],[gl.UNPACK_SKIP_ROWS,1],[gl.UNPACK_SKIP_PIXELS,2],[gl.UNPACK_ALIGNMENT,8],[gl.UNPACK_FLIP_Y_WEBGL,true],[gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true]])gl.pixelStorei(p,v);
 const state=()=>{const values=[gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.TRANSFORM_FEEDBACK_BINDING,gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,gl.ARRAY_BUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.ACTIVE_TEXTURE,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_COLORSPACE_CONVERSION_WEBGL].map(p=>gl.getParameter(p));values.push(gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0),gl.getVertexAttrib(8,gl.VERTEX_ATTRIB_ARRAY_DIVISOR),gl.isEnabled(gl.RASTERIZER_DISCARD));const active=gl.getParameter(gl.ACTIVE_TEXTURE);gl.activeTexture(gl.TEXTURE0);values.push(gl.getParameter(gl.TEXTURE_BINDING_2D),gl.getParameter(gl.SAMPLER_BINDING));gl.activeTexture(active);return values;};
 const rasterState=()=>[gl.PIXEL_PACK_BUFFER_BINDING,gl.DRAW_FRAMEBUFFER_BINDING,gl.READ_FRAMEBUFFER_BINDING,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS,gl.PACK_ALIGNMENT,gl.READ_BUFFER].map(p=>gl.getParameter(p)).concat(Array.from(gl.getParameter(gl.VIEWPORT)),Array.from(gl.getParameter(gl.COLOR_WRITEMASK)),[gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER].map(p=>gl.isEnabled(p)));
 const foreign=state(),rasterForeign=rasterState();await compare(data);check(state().every((v,i)=>v===foreign[i]),'Foreign GL state changed');check(rasterState().every((v,i)=>v===rasterForeign[i]),'Foreign raster state changed');
 gl.bindVertexArray(null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);for(const target of [gl.ARRAY_BUFFER,gl.TRANSFORM_FEEDBACK_BUFFER,gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,gl.PIXEL_UNPACK_BUFFER])gl.bindBuffer(target,null);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);gl.bindSampler(0,null);gl.disable(gl.RASTERIZER_DISCARD);
 for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS])gl.pixelStorei(p,0);gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
 gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.colorMask(true,true,true,true);for(const p of [gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS])gl.pixelStorei(p,0);gl.pixelStorei(gl.PACK_ALIGNMENT,4);for(const p of [gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE])gl.disable(p);
 gl.deleteVertexArray(vao);gl.deleteTransformFeedback(feedback);gl.deleteTexture(texture);gl.deleteSampler(sampler);gl.deleteFramebuffer(framebuffer);gl.deleteBuffer(dummy);

 // The ordinary skinning shader writes all128 output ranges into one real arena.
 const input=new Uint8Array(384*128),view=new DataView(input.buffer);
 for(let v=0;v<384;v++){for(const[i,n]of [[0,v/384],[1,(v%7)/7],[2,-v/384],[3,1],[5,1],[8,1],[11,1],[13,1],[20,1]])view.setFloat32(v*128+i*4,n,true);}
 const kernel=new WebGlSkinner(gl,input,1);
 const jobs=Array.from({length:128},(_,i)=>({kernel,palette:new Uint8Array(new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,i,0,0,1]).buffer)}));
 let arena=WebGlSkinner.submitUnpublishedContiguousBatch(jobs);const full=new Float32Array(49152*16);read(arena.buffer,full);
 const segments=Array.from({length:128},(_,i)=>({start:i*384,count:384}));const actual=await compare(full,segments,undefined,undefined,arena.buffer);check(actual.byteLength===8192,'Summary capacity');
 // A late defect is inserted into actual GPU output, after deformation.
 const poisonOffset=(49152-1)*64+7*4,prior=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);gl.bindBuffer(gl.COPY_WRITE_BUFFER,arena.buffer);gl.bufferSubData(gl.COPY_WRITE_BUFFER,poisonOffset,new Uint32Array([0]));gl.bindBuffer(gl.COPY_WRITE_BUFFER,prior);full[full.length-9]=0;
 await compare(full,segments,undefined,undefined,arena.buffer);
 arena=WebGlSkinner.submitUnpublishedContiguousBatch(jobs,undefined,undefined,undefined,arena);read(arena.buffer,full);const expected=cpu(full,segments);check(!expected.error,'Actual restored skinning');
 const samples={full:[],summary:[]};
 for(let pair=-4;pair<30;pair++)for(const mode of pair%2?['summary','full']:['full','summary']){
  const started=performance.now();arena=WebGlSkinner.submitUnpublishedContiguousBatch(jobs,undefined,undefined,undefined,arena);let result,bytes;
  const submitted=performance.now(),id='pair:'+pair+':'+mode;
  if(mode==='full'){
   const candidate=new ControllerGpuCandidate(gl,id,{validateAndPublish:()=>{read(arena.buffer,full);return cpu(full,segments);},cancel:()=>{}});
   result=(await wait(candidate,id)).value;bytes=full.byteLength;
  }else{const value=(await wait(reduction.submit(arena.buffer,49152,segments,id),id)).value;result=summary(value,segments);bytes=value.byteLength;}
  const ended=performance.now();check(exact(result,expected),'Paired actual output mismatch');if(pair>=0)samples[mode].push({total:ended-started,submit:submitted-started,validation:ended-submitted,bytes});
  await new Promise(requestAnimationFrame);
 }
 gl.deleteBuffer(arena.buffer);kernel.dispose();gl.deleteBuffer(source);reduction.dispose();reduction.dispose();check(live.size===0&&allocated===deleted,'Lifetime leak');check(gl.getError()===gl.NO_ERROR,'Final GL error');
 const extension=gl.getExtension('WEBGL_lose_context');check(extension,'Actual device-loss extension');let restored=false;
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();setTimeout(()=>extension.restoreContext(),0);},{once:true});canvas.addEventListener('webglcontextrestored',()=>{restored=true;},{once:true});extension.loseContext();const deadline=performance.now()+5000;while(!restored&&performance.now()<deadline)await new Promise(r=>setTimeout(r,10));check(restored,'Device restore');
 const rebuilt=new GpuOutputSummaryPrototype(gl);rebuilt.dispose();check(live.size===0,'Rebuild leak');
 const stats=rows=>Object.fromEntries(['total','submit','validation'].map(key=>{const v=rows.map(r=>r[key]).sort((a,b)=>a-b);return[key,{p50:(v[14]+v[15])/2,p95:v[28],maximum:v.at(-1)}];}));
 return{status:'PASS',comparisons,rejections,exactSignedZeroSubnormalAndPartialBounds:true,allSourceBytesPreserved:true,actualSkinningOutputs:128,lateActualGpuCorruption:true,foreignStateRestored:true,cancelAndStaleRejected:true,deviceRestored:restored,allocated,deleted,ownedAfterClose:live.size,gpuResidentBytes:reduction.residentGpuBytes,sourceBytes:3145728,summaryBytes:8192,pairs:30,polls,samples,timing:{full:stats(samples.full),summary:stats(samples.summary)},qualification:'NOT_RUN',scope:'Isolated actual WebGL2 non-morph output validation and paired completion spans, including copy/upload/reduction/readback and task waits. No ordinary integration/input/fullframe claim.'};
};
