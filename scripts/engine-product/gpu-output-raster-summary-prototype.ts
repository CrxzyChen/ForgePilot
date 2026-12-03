// Isolated alternative after the transform-feedback summary state failure.
import {ControllerGpuCandidate} from '../../studio/electron/renderer/controller-gpu-candidate.ts';
import type {SummarySegment} from './gpu-output-summary-prototype.ts';
export {applyGpuOutputSummary} from './gpu-output-summary-prototype.ts';
const vertex=`#version 300 es
void main(){vec2 p=gl_VertexID==0?vec2(-1.0,-1.0):gl_VertexID==1?vec2(3.0,-1.0):vec2(-1.0,3.0);gl_Position=vec4(p,0.0,1.0);}`;
const fragment=`#version 300 es
precision highp float;precision highp int;
uniform highp usampler2D sourceBits;uniform highp usampler2D ranges;
layout(location=0) out uvec4 result;
uint order(uint value){return (value&0x80000000u)!=0u?~value:value^0x80000000u;}
void main(){
 uvec2 range=texelFetch(ranges,ivec2(0,int(gl_FragCoord.y)),0).xy;
 uvec4 lower=uvec4(0xff800000u,0xff800000u,0xff800000u,0u);
 uvec4 upper=uvec4(0x007fffffu,0x007fffffu,0x007fffffu,0xffffffffu);
 for(uint i=0u;i<256u;i++){
  if(i>=range.y)break;
  uint at=range.x+i;ivec2 texel=ivec2(int((at%256u)*4u),int(at/256u));
  uvec4 p=texelFetch(sourceBits,texel,0),n=texelFetch(sourceBits,texel+ivec2(1,0),0);
  if(n.w!=0x3f800000u){lower.w=1u;upper.w=at;break;}
  bool failed=false;
  for(int axis=0;axis<3;axis++){
   uint bits=p[axis];if((bits&0x7fffffffu)>=0x7f800000u){lower.w=2u;upper.w=at;failed=true;break;}
   uint key=order(bits);lower[axis]=min(lower[axis],key);upper[axis]=max(upper[axis],key);
  }
  if(failed)break;
 }
 result=int(gl_FragCoord.x)==0?lower:upper;
}`;
export class GpuOutputSummaryPrototype {
 private program:WebGLProgram|null=null;
 private vao:WebGLVertexArrayObject|null=null;
 private framebuffer:WebGLFramebuffer|null=null;
 private texture:WebGLTexture|null=null;
 private descriptorTexture:WebGLTexture|null=null;
 private outputTexture:WebGLTexture|null=null;
 private staging:WebGLBuffer|null=null;
 private output:WebGLBuffer|null=null;
 private candidate:ControllerGpuCandidate<Uint32Array>|undefined;
 private closed=false;
 readonly capacityVertices=65536;
 readonly capacityBlocks=1024;
 readonly residentGpuBytes=this.capacityVertices*64*2+this.capacityBlocks*80;
 private readonly ranges=new Uint32Array(this.capacityBlocks*4);
 private readonly scratch=new Uint32Array(this.capacityBlocks*8);
 private readonly invalid=new Uint32Array(4);
 constructor(private readonly gl:WebGL2RenderingContext,fragmentSource=fragment){
  const shaders:WebGLShader[]=[];
  try{
   if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');
   for(const[type,source]of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragmentSource]]as const){const shader=gl.createShader(type);if(!shader)throw Error('SUMMARY_SHADER_ALLOCATION');shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('SUMMARY_SHADER:'+gl.getShaderInfoLog(shader));}
   this.program=gl.createProgram();if(!this.program)throw Error('SUMMARY_PROGRAM_ALLOCATION');for(const shader of shaders)gl.attachShader(this.program,shader);gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error('SUMMARY_LINK:'+gl.getProgramInfoLog(this.program));
   this.vao=gl.createVertexArray();this.framebuffer=gl.createFramebuffer();this.texture=gl.createTexture();this.descriptorTexture=gl.createTexture();this.outputTexture=gl.createTexture();this.staging=gl.createBuffer();this.output=gl.createBuffer();
   if(!this.vao||!this.framebuffer||!this.texture||!this.descriptorTexture||!this.outputTexture||!this.staging||!this.output)throw Error('SUMMARY_STORAGE_ALLOCATION');
   this.state(()=>{
    gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityVertices*64,gl.DYNAMIC_COPY);gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.output);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityBlocks*32,gl.DYNAMIC_READ);
    gl.activeTexture(gl.TEXTURE0);
    for(const [texture,width,height]of [[this.texture,1024,this.capacityVertices/256],[this.descriptorTexture,1,this.capacityBlocks],[this.outputTexture,2,this.capacityBlocks]]as const){gl.bindTexture(gl.TEXTURE_2D,texture);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,width,height);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);}
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.outputTexture,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0]);gl.readBuffer(gl.COLOR_ATTACHMENT0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('SUMMARY_FRAMEBUFFER');this.check();
   });
  }catch(e){this.dispose();throw e;}finally{for(const shader of shaders)gl.deleteShader(shader);}
 }
 private check(){if(this.gl.isContextLost())throw Error('SUMMARY_DEVICE_LOST');const error=this.gl.getError();if(error!==this.gl.NO_ERROR)throw Error('SUMMARY_GL:'+error);}
 private state<T>(work:()=>T):T{
  const gl=this.gl,params=[gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.ARRAY_BUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.PIXEL_PACK_BUFFER_BINDING,gl.ACTIVE_TEXTURE,gl.DRAW_FRAMEBUFFER_BINDING,gl.READ_FRAMEBUFFER_BINDING]as const;
  const[program,vao,array,read,write,unpack,pack,active,drawFbo,readFbo]=params.map(p=>gl.getParameter(p));
  const viewport=gl.getParameter(gl.VIEWPORT),mask=gl.getParameter(gl.COLOR_WRITEMASK);
  const enables=[gl.RASTERIZER_DISCARD,gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER],enabled=enables.map(p=>gl.isEnabled(p));
  const stores=[gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS,gl.PACK_ALIGNMENT],values=stores.map(p=>gl.getParameter(p));
  const textures=[gl.TEXTURE0,gl.TEXTURE1].map(unit=>{gl.activeTexture(unit);return[gl.getParameter(gl.TEXTURE_BINDING_2D),gl.getParameter(gl.SAMPLER_BINDING)];});
  try{return work();}finally{
   gl.useProgram(program);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,array);gl.bindBuffer(gl.COPY_READ_BUFFER,read);gl.bindBuffer(gl.COPY_WRITE_BUFFER,write);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,unpack);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,pack);
   gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,drawFbo);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,readFbo);gl.viewport(viewport[0],viewport[1],viewport[2],viewport[3]);gl.colorMask(mask[0],mask[1],mask[2],mask[3]);
   enables.forEach((p,i)=>enabled[i]?gl.enable(p):gl.disable(p));stores.forEach((p,i)=>gl.pixelStorei(p,values[i]));
   textures.forEach(([texture,sampler],i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,texture);gl.bindSampler(i,sampler);});gl.activeTexture(active);
  }
 }
 submit(source:WebGLBuffer,vertices:number,segments:readonly SummarySegment[],identity:string){
  if(this.closed||this.candidate)throw Error('SUMMARY_LIFETIME');
  const gl=this.gl;if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');
  if(!Number.isSafeInteger(vertices)||vertices<1||vertices>this.capacityVertices||segments.length>256)throw Error('SUMMARY_CAPACITY');
  let blocks=0;
  for(const s of segments){if(!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.count)||s.start<0||s.count<0||s.start+s.count>vertices)throw Error('SUMMARY_RANGE');for(let at=0;at<s.count;at+=256){if(blocks>=this.capacityBlocks)throw Error('SUMMARY_CAPACITY');this.ranges[blocks*4]=s.start+at;this.ranges[blocks*4+1]=Math.min(256,s.count-at);blocks++;}}
  if(!blocks)throw Error('SUMMARY_EMPTY');
  this.state(()=>{
   gl.bindBuffer(gl.COPY_READ_BUFFER,source);if(gl.getBufferParameter(gl.COPY_READ_BUFFER,gl.BUFFER_SIZE)<vertices*64)throw Error('SUMMARY_SOURCE_SIZE');gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,vertices*64);
   for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS])gl.pixelStorei(p,0);gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.pixelStorei(gl.PACK_ALIGNMENT,4);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
   gl.activeTexture(gl.TEXTURE0);gl.bindSampler(0,null);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,this.staging);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1024,Math.ceil(vertices/256),gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);
   gl.activeTexture(gl.TEXTURE1);gl.bindSampler(1,null);gl.bindTexture(gl.TEXTURE_2D,this.descriptorTexture);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1,blocks,gl.RGBA_INTEGER,gl.UNSIGNED_INT,this.ranges.subarray(0,blocks*4));
   gl.useProgram(this.program);gl.uniform1i(gl.getUniformLocation(this.program!,'sourceBits'),0);gl.uniform1i(gl.getUniformLocation(this.program!,'ranges'),1);gl.bindVertexArray(this.vao);gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.viewport(0,0,2,blocks);gl.colorMask(true,true,true,true);
   for(const p of [gl.RASTERIZER_DISCARD,gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER])gl.disable(p);
   gl.clearBufferuiv(gl.COLOR,0,this.invalid);gl.drawArrays(gl.TRIANGLES,0,3);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.output);
   const invalid=this.scratch.subarray(0,blocks*8);invalid.fill(0);gl.bufferSubData(gl.PIXEL_PACK_BUFFER,0,invalid);
   gl.readPixels(0,0,2,blocks,gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);this.check();
  });
  this.candidate=new ControllerGpuCandidate(gl,identity,{validateAndPublish:()=>{const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,this.output);const view=this.scratch.subarray(0,blocks*8);view.fill(0);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,view);this.check();return view.slice();}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);this.candidate=undefined;}},cancel:()=>{this.candidate=undefined;}});
  return this.candidate;
 }
 cancel(){this.candidate?.cancel();this.candidate=undefined;}
 dispose(){if(this.closed)return;this.closed=true;this.cancel();const gl=this.gl;gl.deleteBuffer(this.staging);gl.deleteBuffer(this.output);gl.deleteTexture(this.texture);gl.deleteTexture(this.descriptorTexture);gl.deleteTexture(this.outputTexture);gl.deleteVertexArray(this.vao);gl.deleteFramebuffer(this.framebuffer);gl.deleteProgram(this.program);this.staging=this.output=null;this.texture=this.descriptorTexture=this.outputTexture=null;this.vao=null;this.framebuffer=null;this.program=null;}
}
