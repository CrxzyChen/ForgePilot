import {SkinOutputCertificate as Original} from '../../studio/electron/renderer/skin-output-certificate.ts';
import {SkinOutputCertificate as Candidate} from './certificate-tf-candidate.ts';
import {validateSkinOutputSegment} from '../../studio/electron/renderer/skin-output-numeric-kernel.ts';
import {WebGlSkinner} from '../../studio/electron/renderer/webgl-animation-skinner.ts';
import {ControllerGpuCandidate} from '../../studio/electron/renderer/controller-gpu-candidate.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
const equal=(a,b)=>Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((v,i)=>equal(v,b[i])):a&&b&&typeof a==='object'&&typeof b==='object'?Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k])):Object.is(a,b);
const pause=()=>new Promise(r=>setTimeout(r,0));
const wait=async(c,id)=>{const end=performance.now()+5000;for(;;){const r=c.poll(id);if(r.status==='ready')return r.value;check(performance.now()<end,'Fence timeout');await pause();}};
const fixture=n=>{const a=new Float32Array(n*16);for(let v=0;v<n;v++){const i=v*16;a[i]=v;a[i+1]=-v;a[i+2]=v%2?-0:0;a[i+3]=1;a[i+4]=1;a[i+7]=1;a[i+9]=1;a[i+11]=v%2?-1:1;a[i+12]=1;}return a;};
const fresh=segments=>segments.map(s=>({...s,min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}));
const cpu=(data,segments)=>{const target=fresh(segments);let error;try{for(const t of target)validateSkinOutputSegment(data,t.start*16,(t.start+t.count)*16,true,t.min,t.max);}catch(e){error=e.message;}return{bounds:target.map(t=>({min:t.min,max:t.max})),error};};
window.run=async()=>{
 const gl=document.createElement('canvas').getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'WebGL2');
 const owned=new Set();let allocated=0,deleted=0;
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Sampler','Framebuffer','Query']){
  const name=type==='Sync'?'fenceSync':'create'+type,make=gl[name].bind(gl),remove=gl['delete'+type].bind(gl);
  gl[name]=(...a)=>{const v=make(...a);if(v){owned.add(v);allocated++;}return v;};
  gl['delete'+type]=v=>{if(v){check(owned.delete(v),'Double delete '+type);deleted++;}return remove(v);};
 }
 const source=gl.createBuffer(),owners={original:new Original(gl),candidate:new Candidate(gl)};
 const upload=data=>{const old=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);gl.bindBuffer(gl.COPY_WRITE_BUFFER,source);gl.bufferData(gl.COPY_WRITE_BUFFER,data,gl.DYNAMIC_COPY);gl.bindBuffer(gl.COPY_WRITE_BUFFER,old);};
 const read=(buffer,data)=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,data);gl.bindBuffer(gl.COPY_READ_BUFFER,old);return data;};
 let comparisons=0,certified=0,fallbacks=0,invalid=0,validFallbacks=0;const compared={original:0,candidate:0};
 const submit=async(owner,buffer,n,target)=>{owner.enqueue(buffer,n,target);const id='mrt:'+comparisons;return wait(new ControllerGpuCandidate(gl,id,{validateAndPublish:()=>owner.read(),cancel:()=>owner.cancel()}),id);};
 const compare=async(data,segments=[{start:0,count:data.length/16}],buffer=source,candidateOnly=false)=>{
  if(comparisons%25===0)console.log(JSON.stringify({phase:'parity',comparisons}));if(buffer===source)upload(data);const expected=cpu(data,segments);let prior;
  for(const[name,owner]of Object.entries(owners)){
   if(candidateOnly&&name==='original')continue;
   const target=fresh(segments),initial=structuredClone(target),accepted=await submit(owner,buffer,data.length/16,target);
   const actual=accepted?{bounds:target.map(t=>({min:t.min,max:t.max})),error:undefined}:cpu(read(buffer,new Float32Array(data.length)),segments);
   if(!accepted)check(equal(target,initial),'Fallback changed bounds');
   check(equal(actual,expected),'CPU parity '+name+' '+comparisons);
   compared[name]++;
   if(prior!==undefined)check(accepted===prior,'Certificate classification mismatch');prior=accepted;
  }
  comparisons++;if(prior)certified++;else{fallbacks++;if(!expected.error)validFallbacks++;}if(expected.error)invalid++;
  const bits=read(buffer,new Uint32Array(data.length)),wanted=new Uint32Array(data.buffer,data.byteOffset,data.length);check(bits.every((v,i)=>v===wanted[i]),'Source mutated');
 };
 for(const n of [1,255,256,257,513,8192,65536])await compare(fixture(n));
 const extremes=fixture(513),extremeBits=new Uint32Array(extremes.buffer),positions=[0,0x80000000,1,0x80000001,0x007fffff,0x807fffff,0x7f7fffff,0xff7fffff];
 for(let v=0;v<513;v++)for(const lane of [0,1,3,15])extremeBits[v*16+lane]=positions[(v+lane)%positions.length];
 await compare(extremes,[{start:1,count:255},{start:256,count:257},{start:0,count:0}]);
 for(const blocks of [1,31,32,33,63,64,65,1023,1024]){
  const segments=[];for(let left=blocks;left>0;left-=4)segments.push({start:0,count:Math.min(4,left)*256});
  await compare(fixture(1024),segments);
 }
 const base=fixture(513),bits=new Uint32Array(base.buffer);
 for(const at of [0,255,256,512])for(let lane=0;lane<16;lane++)for(const poison of [0x7f800000,0xff800000,0x7fc00001,0xffc01234]){
  const old=bits[at*16+lane];bits[at*16+lane]=poison;await compare(base);bits[at*16+lane]=old;
 }
 const thresholds=[-.0011,-.001001,-.001,-.000999,-.0007,-.00049,-.0001,0,.0001,.00049,.0007,.000999,.001,.001001,.0011];
 for(const lane of [4,9,12])for(const delta of thresholds){const data=fixture(513);data[256*16+lane]=Math.sqrt(1+delta);await compare(data);}
 for(const delta of thresholds){const data=fixture(513);data[255*16+8]=delta;data[255*16+9]=Math.sqrt(1-delta*delta);await compare(data);}
 for(const value of [0,-0,2,-2,Math.fround(1+2**-23),-1,1])for(const lane of [7,11]){const data=fixture(513);data[512*16+lane]=value;await compare(data);}
 const ordering=fixture(513);ordering[10*16]=NaN;ordering[512*16+7]=0;await compare(ordering,[{start:0,count:256},{start:256,count:257}]);
 console.log(JSON.stringify({phase:'faults',comparisons}));const controls=[];
 for(const mode of ['drop-draw','partial-draw','malformed-late-status','missing-upper-tail']){
  const data=fixture(8193),segments=[{start:0,count:8193}],target=fresh(segments),before=structuredClone(target);upload(data);
  const draw=gl.drawArrays.bind(gl),get=gl.getBufferSubData.bind(gl);let rejected=false;
  gl.drawArrays=(...a)=>{if(a[0]===gl.POINTS){if(mode==='drop-draw')return;if(mode==='partial-draw'){const partial=[...a];partial[2]=Math.floor(a[2]/2);return draw(...partial);}}return draw(...a);};
  if(mode==='malformed-late-status'||mode==='missing-upper-tail')gl.getBufferSubData=(...a)=>{get(...a);if(a[2]instanceof Uint32Array)a[2][32*8+(mode==='malformed-late-status'?3:7)]=mode==='malformed-late-status'?7:0;};
  try{await submit(owners.candidate,source,data.length/16,target);}catch{rejected=true;}finally{gl.drawArrays=draw;gl.getBufferSubData=get;}
  check(rejected&&equal(target,before),'Fault accepted '+mode);controls.push(mode);
 }
 // Unrelated draw/read framebuffer bindings and pixel storage survive direct TF output.
 console.log(JSON.stringify({phase:'foreign-raster',comparisons}));const foreignDraw=gl.createFramebuffer(),foreignRead=gl.createFramebuffer();
 gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,foreignDraw);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,foreignRead);
 gl.viewport(3,5,11,17);gl.colorMask(false,true,false,true);gl.enable(gl.SCISSOR_TEST);gl.enable(gl.DITHER);
 gl.pixelStorei(gl.PACK_ROW_LENGTH,19);gl.pixelStorei(gl.PACK_SKIP_ROWS,2);gl.pixelStorei(gl.PACK_SKIP_PIXELS,3);
 gl.pixelStorei(gl.UNPACK_ROW_LENGTH,23);gl.pixelStorei(gl.UNPACK_SKIP_ROWS,1);gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,4);
 const state=()=>[gl.DRAW_FRAMEBUFFER_BINDING,gl.READ_FRAMEBUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.PIXEL_PACK_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.ACTIVE_TEXTURE,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS].map(p=>gl.getParameter(p)).concat([...gl.getParameter(gl.VIEWPORT)],[...gl.getParameter(gl.COLOR_WRITEMASK)],gl.isEnabled(gl.SCISSOR_TEST),gl.isEnabled(gl.DITHER));
 const before=state();await compare(fixture(8193));check(state().every((v,i)=>v===before[i]),'Foreign state changed');
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(foreignDraw);gl.deleteFramebuffer(foreignRead);gl.colorMask(true,true,true,true);gl.disable(gl.SCISSOR_TEST);
 for(const p of [gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS])gl.pixelStorei(p,0);
 console.log(JSON.stringify({phase:'foreign-feedback',comparisons}));const feedback=gl.createTransformFeedback(),dummy=gl.createBuffer();gl.bindBuffer(gl.COPY_WRITE_BUFFER,dummy);gl.bufferData(gl.COPY_WRITE_BUFFER,128,gl.DYNAMIC_READ);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);
 gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);
 let originalForeignFailure;upload(fixture(513));try{await submit(owners.original,source,513,fresh([{start:0,count:513}]),'known-foreign');}catch(e){originalForeignFailure=String(e);}check(originalForeignFailure?.includes('MORPH_CERTIFICATE_STATUS'),'Original foreign failure changed');
 await compare(fixture(513),undefined,source,true);check(gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===feedback&&gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0)===dummy&&gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)===null,'Named TF changed');
 gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,1,dummy);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);
 await compare(fixture(513),undefined,source,true);check(gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===null&&gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,1)===dummy&&gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)===null,'Default TF changed');
 gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,1,null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);
 gl.useProgram(owners.candidate.program);gl.bindVertexArray(owners.candidate.vao);gl.enable(gl.RASTERIZER_DISCARD);gl.beginTransformFeedback(gl.POINTS);
 for(const owner of Object.values(owners)){let rejected=false;try{owner.enqueue(source,513,fresh([{start:0,count:513}]));}catch(e){rejected=String(e).includes('SUMMARY_FOREIGN_ACTIVE');}check(rejected&&gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE),'Active foreign TF changed');}
 gl.endTransformFeedback();gl.disable(gl.RASTERIZER_DISCARD);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindVertexArray(null);gl.useProgram(null);gl.deleteTransformFeedback(feedback);gl.deleteBuffer(dummy);check(gl.getError()===gl.NO_ERROR,'Foreign TF GL');
 console.log(JSON.stringify({phase:'actual-morph',comparisons}));const input=new Uint8Array(384*128),view=new DataView(input.buffer),deltas=new Float32Array(384*24);
 for(let v=0;v<384;v++){for(const[i,n]of [[0,v/384],[1,(v%7)/7],[2,-v/384],[3,1],[5,1],[8,1],[11,1],[13,1],[20,1]])view.setFloat32(v*128+i*4,n,true);deltas[v*24]=.05;deltas[v*24+4]=.04;deltas[v*24+9]=-.03;deltas[v*24+14]=.02;deltas[v*24+18]=.01;}
 const kernel=new WebGlSkinner(gl,input,1,{deltas,targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null});kernel.prepareInstancing();
 const jobs=Array.from({length:128},(_,i)=>({kernel,weights:[Math.sin(i),Math.cos(i)],palette:new Uint8Array(new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,i,0,0,1]).buffer)}));
 let arena=WebGlSkinner.submitUnpublishedInstancedBatch(jobs,undefined,undefined,undefined,undefined,undefined,'copy');
 const full=read(arena.buffer,new Float32Array(49152*16)),segments=Array.from({length:128},(_,i)=>({start:i*384,count:384}));await compare(full,segments,arena.buffer);
 const expected=cpu(full,segments),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');check(ext,'GPU timestamp extension');
 const samples={original:[],candidate:[]};
 for(let pair=-4;pair<30;pair++)for(const mode of pair%2?['candidate','original']:['original','candidate']){
  console.log(JSON.stringify({phase:'timing',pair,mode}));const target=fresh(segments),owner=owners[mode],started=performance.now();
  arena=WebGlSkinner.submitUnpublishedInstancedBatch(jobs,undefined,undefined,undefined,arena,undefined,'copy');
  const query=gl.createQuery(),enqueueStart=performance.now();gl.beginQuery(ext.TIME_ELAPSED_EXT,query);owner.enqueue(arena.buffer,49152,target);gl.endQuery(ext.TIME_ELAPSED_EXT);
  const enqueueMs=performance.now()-enqueueStart;let readMs;
  const id='pair:'+pair+mode,accepted=await wait(new ControllerGpuCandidate(gl,id,{validateAndPublish:()=>{const t=performance.now(),r=owner.read();readMs=performance.now()-t;return r;},cancel:()=>owner.cancel()}),id);
  const totalMs=performance.now()-started;check(accepted&&equal({bounds:target.map(t=>({min:t.min,max:t.max})),error:undefined},expected),'Paired parity');
  const deadline=performance.now()+5000;while(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){check(performance.now()<deadline,'Query timeout');await pause();}
  check(!gl.getParameter(ext.GPU_DISJOINT_EXT),'Disjoint GPU clock');const gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;gl.deleteQuery(query);
  if(pair>=0)samples[mode].push({pair,totalMs,enqueueMs,readMs,gpuMs});await new Promise(requestAnimationFrame);
 }
 gl.deleteBuffer(arena.buffer);kernel.dispose();gl.deleteBuffer(source);owners.original.dispose();owners.candidate.dispose();
 check(gl.getError()===gl.NO_ERROR,'Final GL error');check(owned.size===0&&allocated===deleted,'Lifetime');
 const stats=rows=>Object.fromEntries(['totalMs','enqueueMs','readMs','gpuMs'].map(k=>{const v=rows.map(r=>r[k]).sort((a,b)=>a-b);return[k,{p50:(v[14]+v[15])/2,p95:v[28],max:v.at(-1)}];}));
 return{status:'PASS',comparisons,compared,certified,fallbacks,invalid,validFallbacks,controls,originalForeignFailure,foreignStateRestored:true,foreignNamedAndDefaultTf:true,foreignActiveTfRejected:true,actualParts:128,actualVertices:49152,pairs:30,samples,timing:{original:stats(samples.original),candidate:stats(samples.candidate)},allocated,deleted,ownedAfterClose:owned.size,qualification:'NOT_RUN'};
};
