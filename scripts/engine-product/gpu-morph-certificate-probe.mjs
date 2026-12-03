import {GpuMorphCertificatePrototype,applyMorphCertificate,morphCertificateIntegerFunctions} from './gpu-morph-certificate-prototype.ts';
import {GpuOutputSummaryPrototype} from './gpu-output-raster-summary-prototype.ts';
import {validateSkinOutputSegment} from '../../studio/electron/renderer/skin-output-numeric-kernel.ts';
import {WebGlSkinner} from '../../studio/electron/renderer/webgl-animation-skinner.ts';
import {ControllerGpuCandidate} from '../../studio/electron/renderer/controller-gpu-candidate.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
const equal=(a,b)=>Array.isArray(a)&&Array.isArray(b)?a.length===b.length&&a.every((v,i)=>equal(v,b[i])):a&&b&&typeof a==='object'&&typeof b==='object'?Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k])):Object.is(a,b);
const wait=async(c,id)=>{const until=performance.now()+5000;while(true){const r=c.poll(id);if(r.status==='ready')return r.value;check(performance.now()<until,'Deadline');await new Promise(r=>setTimeout(r,0));}};
const bounds=(segments,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity])=>segments.map(()=>({min:[...min],max:[...max]}));
const cpu=(values,segments,min,max)=>{const result={bounds:bounds(segments,min,max),error:undefined};try{segments.forEach((s,i)=>validateSkinOutputSegment(values,s.start*16,(s.start+s.count)*16,true,result.bounds[i].min,result.bounds[i].max));}catch(e){result.error=e.message;}return result;};
const fixture=n=>{const data=new Float32Array(n*16);for(let v=0;v<n;v++){const i=v*16;data[i]=v;data[i+1]=-v;data[i+2]=v%2?-0:0;data[i+3]=1;data[i+4]=1;data[i+7]=1;data[i+9]=1;data[i+11]=v%2?-1:1;data[i+12]=1;}return data;};
let seed=0x91b53;const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;};
window.run=async()=>{
 const gl=document.createElement('canvas').getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'WebGL2');const live=new Set();let allocated=0,deleted=0;
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback','Sync','Sampler','Framebuffer']){const name=type==='Sync'?'fenceSync':'create'+type,make=gl[name].bind(gl),remove=gl['delete'+type].bind(gl);gl[name]=(...args)=>{const v=make(...args);if(v){live.add(v);allocated++;}return v;};gl['delete'+type]=v=>{if(v){check(live.delete(v),'Duplicate '+type);deleted++;}return remove(v);};}
 const source=gl.createBuffer(),certificate=new GpuMorphCertificatePrototype(gl);let ordinal=0,comparisons=0,certified=0,fallbacks=0,rejections=0,validFallbacks=0;
 const upload=data=>{const previous=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_WRITE_BUFFER,source);gl.bufferData(gl.COPY_WRITE_BUFFER,data,gl.DYNAMIC_READ);}finally{gl.bindBuffer(gl.COPY_WRITE_BUFFER,previous);}check(gl.getError()===gl.NO_ERROR,'Upload');};
 const read=(buffer,output)=>{const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,output);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);}check(gl.getError()===gl.NO_ERROR&&!gl.isContextLost(),'Readback');return output;};
 const compare=async(data,segments=[{start:0,count:data.length/16}],min,max,buffer=source,expect)=>{
  if(buffer===source)upload(data);const id='morph:'+ ++ordinal,raw=await wait(certificate.submit(buffer,data.length/16,segments,id),id);
  const expected=cpu(data,segments,min,max),target=bounds(segments,min,max),initial=structuredClone(target);const accepted=applyMorphCertificate(raw,segments,target);
  if(expect!==undefined)check(accepted===expect,'Unexpected certificate '+ordinal);
  let actual;
  if(accepted){check(!expected.error,'False positive '+ordinal);actual={bounds:target,error:undefined};certified++;}
  else{check(equal(target,initial),'Fallback mutated bounds');actual=cpu(read(buffer,new Float32Array(data.length)),segments,min,max);fallbacks++;if(!expected.error)validFallbacks++;}
  check(equal(actual,expected),'CPU parity '+JSON.stringify({ordinal,actual,expected}));comparisons++;if(expected.error)rejections++;
  const copied=read(buffer,new Uint32Array(data.length)),bits=new Uint32Array(data.buffer,data.byteOffset,data.length);check(copied.every((v,i)=>v===bits[i]),'Source changed');return{raw,accepted};
 };
 // Direct arithmetic oracle checks the same GLSL helpers, independent of acceptance.
 const arithmetic=new GpuOutputSummaryPrototype(gl,`#version 300 es
 precision highp float;precision highp int;uniform highp usampler2D sourceBits;uniform highp usampler2D ranges;layout(location=0)out uvec4 result;
 ${morphCertificateIntegerFunctions}
 void main(){uint at=texelFetch(ranges,ivec2(0,int(gl_FragCoord.y)),0).x;ivec2 coord=ivec2(int((at%256u)*4u),int(at/256u));uvec4 p=texelFetch(sourceBits,coord,0);uvec2 v=product(p.x,p.y);result=uvec4(v,q16(p.z),0u);}`);
 let arithmeticCases=0;
 for(let batch=0;batch<8;batch++){
  const raw=new Uint32Array(256*16),view=new Float32Array(raw.buffer),pairs=[];
  for(let i=0;i<256;i++){const edges=[0,1,32767,65535,65536,65537,131071,131072];const a=i<64?edges[i%8]:Math.floor(random()*131073),b=i<64?edges[Math.floor(i/8)]:Math.floor(random()*131073);raw[i*16]=a;raw[i*16+1]=b;view[i*16+2]=Math.fround((random()*4-2)*Math.pow(2,-(i%30)));pairs.push([a,b,Math.trunc(Math.abs(view[i*16+2])*65536)]);}
  upload(raw);const id='math:'+batch,values=await wait(arithmetic.submit(source,256,Array.from({length:256},(_,i)=>({start:i,count:1})),id),id);
  pairs.forEach(([a,b,q],i)=>{const product=BigInt(a)*BigInt(b);check(values[i*8]===Number(product>>32n)&&values[i*8+1]===Number(product&0xffffffffn)&&values[i*8+2]===q,'Integer arithmetic '+i);arithmeticCases++;});
 }
 arithmetic.dispose();
 const base=fixture(513),bits=new Uint32Array(base.buffer),positions=[0,0x80000000,1,0x80000001,0x007fffff,0x807fffff,0x7f7fffff,0xff7fffff];
 for(let v=0;v<513;v++){bits[v*16]=positions[v%positions.length];bits[v*16+1]=positions[(v+1)%positions.length];bits[v*16+3]=positions[(v+2)%positions.length];bits[v*16+15]=positions[(v+3)%positions.length];}
 await compare(base,undefined,undefined,undefined,source,true);
 await compare(base,[{start:1,count:255},{start:256,count:257},{start:0,count:0}],undefined,undefined,source,true);
 for(const value of [0,-0,NaN,Infinity,-Infinity])await compare(base,undefined,[value,value,value],[value,value,value],source,true);
 for(const at of [0,255,256,512])for(let lane=0;lane<16;lane++)for(const poison of [0x7f800000,0xff800000,0x7fc00001,0xffc01234]){const old=bits[at*16+lane];bits[at*16+lane]=poison;await compare(base,undefined,undefined,undefined,source,false);bits[at*16+lane]=old;}
 const thresholds=[-.0011,-.001001,-.001,-.000999,-.0007,-.00049,-.0001,0,.0001,.00049,.0007,.000999,.001,.001001,.0011];
 for(const lane of [4,9,12])for(const delta of thresholds){const data=fixture(513);data[256*16+lane]=Math.sqrt(1+delta);await compare(data);}
 for(const delta of thresholds){const data=fixture(513);data[255*16+8]=delta;data[255*16+9]=Math.sqrt(1-delta*delta);await compare(data);}
 for(const value of [0,-0,2,-2,Math.fround(1+2**-23),-1,1])for(const lane of [7,11]){const data=fixture(513);data[512*16+lane]=value;await compare(data);}
 // First error and partial prior-segment bounds must survive a whole-transaction fallback.
 const order=fixture(513);order[16*10+0]=NaN;order[16*512+7]=0;await compare(order,[{start:0,count:256},{start:256,count:257}],undefined,undefined,source,false);
 const rotations=fixture(8192);
 for(let v=0;v<8192;v++){
  let n=[random()*2-1,random()*2-1,random()*2-1];const length=Math.hypot(...n);n=n.map(x=>x/length);
  let t=Math.abs(n[0])<.8?[0,-n[2],n[1]]:[-n[1],n[0],0];const tl=Math.hypot(...t);t=t.map(x=>x/tl);
  rotations.set(n,v*16+4);rotations.set(t,v*16+8);rotations.set(n,v*16+12);
 }
 await compare(rotations,undefined,undefined,undefined,source,true);
 // Malformed metadata is rejected without applying earlier certified bounds.
 upload(fixture(513));const metadata=await wait(certificate.submit(source,513,[{start:0,count:513}],'metadata'),'metadata'),malformed=metadata.slice(),target=bounds([{}]),initial=structuredClone(target);malformed[19]=7;let error;try{applyMorphCertificate(malformed,[{start:0,count:513}],target);}catch(e){error=String(e);}check(error?.includes('STATUS')&&equal(target,initial),'Malformed certificate mutated bounds');
 // Deliberately populate unrelated GL state before submission and readback.
 const dummy=gl.createBuffer(),vao=gl.createVertexArray(),feedback=gl.createTransformFeedback(),texture=gl.createTexture(),sampler=gl.createSampler(),framebuffer=gl.createFramebuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);await wait(new ControllerGpuCandidate(gl,'fixture-drain',{validateAndPublish:()=>true,cancel:()=>{}}),'fixture-drain');gl.bindVertexArray(vao);gl.vertexAttribDivisor(8,7);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);
 gl.bindBuffer(gl.COPY_READ_BUFFER,dummy);gl.bindBuffer(gl.COPY_WRITE_BUFFER,dummy);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,dummy);
 gl.bindBuffer(gl.PIXEL_PACK_BUFFER,dummy);gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.viewport(4,5,6,7);gl.colorMask(false,true,false,true);
 for(const p of [gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER])gl.enable(p);
 for(const[p,v]of [[gl.PACK_ROW_LENGTH,9],[gl.PACK_SKIP_ROWS,1],[gl.PACK_SKIP_PIXELS,2],[gl.PACK_ALIGNMENT,8]])gl.pixelStorei(p,v);
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.bindSampler(0,sampler);gl.activeTexture(gl.TEXTURE3);gl.enable(gl.RASTERIZER_DISCARD);
 for(const[p,v]of [[gl.UNPACK_ROW_LENGTH,9],[gl.UNPACK_SKIP_ROWS,1],[gl.UNPACK_SKIP_PIXELS,2],[gl.UNPACK_ALIGNMENT,8],[gl.UNPACK_FLIP_Y_WEBGL,true],[gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true]])gl.pixelStorei(p,v);
 const state=()=>{const values=[gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.TRANSFORM_FEEDBACK_BINDING,gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,gl.ARRAY_BUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.ACTIVE_TEXTURE,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_COLORSPACE_CONVERSION_WEBGL].map(p=>gl.getParameter(p));values.push(gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0),gl.getVertexAttrib(8,gl.VERTEX_ATTRIB_ARRAY_DIVISOR),gl.isEnabled(gl.RASTERIZER_DISCARD));const active=gl.getParameter(gl.ACTIVE_TEXTURE);gl.activeTexture(gl.TEXTURE0);values.push(gl.getParameter(gl.TEXTURE_BINDING_2D),gl.getParameter(gl.SAMPLER_BINDING));gl.activeTexture(active);return values;};
 const rasterState=()=>[gl.PIXEL_PACK_BUFFER_BINDING,gl.DRAW_FRAMEBUFFER_BINDING,gl.READ_FRAMEBUFFER_BINDING,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS,gl.PACK_ALIGNMENT,gl.READ_BUFFER].map(p=>gl.getParameter(p)).concat(Array.from(gl.getParameter(gl.VIEWPORT)),Array.from(gl.getParameter(gl.COLOR_WRITEMASK)),[gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER].map(p=>gl.isEnabled(p)));
 const foreign=state(),rasterForeign=rasterState();await compare(base,undefined,undefined,undefined,source,true);check(state().every((v,i)=>v===foreign[i]),'Foreign GL state changed');check(rasterState().every((v,i)=>v===rasterForeign[i]),'Foreign raster state changed');
 gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,1,dummy);const defaultForeign=state(),defaultRaster=rasterState();await compare(base,undefined,undefined,undefined,source,true);check(state().every((v,i)=>v===defaultForeign[i])&&rasterState().every((v,i)=>v===defaultRaster[i])&&gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,1)===dummy,'Default TF state changed');gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,1,null);
 gl.bindVertexArray(null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);for(const target of [gl.ARRAY_BUFFER,gl.TRANSFORM_FEEDBACK_BUFFER,gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,gl.PIXEL_UNPACK_BUFFER])gl.bindBuffer(target,null);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null);gl.bindSampler(0,null);gl.disable(gl.RASTERIZER_DISCARD);
 for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS])gl.pixelStorei(p,0);gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
 gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.colorMask(true,true,true,true);for(const p of [gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS])gl.pixelStorei(p,0);gl.pixelStorei(gl.PACK_ALIGNMENT,4);for(const p of [gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE])gl.disable(p);
 gl.deleteVertexArray(vao);gl.deleteTransformFeedback(feedback);gl.deleteTexture(texture);gl.deleteSampler(sampler);gl.deleteFramebuffer(framebuffer);gl.deleteBuffer(dummy);

 const input=new Uint8Array(384*128),view=new DataView(input.buffer),deltas=new Float32Array(384*24);
 for(let v=0;v<384;v++){for(const[i,n]of [[0,v/384],[1,(v%7)/7],[2,-v/384],[3,1],[5,1],[8,1],[11,1],[13,1],[20,1]])view.setFloat32(v*128+i*4,n,true);deltas[v*24]=.05;deltas[v*24+4]=.04;deltas[v*24+9]=-.03;deltas[v*24+14]=.02;deltas[v*24+18]=.01;}
 const morph={deltas,targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null};const kernel=new WebGlSkinner(gl,input,1,morph);kernel.prepareInstancing();
 const jobs=Array.from({length:128},(_,i)=>({kernel,weights:[Math.sin(i),Math.cos(i)],palette:new Uint8Array(new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,i,0,0,1]).buffer)}));
 let arena=WebGlSkinner.submitUnpublishedInstancedBatch(jobs);const full=new Float32Array(49152*16),segments=Array.from({length:128},(_,i)=>({start:i*384,count:384}));read(arena.buffer,full);
 const actual=await compare(full,segments,undefined,undefined,arena.buffer,true);check(actual.raw.byteLength===8192,'Summary bytes');
 const offset=(49152-1)*16,original=full.slice(offset,offset+16);full[offset+7]=0;
 const writeLast=()=>{const old=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);gl.bindBuffer(gl.COPY_WRITE_BUFFER,arena.buffer);gl.bufferSubData(gl.COPY_WRITE_BUFFER,offset*4,full.subarray(offset));gl.bindBuffer(gl.COPY_WRITE_BUFFER,old);};
 writeLast();await compare(full,segments,undefined,undefined,arena.buffer,false);
 full.set(original,offset);for(let i=4;i<7;i++)full[offset+i]*=Math.sqrt(1.0008);writeLast();const validLate=await compare(full,segments,undefined,undefined,arena.buffer,false);check(!cpu(full,segments).error&&!validLate.accepted,'Valid near-threshold fallback');
 arena=WebGlSkinner.submitUnpublishedInstancedBatch(jobs,undefined,undefined,undefined,arena);read(arena.buffer,full);const expected=cpu(full,segments);check(!expected.error,'Actual morph output');
 const samples={full:[],certificate:[]};
 for(let pair=-4;pair<30;pair++)for(const mode of pair%2?['certificate','full']:['full','certificate']){
  const started=performance.now();arena=WebGlSkinner.submitUnpublishedInstancedBatch(jobs,undefined,undefined,undefined,arena);const submitted=performance.now(),id='pair:'+pair+':'+mode;let result,bytes,fallback=false;
  if(mode==='full'){result=await wait(new ControllerGpuCandidate(gl,id,{validateAndPublish:()=>cpu(read(arena.buffer,full),segments),cancel:()=>{}}),id);bytes=full.byteLength;}
  else{const raw=await wait(certificate.submit(arena.buffer,49152,segments,id),id),target=bounds(segments);bytes=raw.byteLength;if(applyMorphCertificate(raw,segments,target))result={bounds:target,error:undefined};else{fallback=true;bytes+=full.byteLength;result=cpu(read(arena.buffer,full),segments);}}
  const ended=performance.now();check(equal(result,expected),'Paired morph parity');if(pair>=0)samples[mode].push({total:ended-started,submit:submitted-started,validation:ended-submitted,bytes,fallback});await new Promise(requestAnimationFrame);
 }
 gl.deleteBuffer(arena.buffer);kernel.dispose();gl.deleteBuffer(source);certificate.dispose();check(live.size===0&&allocated===deleted,'Lifetime');check(gl.getError()===gl.NO_ERROR,'Final GL');
 const stats=rows=>Object.fromEntries(['total','submit','validation'].map(k=>{const v=rows.map(r=>r[k]).sort((a,b)=>a-b);return[k,{p50:(v[14]+v[15])/2,p95:v[28],maximum:v.at(-1)}];}));
 return{status:'PASS',arithmeticCases,comparisons,certified,fallbacks,rejections,validFallbacks,randomCertifiedVertices:8192,actualMorphOutputs:128,actualMorphVertices:49152,actualLateCorruption:true,settledNamedAndDefaultForeignStateRestored:true,actualValidFallback:true,wholeFallbackBoundsUntouched:true,malformedMetadataRejected:true,allSourceBytesPreserved:true,allocated,deleted,ownedAfterClose:live.size,sourceBytes:full.byteLength,summaryBytes:actual.raw.byteLength,pairs:30,samples,timing:{full:stats(samples.full),certificate:stats(samples.certificate)},qualification:'NOT_RUN',scope:'Actual GPU morph conservative certificates with unchanged full CPU fallback; isolated arithmetic/parity/cost only, no ordinary integration/input qualification.'};
};
