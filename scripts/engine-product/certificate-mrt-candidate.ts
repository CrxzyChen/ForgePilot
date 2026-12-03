/** Private GPU proof of the unchanged morph CPU validator. Uncertain outputs
 * retain complete CPU validation; this owner never creates a fence or publishes.
 * Integer error bound and failure policy: N08-GPU-MORPH-CERTIFICATE.json. */
export type SkinCertificateTarget={start:number;count:number;min:[number,number,number];max:[number,number,number]};
const vertex=`#version 300 es
void main(){vec2 p=gl_VertexID==0?vec2(-1.0,-1.0):gl_VertexID==1?vec2(3.0,-1.0):vec2(-1.0,3.0);gl_Position=vec4(p,0.0,1.0);}`;
const morphCertificateIntegerFunctions=`
uvec2 add64(uvec2 a,uvec2 b){uint low=a.y+b.y;return uvec2(a.x+b.x+uint(low<a.y),low);}
bool less64(uvec2 a,uvec2 b){return a.x<b.x||(a.x==b.x&&a.y<b.y);}
uvec2 sub64(uvec2 a,uvec2 b){return uvec2(a.x-b.x-uint(a.y<b.y),a.y-b.y);}
uvec2 product(uint a,uint b){
 uint low=(a&65535u)*(b&65535u);
 uint cross=(a>>16u)*(b&65535u)+(b>>16u)*(a&65535u);
 uint combined=low+(cross<<16u);
 return uvec2((a>>16u)*(b>>16u)+(cross>>16u)+uint(combined<low),combined);
}
uint q16(uint bits){
 uint magnitude=bits&0x7fffffffu;
 int exponent=int(magnitude>>23u)-127;
 if(exponent < -16)return 0u;
 return ((magnitude&0x007fffffu)|0x00800000u)>>uint(7-exponent);
}
bool nearUnit(uvec3 v){
 uvec2 sum=add64(add64(product(v.x,v.x),product(v.y,v.y)),product(v.z,v.z));
 return !less64(sum,uvec2(0u,0xffe00000u))&&!less64(uvec2(1u,0x00200000u),sum);
}
bool orthogonal(uvec3 a,uvec3 b,uvec3 abits,uvec3 bbits){
 uvec2 positive=uvec2(0u),negative=uvec2(0u);
 for(int axis=0;axis<3;axis++){
  uvec2 p=product(a[axis],b[axis]);
  if(((abits[axis]^bbits[axis])&0x80000000u)==0u)positive=add64(positive,p);else negative=add64(negative,p);
 }
 uvec2 delta=less64(positive,negative)?sub64(negative,positive):sub64(positive,negative);
 return delta.x==0u&&delta.y<=0x00200000u;
}
bool finite4(uvec4 v){return all(lessThan(v&uvec4(0x7fffffffu),uvec4(0x7f800000u)));}
bool componentRange(uvec3 v){return all(lessThanEqual(v&uvec3(0x7fffffffu),uvec3(0x40000000u)));}
bool certify(uvec4 p,uvec4 n,uvec4 t,uvec4 o){
 if(!finite4(p)||!finite4(n)||!finite4(t)||!finite4(o))return false;
 if(n.w!=0x3f800000u||(t.w&0x7fffffffu)!=0x3f800000u)return false;
 if(!componentRange(n.xyz)||!componentRange(t.xyz)||!componentRange(o.xyz))return false;
 uvec3 nq=uvec3(q16(n.x),q16(n.y),q16(n.z));
 uvec3 tq=uvec3(q16(t.x),q16(t.y),q16(t.z));
 uvec3 oq=uvec3(q16(o.x),q16(o.y),q16(o.z));
 return nearUnit(nq)&&nearUnit(tq)&&nearUnit(oq)&&orthogonal(nq,tq,n.xyz,t.xyz);
}
`;
const fragment=`#version 300 es
precision highp float;precision highp int;
uniform highp usampler2D sourceBits;uniform highp usampler2D ranges;
layout(location=0) out uvec4 minimum;
layout(location=1) out uvec4 maximum;
uniform uint blockCount;
${morphCertificateIntegerFunctions}
uint order(uint value){return (value&0x80000000u)!=0u?~value:value^0x80000000u;}
void main(){
 uint block=uint(gl_FragCoord.y)*32u+uint(gl_FragCoord.x);
 if(block>=blockCount){minimum=uvec4(0u);maximum=uvec4(0u);return;}
 uvec2 range=texelFetch(ranges,ivec2(0,int(block)),0).xy;
 uvec4 lower=uvec4(0xff800000u,0xff800000u,0xff800000u,0u);
 uvec4 upper=uvec4(0x007fffffu,0x007fffffu,0x007fffffu,0xffffffffu);
 for(uint i=0u;i<256u;i++){
  if(i>=range.y)break;
  uint at=range.x+i;ivec2 texel=ivec2(int((at%256u)*4u),int(at/256u));
  uvec4 p=texelFetch(sourceBits,texel,0),n=texelFetch(sourceBits,texel+ivec2(1,0),0);
  uvec4 t=texelFetch(sourceBits,texel+ivec2(2,0),0),o=texelFetch(sourceBits,texel+ivec2(3,0),0);
  if(!certify(p,n,t,o)){lower.w=3u;upper.w=at;break;}
  for(int axis=0;axis<3;axis++){uint key=order(p[axis]);lower[axis]=min(lower[axis],key);upper[axis]=max(upper[axis],key);}
 }
 minimum=lower;maximum=upper;
}`;
export class SkinOutputCertificate {
 private program:WebGLProgram|null=null;
 private vao:WebGLVertexArrayObject|null=null;
 private framebuffer:WebGLFramebuffer|null=null;
 private texture:WebGLTexture|null=null;
 private descriptorTexture:WebGLTexture|null=null;
 private outputTexture:WebGLTexture|null=null;
 private maximumTexture:WebGLTexture|null=null;
 private staging:WebGLBuffer|null=null;
 private output:WebGLBuffer|null=null;
 private targets:readonly SkinCertificateTarget[]|undefined;
 private blocks=0;
 private readBlocks=0;
 private readonly key=new Uint32Array(1);
 private readonly value=new Float32Array(this.key.buffer);
 private closed=false;
 static readonly capacityVertices=65536;
 static readonly capacityBlocks=1024;
 static readonly gpuBytes=65536*64*2+1024*80;
 static readonly cpuBytes=1024*16+1024*32+16+4;
 readonly capacityVertices=SkinOutputCertificate.capacityVertices;
 readonly capacityBlocks=SkinOutputCertificate.capacityBlocks;
 readonly gpuBytes=SkinOutputCertificate.gpuBytes;
 readonly cpuBytes=SkinOutputCertificate.cpuBytes;
 private readonly ranges=new Uint32Array(this.capacityBlocks*4);
 private readonly scratch=new Uint32Array(this.capacityBlocks*8);
 private readonly invalid=new Uint32Array(4);
 constructor(private readonly gl:WebGL2RenderingContext){
  const shaders:WebGLShader[]=[];
  try{
   if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');
   for(const[type,source]of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]as const){const shader=gl.createShader(type);if(!shader)throw Error('SUMMARY_SHADER_ALLOCATION');shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('SUMMARY_SHADER:'+gl.getShaderInfoLog(shader));}
   this.program=gl.createProgram();if(!this.program)throw Error('SUMMARY_PROGRAM_ALLOCATION');for(const shader of shaders)gl.attachShader(this.program,shader);gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error('SUMMARY_LINK:'+gl.getProgramInfoLog(this.program));
   this.vao=gl.createVertexArray();this.framebuffer=gl.createFramebuffer();this.texture=gl.createTexture();this.descriptorTexture=gl.createTexture();this.outputTexture=gl.createTexture();this.maximumTexture=gl.createTexture();this.staging=gl.createBuffer();this.output=gl.createBuffer();
   if(!this.vao||!this.framebuffer||!this.texture||!this.descriptorTexture||!this.outputTexture||!this.maximumTexture||!this.staging||!this.output)throw Error('SUMMARY_STORAGE_ALLOCATION');
   this.state(()=>{
    gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityVertices*64,gl.DYNAMIC_COPY);gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.output);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityBlocks*32,gl.DYNAMIC_READ);
    gl.activeTexture(gl.TEXTURE0);
    for(const [texture,width,height]of [[this.texture,1024,this.capacityVertices/256],[this.descriptorTexture,1,this.capacityBlocks],[this.outputTexture,32,this.capacityBlocks/32],[this.maximumTexture,32,this.capacityBlocks/32]]as const){gl.bindTexture(gl.TEXTURE_2D,texture);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,width,height);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);}
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.outputTexture,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,this.maximumTexture,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);gl.readBuffer(gl.COLOR_ATTACHMENT0);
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
 enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){
  if(this.closed||this.targets)throw Error('SUMMARY_LIFETIME');
  const gl=this.gl;if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');
  if(!Number.isSafeInteger(vertices)||vertices<1||vertices>this.capacityVertices||targets.length>256)throw Error('SUMMARY_CAPACITY');
  let blocks=0;
  for(let index=0;index<targets.length;index++){const s=targets[index]!;if(!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.count)||s.start<0||s.count<0||s.start+s.count>vertices)throw Error('SUMMARY_RANGE');for(let at=0;at<s.count;at+=256){if(blocks>=this.capacityBlocks)throw Error('SUMMARY_CAPACITY');this.ranges[blocks*4]=s.start+at;this.ranges[blocks*4+1]=Math.min(256,s.count-at);this.ranges[blocks*4+2]=index;blocks++;}}
  if(!blocks)throw Error('SUMMARY_EMPTY');
  const rows=Math.ceil(blocks/32),readBlocks=rows*32;
  this.state(()=>{
   gl.bindBuffer(gl.COPY_READ_BUFFER,source);if(gl.getBufferParameter(gl.COPY_READ_BUFFER,gl.BUFFER_SIZE)<vertices*64)throw Error('SUMMARY_SOURCE_SIZE');gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,vertices*64);
   for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS])gl.pixelStorei(p,0);gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);gl.pixelStorei(gl.PACK_ALIGNMENT,4);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
   gl.activeTexture(gl.TEXTURE0);gl.bindSampler(0,null);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,this.staging);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1024,Math.ceil(vertices/256),gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);
   gl.activeTexture(gl.TEXTURE1);gl.bindSampler(1,null);gl.bindTexture(gl.TEXTURE_2D,this.descriptorTexture);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1,blocks,gl.RGBA_INTEGER,gl.UNSIGNED_INT,this.ranges.subarray(0,blocks*4));
   gl.useProgram(this.program);gl.uniform1i(gl.getUniformLocation(this.program!,'sourceBits'),0);gl.uniform1i(gl.getUniformLocation(this.program!,'ranges'),1);gl.uniform1ui(gl.getUniformLocation(this.program!,'blockCount'),blocks);gl.bindVertexArray(this.vao);gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.viewport(0,0,32,rows);gl.colorMask(true,true,true,true);
   for(const p of [gl.RASTERIZER_DISCARD,gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER])gl.disable(p);
   gl.clearBufferuiv(gl.COLOR,0,this.invalid);gl.clearBufferuiv(gl.COLOR,1,this.invalid);gl.drawArrays(gl.TRIANGLES,0,3);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.output);
   const invalid=this.scratch.subarray(0,readBlocks*8);invalid.fill(0);gl.bufferSubData(gl.PIXEL_PACK_BUFFER,0,invalid);
   gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.readPixels(0,0,32,rows,gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);
   gl.readBuffer(gl.COLOR_ATTACHMENT1);gl.readPixels(0,0,32,rows,gl.RGBA_INTEGER,gl.UNSIGNED_INT,readBlocks*16);this.check();
  });
  this.targets=targets;this.blocks=blocks;this.readBlocks=readBlocks;
 }
 /** Called only by the owning transaction after its existing fence passes. */
 read():boolean{
  if(this.closed||!this.targets)throw Error('SUMMARY_LIFETIME');
  const gl=this.gl,targets=this.targets,blocks=this.blocks,previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
  try{
   const values=this.scratch.subarray(0,this.readBlocks*8);values.fill(0);
   gl.bindBuffer(gl.COPY_READ_BUFFER,this.output);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,values);this.check();
   let certified=true;
   for(let block=0;block<blocks;block++){
    const base=block*4,upper=(this.readBlocks+block)*4,code=values[base+3]!,vertex=values[upper+3]!,start=this.ranges[block*4]!,count=this.ranges[block*4+1]!;
    if(code!==0&&code!==3)throw Error('MORPH_CERTIFICATE_STATUS');
    if(code===3){if(vertex<start||vertex>=start+count)throw Error('MORPH_CERTIFICATE_STATUS');certified=false;continue;}
    if(vertex!==0xffffffff)throw Error('MORPH_CERTIFICATE_STATUS');
    for(let axis=0;axis<3;axis++){const min=values[base+axis]!,max=values[upper+axis]!;if(min<0x00800000||max>0xff7fffff||min>max)throw Error('MORPH_CERTIFICATE_BOUNDS');}
   }
   if(!certified)return false;
   for(let block=0;block<blocks;block++){
    const target=targets[this.ranges[block*4+2]!]!,base=block*4,upper=(this.readBlocks+block)*4;
    for(let axis=0;axis<3;axis++){target.min[axis]=Math.min(target.min[axis]!,this.decode(values[base+axis]!));target.max[axis]=Math.max(target.max[axis]!,this.decode(values[upper+axis]!));}
   }
   return true;
  }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);this.cancel();}
 }
 private decode(key:number){this.key[0]=(key&0x80000000)!==0?key^0x80000000:~key;return this.value[0]!;}
 cancel(){this.targets=undefined;this.blocks=0;this.readBlocks=0;}
 dispose(){if(this.closed)return;this.closed=true;this.cancel();const gl=this.gl;gl.deleteBuffer(this.staging);gl.deleteBuffer(this.output);gl.deleteTexture(this.texture);gl.deleteTexture(this.descriptorTexture);gl.deleteTexture(this.outputTexture);gl.deleteTexture(this.maximumTexture);gl.deleteVertexArray(this.vao);gl.deleteFramebuffer(this.framebuffer);gl.deleteProgram(this.program);this.staging=this.output=null;this.texture=this.descriptorTexture=this.outputTexture=this.maximumTexture=null;this.vao=null;this.framebuffer=null;this.program=null;}
}
