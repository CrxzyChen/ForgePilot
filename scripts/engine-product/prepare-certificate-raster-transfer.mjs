/** Transfer original uint bits via vertex attributes into the certificate texture. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CERTIFICATE-INTEGER-RASTER-TRANSFER.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const {source}=spec;assert.equal(hashFile(source.path),source.sha256);assert.equal(hashFile(source.snapshot),source.sha256);
let code=readFileSync(source.snapshot,'utf8').replaceAll('\r\n','\n');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
const shaders=`const transferVertex=\`#version 300 es
precision highp float;precision highp int;
layout(location=0) in uvec4 a;layout(location=1) in uvec4 b;
layout(location=2) in uvec4 c;layout(location=3) in uvec4 d;
flat out uvec4 bits;
void main(){uint at=uint(gl_VertexID)*4u+uint(gl_InstanceID);uvec2 xy=uvec2(at%1024u,at/1024u);
gl_Position=vec4((vec2(xy)+vec2(0.5))/vec2(1024,256)*2.0-1.0,0,1);gl_PointSize=1.0;
bits=gl_InstanceID==0?a:gl_InstanceID==1?b:gl_InstanceID==2?c:d;}
\`;
const transferFragment=\`#version 300 es
precision highp int;flat in uvec4 bits;layout(location=0) out uvec4 value;void main(){value=bits;}
\`;
`;
patch('export class SkinOutputCertificate {',shaders+'export class SkinOutputCertificate {');
patch(' private staging:WebGLBuffer|null=null;', ' private transferProgram:WebGLProgram|null=null;\n private transferFramebuffer:WebGLFramebuffer|null=null;\n private readonly transferInvalid=new Uint32Array(4).fill(0x7fc00001);');
patch(' static readonly gpuBytes=65536*64*2+2048*80;',' static readonly gpuBytes=65536*64+2048*80;');
patch(' static readonly cpuBytes=2048*16+2048*32+16+4;',' static readonly cpuBytes=2048*16+2048*32+16+4+16;');
patch('   this.vao=gl.createVertexArray();',`   const tv=gl.createShader(gl.VERTEX_SHADER),tf=gl.createShader(gl.FRAGMENT_SHADER);
   if(tv)shaders.push(tv);if(tf)shaders.push(tf);if(!tv||!tf)throw Error('SUMMARY_SHADER_ALLOCATION');
   for(const[s,src]of [[tv,transferVertex],[tf,transferFragment]]as const){gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('SUMMARY_SHADER:'+gl.getShaderInfoLog(s));}
   this.transferProgram=gl.createProgram();if(!this.transferProgram)throw Error('SUMMARY_PROGRAM_ALLOCATION');gl.attachShader(this.transferProgram,tv);gl.attachShader(this.transferProgram,tf);gl.linkProgram(this.transferProgram);if(!gl.getProgramParameter(this.transferProgram,gl.LINK_STATUS))throw Error('SUMMARY_LINK:'+gl.getProgramInfoLog(this.transferProgram));
   this.transferFramebuffer=gl.createFramebuffer();if(!this.transferFramebuffer)throw Error('SUMMARY_STORAGE_ALLOCATION');
   this.vao=gl.createVertexArray();`);
patch('this.staging=gl.createBuffer();','');
patch('||!this.staging','');
patch('gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.bufferData(gl.COPY_WRITE_BUFFER,this.capacityVertices*64,gl.DYNAMIC_COPY);','');
patch('    gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);',`    gl.bindFramebuffer(gl.FRAMEBUFFER,this.transferFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.texture,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0]);gl.readBuffer(gl.COLOR_ATTACHMENT0);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('SUMMARY_FRAMEBUFFER');
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);`);
patch('gl.bindBuffer(gl.COPY_WRITE_BUFFER,this.staging);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,vertices*64);','');
patch('gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,this.staging);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,1024,Math.ceil(vertices/256),gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);',`gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.transferFramebuffer);gl.viewport(0,0,1024,256);gl.colorMask(true,true,true,true);
   for(const p of [gl.RASTERIZER_DISCARD,gl.BLEND,gl.DEPTH_TEST,gl.STENCIL_TEST,gl.CULL_FACE,gl.SCISSOR_TEST,gl.SAMPLE_ALPHA_TO_COVERAGE,gl.SAMPLE_COVERAGE,gl.DITHER])gl.disable(p);
   gl.clearBufferuiv(gl.COLOR,0,this.transferInvalid);gl.useProgram(this.transferProgram);gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,source);
   try{for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribIPointer(i,4,gl.UNSIGNED_INT,64,i*16);gl.vertexAttribDivisor(i,0);}gl.drawArraysInstanced(gl.POINTS,0,vertices,4);}
   finally{gl.bindBuffer(gl.ARRAY_BUFFER,this.output);for(let i=0;i<4;i++){gl.vertexAttribIPointer(i,4,gl.UNSIGNED_INT,64,i*16);gl.disableVertexAttribArray(i);}}
`);
patch('gl.deleteBuffer(this.staging);','gl.deleteProgram(this.transferProgram);gl.deleteFramebuffer(this.transferFramebuffer);');
patch('this.staging=this.output=null;','this.transferProgram=null;this.transferFramebuffer=null;this.output=null;');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-raster-transfer-candidate-')),candidate=join(out,'skin-output-certificate.ts');writeFileSync(candidate,code);
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-certificate-raster-transfer-candidate/1',source,contract,contractSha256:hashFile(contract),candidate,sha256:hashFile(candidate),edits,builder:import.meta.filename,builderSha256:hashFile(import.meta.filename),productionChanged:false},null,2));
console.log(JSON.stringify({manifest,candidate}));
