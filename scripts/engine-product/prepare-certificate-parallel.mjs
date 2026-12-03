/** Isolated two-pass certificate. No production renderer edits. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CERTIFICATE-PARALLEL-REDUCTION.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const r of spec.sources){assert.equal(hashFile(r.path),r.sha256);assert.equal(hashFile(r.snapshot),r.sha256);}
const source=spec.sources[0];let code=readFileSync(source.snapshot,'utf8').replaceAll('\r\n','\n');const edits=[];
const patch=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,()=>after);edits.push({before,after});};
patch(' for(uint i=0u;i<128u;i++){\n  if(i>=range.y)break;', ' uint group=uint(gl_FragCoord.x)/2u;\n for(uint lane=0u;lane<8u;lane++){\n  uint i=group*8u+lane;if(i>=range.y)break;');
patch(' result=int(gl_FragCoord.x)==0?lower:upper;', ' result=int(gl_FragCoord.x)%2==0?lower:upper;');
const reduce=`const reductionFragment=\`#version 300 es
precision highp float;precision highp int;
uniform highp usampler2D partialBits;uniform highp usampler2D ranges;
layout(location=0) out uvec4 result;
void main(){
 int row=int(gl_FragCoord.y);uvec2 range=texelFetch(ranges,ivec2(0,row),0).xy;
 uvec4 lower=uvec4(0xff800000u,0xff800000u,0xff800000u,0u);
 uvec4 upper=uvec4(0x007fffffu,0x007fffffu,0x007fffffu,0xffffffffu);
 for(uint group=0u;group<16u;group++){
  uint begin=group*8u;if(begin>=range.y)break;
  uvec4 lo=texelFetch(partialBits,ivec2(int(group*2u),row),0),hi=texelFetch(partialBits,ivec2(int(group*2u+1u),row),0);
  if(lo.w==3u){
   if(hi.w<range.x+begin||hi.w>=range.x+min(begin+8u,range.y)){lower.w=7u;upper.w=0u;break;}
   lower.w=3u;upper.w=hi.w;break;
  }
  if(lo.w!=0u||hi.w!=0xffffffffu||any(lessThan(lo.xyz,uvec3(0x00800000u)))||any(greaterThan(hi.xyz,uvec3(0xff7fffffu)))||any(greaterThan(lo.xyz,hi.xyz))){lower.w=7u;upper.w=0u;break;}
  lower.xyz=min(lower.xyz,lo.xyz);upper.xyz=max(upper.xyz,hi.xyz);
 }
 result=int(gl_FragCoord.x)==0?lower:upper;
}\`;
`;
patch('export class SkinOutputCertificate {',reduce+'export class SkinOutputCertificate {');
patch(' private program:WebGLProgram|null=null;', ' private program:WebGLProgram|null=null;\n private reductionProgram:WebGLProgram|null=null;\n private partialTexture:WebGLTexture|null=null;\n private partialFramebuffer:WebGLFramebuffer|null=null;');
patch(' static readonly gpuBytes=65536*64*2+2048*80;', ' static readonly gpuBytes=65536*64*2+2048*80+32*2048*16;');
patch('   this.vao=gl.createVertexArray();',`   const reduceVertex=gl.createShader(gl.VERTEX_SHADER),reduceFragment=gl.createShader(gl.FRAGMENT_SHADER);
   if(reduceVertex)shaders.push(reduceVertex);if(reduceFragment)shaders.push(reduceFragment);
   if(!reduceVertex||!reduceFragment)throw Error('SUMMARY_SHADER_ALLOCATION');
   for(const[s,src]of [[reduceVertex,vertex],[reduceFragment,reductionFragment]]as const){gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('SUMMARY_SHADER:'+gl.getShaderInfoLog(s));}
   this.reductionProgram=gl.createProgram();if(!this.reductionProgram)throw Error('SUMMARY_PROGRAM_ALLOCATION');
   gl.attachShader(this.reductionProgram,reduceVertex);gl.attachShader(this.reductionProgram,reduceFragment);gl.linkProgram(this.reductionProgram);if(!gl.getProgramParameter(this.reductionProgram,gl.LINK_STATUS))throw Error('SUMMARY_LINK:'+gl.getProgramInfoLog(this.reductionProgram));
   this.partialTexture=gl.createTexture();this.partialFramebuffer=gl.createFramebuffer();
   if(!this.partialTexture||!this.partialFramebuffer)throw Error('SUMMARY_STORAGE_ALLOCATION');
   this.vao=gl.createVertexArray();`);
patch('[[this.texture,1024,this.capacityVertices/256],[this.descriptorTexture,1,this.capacityBlocks],[this.outputTexture,2,this.capacityBlocks]]', '[[this.texture,1024,this.capacityVertices/256],[this.descriptorTexture,1,this.capacityBlocks],[this.outputTexture,2,this.capacityBlocks],[this.partialTexture,32,this.capacityBlocks]]');
patch("if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('SUMMARY_FRAMEBUFFER');this.check();", `if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('SUMMARY_FRAMEBUFFER');
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.partialFramebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.partialTexture,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0]);gl.readBuffer(gl.COLOR_ATTACHMENT0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('SUMMARY_FRAMEBUFFER');this.check();`);
patch('gl.bindVertexArray(this.vao);gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.viewport(0,0,2,blocks);', 'gl.bindVertexArray(this.vao);gl.bindFramebuffer(gl.FRAMEBUFFER,this.partialFramebuffer);gl.viewport(0,0,32,blocks);');
patch('   gl.clearBufferuiv(gl.COLOR,0,this.invalid);gl.drawArrays(gl.TRIANGLES,0,3);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.output);', `   gl.clearBufferuiv(gl.COLOR,0,this.invalid);gl.drawArrays(gl.TRIANGLES,0,3);
   gl.bindFramebuffer(gl.FRAMEBUFFER,this.framebuffer);gl.viewport(0,0,2,blocks);gl.useProgram(this.reductionProgram);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.partialTexture);gl.uniform1i(gl.getUniformLocation(this.reductionProgram!,'partialBits'),0);gl.uniform1i(gl.getUniformLocation(this.reductionProgram!,'ranges'),1);
   gl.clearBufferuiv(gl.COLOR,0,this.invalid);gl.drawArrays(gl.TRIANGLES,0,3);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.output);`);
patch('gl.deleteBuffer(this.staging);gl.deleteBuffer(this.output);', 'gl.deleteProgram(this.reductionProgram);gl.deleteTexture(this.partialTexture);gl.deleteFramebuffer(this.partialFramebuffer);gl.deleteBuffer(this.staging);gl.deleteBuffer(this.output);');
patch('this.staging=this.output=null;', 'this.reductionProgram=null;this.partialTexture=null;this.partialFramebuffer=null;this.staging=this.output=null;');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-parallel-candidate-')),candidate=join(out,'skin-output-certificate.ts');writeFileSync(candidate,code);
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-certificate-parallel-candidate/1',source,contract,contractSha256:hashFile(contract),candidate,sha256:hashFile(candidate),edits,productionChanged:false,builder:import.meta.filename,builderSha256:hashFile(import.meta.filename)},null,2));
console.log(JSON.stringify({manifest,candidate}));
