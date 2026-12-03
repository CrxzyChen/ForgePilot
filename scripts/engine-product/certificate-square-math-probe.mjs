/** Compare actual shader arithmetic against an independent exact BigInt oracle. */
export function squareMathProbe(originalFunctions,candidateNear){
 const check=(v,m)=>{if(!v)throw Error(m);},vectors=[];
 const lower=2**32-2**21,upper=2**32+2**21;
 const add=(x,y,z)=>vectors.push([x,y,z]);
 for(const bound of [lower,upper])for(let x=0;x<=65552;x++){
  const rest=bound-x*x;if(rest<0)continue;
  const z=Math.floor(Math.sqrt(rest));for(const delta of [-1,0,1])if(z+delta>=0)add(x,0,z+delta);
 }
 for(const x of [0,1,46340,46341,65535,65536,65551,65552,92681,92682,131071,131072])
  for(const y of [0,1,46340,46341,65535,65536,65551,65552,131072])
   for(const z of [0,1,46340,46341,65535,65536,65551,65552,131072])add(x,y,z);
 let seed=1801;const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%131073;};
 for(let i=0;i<65536;i++)add(next(),next(),next());
 const width=1024,height=Math.ceil(vectors.length/width),input=new Uint32Array(width*height*4),expected=new Uint8Array(vectors.length);
 let accepted=0;const lo=BigInt(lower),hi=BigInt(upper);
 for(let i=0;i<vectors.length;i++){
  const v=vectors[i];input.set(v,i*4);const q=v.map(BigInt),sum=q[0]*q[0]+q[1]*q[1]+q[2]*q[2];
  expected[i]=Number(sum>=lo&&sum<=hi);accepted+=expected[i];
 }
 check(65551n**2n<=hi&&65552n**2n>hi,'bound proof');
 const gl=document.createElement('canvas').getContext('webgl2');check(gl,'math WebGL2');
 const allocated=[],make=(kind,...args)=>{const v=gl['create'+kind](...args);check(v,'allocation '+kind);allocated.push([kind,v]);return v;};
 try{
  const program=make('Program'),vertex=make('Shader',gl.VERTEX_SHADER),fragment=make('Shader',gl.FRAGMENT_SHADER);
  gl.shaderSource(vertex,'#version 300 es\nvoid main(){vec2 p=gl_VertexID==0?vec2(-1,-1):gl_VertexID==1?vec2(3,-1):vec2(-1,3);gl_Position=vec4(p,0,1);}');
  gl.shaderSource(fragment,'#version 300 es\nprecision highp float;precision highp int;\nuniform highp usampler2D source;layout(location=0) out uvec4 result;\n'+originalFunctions.replaceAll('nearUnit','referenceNearUnit')+'\n'+candidateNear+'\nvoid main(){uvec3 v=texelFetch(source,ivec2(gl_FragCoord.xy),0).xyz;result=uvec4(uint(referenceNearUnit(v)),uint(nearUnit(v)),81u,255u);}');
  for(const shader of [vertex,fragment]){gl.compileShader(shader);check(gl.getShaderParameter(shader,gl.COMPILE_STATUS),gl.getShaderInfoLog(shader));gl.attachShader(program,shader);}
  gl.linkProgram(program);check(gl.getProgramParameter(program,gl.LINK_STATUS),gl.getProgramInfoLog(program));
  const textures=[make('Texture'),make('Texture')];
  for(const texture of textures){gl.bindTexture(gl.TEXTURE_2D,texture);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,width,height);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);}
  const framebuffer=make('Framebuffer');gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,textures[1],0);check(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'math framebuffer');
  gl.bindTexture(gl.TEXTURE_2D,textures[0]);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,width,height,gl.RGBA_INTEGER,gl.UNSIGNED_INT,input);
  const vao=make('VertexArray');gl.bindVertexArray(vao);gl.useProgram(program);gl.uniform1i(gl.getUniformLocation(program,'source'),0);gl.viewport(0,0,width,height);gl.disable(gl.DITHER);gl.drawArrays(gl.TRIANGLES,0,3);
  const output=new Uint32Array(input.length);gl.readPixels(0,0,width,height,gl.RGBA_INTEGER,gl.UNSIGNED_INT,output);check(gl.getError()===gl.NO_ERROR,'math GL error');
  for(let i=0;i<vectors.length;i++)check(output[i*4]===expected[i]&&output[i*4+1]===expected[i]&&output[i*4+2]===81&&output[i*4+3]===255,'math mismatch '+i+':'+vectors[i]);
  return{vectors:vectors.length,accepted,rejected:vectors.length-accepted,oracle:'exact BigInt sum of squares',range:[0,131072],allocated:allocated.length,retirement:'all handles deleted in finally'};
 }finally{for(const[k,v]of allocated.reverse())gl['delete'+k](v);}
}
