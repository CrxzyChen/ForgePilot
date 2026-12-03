// Isolated feasibility only. Ordinary Studio does not import this module.
import {ControllerGpuCandidate} from '../../studio/electron/renderer/controller-gpu-candidate.ts';

export type SummarySegment = {start:number;count:number};
const vertex=`#version 300 es
precision highp float;precision highp int;
layout(location=0) in uvec2 range;
uniform highp usampler2D sourceBits;
flat out uvec4 lower;flat out uvec4 upper;
uint order(uint value){return (value&0x80000000u)!=0u?~value:value^0x80000000u;}
void main(){
 lower=uvec4(0xff800000u,0xff800000u,0xff800000u,0u);
 upper=uvec4(0x007fffffu,0x007fffffu,0x007fffffu,0xffffffffu);
 for(uint i=0u;i<256u;i++){
  if(i>=range.y)break;
  uint at=range.x+i;ivec2 texel=ivec2(int((at%256u)*4u),int(at/256u));
  uvec4 p=texelFetch(sourceBits,texel,0),n=texelFetch(sourceBits,texel+ivec2(1,0),0);
  if(n.w!=0x3f800000u){lower.w=1u;upper.w=at;break;}
  bool failed=false;
  for(int axis=0;axis<3;axis++){
   uint bits=p[axis];
   if((bits&0x7fffffffu)>=0x7f800000u){lower.w=2u;upper.w=at;failed=true;break;}
   uint key=order(bits);lower[axis]=min(lower[axis],key);upper[axis]=max(upper[axis],key);
  }
  if(failed)break;
 }
 gl_Position=vec4(0.0);gl_PointSize=1.0;
}`;
const fragment=`#version 300 es
precision highp float;out vec4 color;void main(){color=vec4(0.0);}`;
const messages=['','动画变形产生退化切线框架。','动画变形坐标无效。'];

/** Complete non-morph validation using integer encodings of the actual output.
 * Fixed private storage; no public handles, production fallback or allocation policy. */
export class GpuOutputSummaryPrototype {
 private program:WebGLProgram|null=null;
 private vao:WebGLVertexArrayObject|null=null;
 private feedback:WebGLTransformFeedback|null=null;
 private texture:WebGLTexture|null=null;
 private staging:WebGLBuffer|null=null;
 private descriptors:WebGLBuffer|null=null;
 private output:WebGLBuffer|null=null;
 private candidate:ControllerGpuCandidate<Uint32Array>|undefined;
 private closed=false;
 readonly capacityVertices=65536;
 readonly capacityBlocks=1024;
 readonly residentGpuBytes=this.capacityVertices*64*2+this.capacityBlocks*40;
 private readonly ranges=new Uint32Array(this.capacityBlocks*2);
 private readonly scratch=new Uint32Array(this.capacityBlocks*8);
 constructor(private readonly gl:WebGL2RenderingContext){
  const shaders:WebGLShader[]=[];
  try{
   if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');
   for(const[type,source]of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]as const){
    const shader=gl.createShader(type);if(!shader)throw Error('SUMMARY_SHADER_ALLOCATION');shaders.push(shader);
    gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('SUMMARY_SHADER:'+gl.getShaderInfoLog(shader));
   }
   this.program=gl.createProgram();if(!this.program)throw Error('SUMMARY_PROGRAM_ALLOCATION');
   for(const shader of shaders)gl.attachShader(this.program,shader);
   gl.transformFeedbackVaryings(this.program,['lower','upper'],gl.INTERLEAVED_ATTRIBS);gl.linkProgram(this.program);
   if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error('SUMMARY_LINK:'+gl.getProgramInfoLog(this.program));
   this.vao=gl.createVertexArray();this.feedback=gl.createTransformFeedback();this.texture=gl.createTexture();
   this.staging=gl.createBuffer();this.descriptors=gl.createBuffer();this.output=gl.createBuffer();
   if(!this.vao||!this.feedback||!this.texture||!this.staging||!this.descriptors||!this.output)throw Error('SUMMARY_STORAGE_ALLOCATION');
   this.state(()=>{
    gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityVertices*64,gl.DYNAMIC_COPY);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.output);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityBlocks*32,gl.DYNAMIC_READ);
    gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.descriptors);gl.bufferData(gl.ARRAY_BUFFER,this.ranges.byteLength,gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribIPointer(0,2,gl.UNSIGNED_INT,8,0);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,1024,this.capacityVertices/256);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    this.check();
   });
  }catch(e){this.dispose();throw e;}finally{for(const shader of shaders)gl.deleteShader(shader);}
 }
 private check(){const error=this.gl.getError();if(error!==this.gl.NO_ERROR)throw Error('SUMMARY_GL:'+error);}
 private state<T>(work:()=>T):T{
  const gl=this.gl,parameters=[gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.TRANSFORM_FEEDBACK_BINDING,gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,gl.ARRAY_BUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.ACTIVE_TEXTURE]as const;
  const [program,vao,feedback,tf,array,read,write,unpack,active]=parameters.map(p=>gl.getParameter(p));
  const stores=[gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_COLORSPACE_CONVERSION_WEBGL];
  const values=stores.map(p=>gl.getParameter(p)),discard=gl.isEnabled(gl.RASTERIZER_DISCARD);
  gl.activeTexture(gl.TEXTURE0);const texture=gl.getParameter(gl.TEXTURE_BINDING_2D),sampler=gl.getParameter(gl.SAMPLER_BINDING);
  try{return work();}finally{
   gl.useProgram(program);gl.bindVertexArray(vao);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,tf);
   gl.bindBuffer(gl.ARRAY_BUFFER,array);gl.bindBuffer(gl.COPY_READ_BUFFER,read);gl.bindBuffer(gl.COPY_WRITE_BUFFER,write);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,unpack);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.bindSampler(0,sampler);gl.activeTexture(active);
   stores.forEach((p,i)=>gl.pixelStorei(p,values[i]));if(discard)gl.enable(gl.RASTERIZER_DISCARD);else gl.disable(gl.RASTERIZER_DISCARD);
  }
 }
 submit(source:WebGLBuffer,vertices:number,segments:readonly SummarySegment[],identity:string){
  if(this.closed||this.candidate)throw Error('SUMMARY_LIFETIME');
  if(this.gl.getParameter(this.gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');
  if(!Number.isSafeInteger(vertices)||vertices<1||vertices>this.capacityVertices||segments.length>256)throw Error('SUMMARY_CAPACITY');
  let blocks=0;
  for(const s of segments){
   if(!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.count)||s.start<0||s.count<0||s.start+s.count>vertices)throw Error('SUMMARY_RANGE');
   for(let at=0;at<s.count;at+=256){if(blocks>=this.capacityBlocks)throw Error('SUMMARY_CAPACITY');this.ranges[blocks*2]=s.start+at;this.ranges[blocks*2+1]=Math.min(256,s.count-at);blocks++;}
  }
  if(!blocks)throw Error('SUMMARY_EMPTY');
  const gl=this.gl;
  this.state(()=>{
   gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.feedback);gl.bindVertexArray(this.vao);
   gl.bindBuffer(gl.COPY_READ_BUFFER,source);if(gl.getBufferParameter(gl.COPY_READ_BUFFER,gl.BUFFER_SIZE)<vertices*64)throw Error('SUMMARY_SOURCE_SIZE');
   gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,vertices*64);
   gl.activeTexture(gl.TEXTURE0);gl.bindSampler(0,null);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,this.staging);
   for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS])gl.pixelStorei(p,0);
   gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
   gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1024,Math.ceil(vertices/256),gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);
   gl.useProgram(this.program);gl.uniform1i(gl.getUniformLocation(this.program!,'sourceBits'),0);
   gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.descriptors);gl.bufferSubData(gl.ARRAY_BUFFER,0,this.ranges.subarray(0,blocks*2));
   gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,this.output);gl.enable(gl.RASTERIZER_DISCARD);
   let active=false;
   try{gl.beginTransformFeedback(gl.POINTS);active=true;gl.drawArrays(gl.POINTS,0,blocks);}finally{if(active)gl.endTransformFeedback();gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);}
   this.check();
  });
  this.candidate=new ControllerGpuCandidate(gl,identity,{validateAndPublish:()=>{
   const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),feedback=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),generic=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING);
   try{gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);gl.bindBuffer(gl.COPY_READ_BUFFER,this.output);const view=this.scratch.subarray(0,blocks*8);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,view);this.check();return view.slice();}
   finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,generic);this.candidate=undefined;}
  },cancel:()=>{this.candidate=undefined;}});
  return this.candidate;
 }
 cancel(){this.candidate?.cancel();this.candidate=undefined;}
 dispose(){if(this.closed)return;this.closed=true;this.cancel();const gl=this.gl;
  gl.deleteBuffer(this.staging);gl.deleteBuffer(this.descriptors);gl.deleteBuffer(this.output);gl.deleteTexture(this.texture);gl.deleteVertexArray(this.vao);gl.deleteTransformFeedback(this.feedback);gl.deleteProgram(this.program);
  this.staging=this.descriptors=this.output=null;this.texture=null;this.vao=null;this.feedback=null;this.program=null;
 }
}

export function applyGpuOutputSummary(summary:Uint32Array,segments:readonly SummarySegment[],bounds:{min:number[];max:number[]}[]){
 const bits=new Uint32Array(1),float=new Float32Array(bits.buffer);
 const value=(key:number)=>{bits[0]=(key&0x80000000)!==0?key^0x80000000:~key;return float[0]!;};
 const expected=segments.reduce((n,s)=>n+Math.ceil(s.count/256),0);
 if(summary.length!==expected*8||bounds.length!==segments.length||bounds.some(b=>b.min===b.max||b.min.length!==3||b.max.length!==3))throw Error('SUMMARY_SHAPE');
 let block=0;
 for(let index=0;index<segments.length;index++)for(let at=0;at<segments[index]!.count;at+=256){
  const base=block++*8,code=summary[base+3]!,vertex=summary[base+7]!;
  if(code>2||(code===0?vertex!==0xffffffff:vertex<segments[index]!.start+at||vertex>=segments[index]!.start+Math.min(at+256,segments[index]!.count)))throw Error('SUMMARY_STATUS');
  const bound=bounds[index]!;
  for(let axis=0;axis<3;axis++){bound.min[axis]=Math.min(bound.min[axis]!,value(summary[base+axis]!));bound.max[axis]=Math.max(bound.max[axis]!,value(summary[base+4+axis]!));}
  if(code)throw Error(messages[code]);
 }
}
