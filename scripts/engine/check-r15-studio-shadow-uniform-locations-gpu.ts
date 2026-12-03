import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-studio-shadow-uniform-locations-gpu',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-shadow-uniform-locations-gpu/run-')),files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const adapter=resolve('studio/electron/renderer/model-shadow-pass.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{ModelShadowPass}from${JSON.stringify(adapter)};
window.run=()=>{
const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let bad=false;try{fn()}catch{bad=true}check(bad,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual GPU unavailable');
const owned=new Set();for(const kind of ['Buffer','Texture','Framebuffer','VertexArray','Program','Shader']){const c=gl['create'+kind].bind(gl),d=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const v=c(...args);if(v)owned.add(v);return v};gl['delete'+kind]=v=>{owned.delete(v);return d(v)}}
const originalUniform=gl.getUniformLocation.bind(gl);let uniformQueries=0;const countedUniform=(...args)=>{uniformQueries++;return originalUniform(...args)};gl.getUniformLocation=countedUniform;
const reference=new ModelShadowPass(gl,256),selected=new ModelShadowPass(gl,256),identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
check(uniformQueries===12,'Constructors did not resolve exactly6 locations each');
const geometry=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,geometry);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.2,-.2,.5,0,0,1,.2,-.2,.5,0,0,1,0,.2,.5,0,0,1]),gl.STATIC_DRAW);
const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
const casters=Array.from({length:4},(_,i)=>{const matrix=[...identity];matrix[12]=-.6+i*.4;matrix[1]=i*.05;return{objectId:'object:'+i,buffer:geometry,count:3,vertexStride:24,texture,alpha:1,cutoff:-1,doubleSided:false,matrix}});
const program=gl.createProgram(),shaders=[];for(const[kind,source]of[[gl.VERTEX_SHADER,'#version 300 es\\nprecision highp float;out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}'],[gl.FRAGMENT_SHADER,'#version 300 es\\nprecision highp float;in vec2 uv;uniform sampler2D depth;out vec4 color;void main(){color=vec4(vec3(texture(depth,uv).r),1);}']]){const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);check(gl.getShaderParameter(s,gl.COMPILE_STATUS),gl.getShaderInfoLog(s));gl.attachShader(program,s);shaders.push(s)}gl.linkProgram(program);check(gl.getProgramParameter(program,gl.LINK_STATUS),gl.getProgramInfoLog(program));
const vao=gl.createVertexArray(),sample=t=>{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindVertexArray(vao);gl.viewport(0,0,64,64);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.useProgram(program);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(gl.getUniformLocation(program,'depth'),0);gl.drawArrays(gl.TRIANGLES,0,3);const pixels=new Uint8Array(64*64*4);gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels};
const state=()=>[gl.getParameter(gl.CURRENT_PROGRAM),gl.getParameter(gl.VERTEX_ARRAY_BINDING),gl.getParameter(gl.ARRAY_BUFFER_BINDING),gl.getParameter(gl.FRAMEBUFFER_BINDING),gl.getParameter(gl.ACTIVE_TEXTURE),Array.from(gl.getParameter(gl.VIEWPORT)),Array.from(gl.getParameter(gl.COLOR_WRITEMASK)),gl.getParameter(gl.DEPTH_WRITEMASK),gl.getParameter(gl.DEPTH_FUNC),gl.getParameter(gl.FRONT_FACE),gl.getParameter(gl.CULL_FACE_MODE),gl.getParameter(gl.DEPTH_CLEAR_VALUE),...[gl.BLEND,gl.CULL_FACE,gl.DEPTH_TEST,gl.SCISSOR_TEST].map(x=>gl.isEnabled(x))];
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>Array.isArray(v)?JSON.stringify(v)===JSON.stringify(b[i]):v===b[i]);
const option={instancing:true,gpuAllowance:16*1024*1024};
reference.draw(identity,casters);const expected=sample(reference.texture);check(expected.some((v,i)=>i%4===0&&v<250),'Depth fixture is empty');
const before=state(),queriesBeforeDraw=uniformQueries;selected.draw(identity,casters,option);check(uniformQueries===queriesBeforeDraw,'Shadow draw repeated location query');check(equal(before,state()),'Shadow pass changed caller GL state');
check(JSON.stringify(Array.from(expected))===JSON.stringify(Array.from(sample(selected.texture))),'Original/instanced affine depth differs');
const first=selected.instanceReport();check(first.residentBuffers===1&&first.residentGpuBytes===320&&first.instancedCalls===1,'Actual shadow batch absent');
selected.draw(identity,casters,option);check(selected.instanceReport().uploadedBytes===first.uploadedBytes,'Unchanged shadow rows uploaded');
const moved=casters.map((c,i)=>({...c,matrix:c.matrix.map((v,j)=>i===0&&j===12?v+.1:v)}));selected.draw(identity,moved,option);check(selected.instanceReport().uploadedBytes-first.uploadedBytes===80,'Changed shadow row not local');reference.draw(identity,moved);check(JSON.stringify(Array.from(sample(reference.texture)))===JSON.stringify(Array.from(sample(selected.texture))),'Changed depth differs');
const mirrored=moved.map(c=>({...c,matrix:c.matrix.map((v,i)=>i===0?-v:v)}));reference.draw(identity,mirrored);selected.draw(identity,mirrored,option);check(JSON.stringify(Array.from(sample(reference.texture)))===JSON.stringify(Array.from(sample(selected.texture))),'Mirrored depth differs');
const split=mirrored.map((c,i)=>({...c,doubleSided:i===2}));reference.draw(identity,split);selected.draw(identity,split,option);check(JSON.stringify(Array.from(sample(reference.texture)))===JSON.stringify(Array.from(sample(selected.texture))),'Pipeline split depth differs');
const prior=state();reject(()=>selected.draw(identity,[{...casters[0],matrix:[NaN,...identity.slice(1)]}],option));check(equal(prior,state()),'Failure did not restore state');
reject(()=>selected.draw(identity,casters,{instancing:true,gpuAllowance:1}));check(equal(prior,state()),'Budget failure did not restore state');
selected.clearInstances();check(selected.instanceReport().residentGpuBytes===0,'Generation clear retained GPU');selected.draw(identity,casters,option);check(selected.instanceReport().residentBuffers===1,'Rebuild failed');selected.draw(identity,[],option);check(selected.instanceReport().residentBuffers===0,'Removed casters retained');selected.draw(identity,casters);check(selected.instanceReport().residentBuffers===0,'Original default gained instance storage');
const ownedBeforeFailure=owned.size,stateBeforeFailure=state();gl.getUniformLocation=(program,name)=>name==='modelMatrix'?null:countedUniform(program,name);reject(()=>new ModelShadowPass(gl,256));gl.getUniformLocation=countedUniform;check(owned.size===ownedBeforeFailure,'Required location failure leaked actual GPU objects');check(equal(stateBeforeFailure,state()),'Constructor failure changed caller state');
reference.dispose();selected.dispose();selected.dispose();reject(()=>selected.draw(identity,casters,option));gl.deleteTexture(texture);gl.deleteBuffer(geometry);gl.deleteVertexArray(vao);gl.deleteProgram(program);for(const s of shaders)gl.deleteShader(s);check(owned.size===0,'Shadow objects leaked');check(gl.getError()===gl.NO_ERROR,'Actual GPU error');
return{status:'PASS',device:gl.getParameter(gl.VERSION),ownedAfterDispose:owned.size,work:selected.instanceReport(),branches:['actualAffineDepthReference','nonemptyDepth','GLStateRestoration','unchangedUpload0','singleRecord80bytes','changedDepth','mirrorDepth','pipelineSplitDepth','failedInputState','failedBudgetState','generationRebuild','removedCasters','unchangedDefaultRoute','dispose','actualConstructor6QueriesWarm0','requiredUniformFailureReleasesAll'],scope:'Actual production shadow pass and neutral depth texture, not full workload/performance acceptance'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(output,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return {status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-shadow-uniform-locations-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'production-shadow-pass-reference-affine-mirror-depth-state-local-updates-errors-and-release',run(){
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
    assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));const receipt=JSON.parse(readFileSync(result,'utf8'));
    assert.equal(receipt.status,'PASS');assert.equal(receipt.branches.length,16);assert.equal(receipt.ownedAfterDispose,0);return receipt;
  }
}],['scripts/engine/check-r15-studio-shadow-uniform-locations-gpu.ts','docs/design/R15-STUDIO-SHADOW-UNIFORM-LOCATIONS-CONTRACT.json',
  ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
