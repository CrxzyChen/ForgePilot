import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';import {join,dirname,resolve} from 'node:path';
import {build} from 'esbuild';import electron from 'electron';import {runEngineGate,hashFile} from './evidence.ts';
const before='artifacts/engine-functional/R15/owned-final-composite-before/run-9cqp20/result.json',b=JSON.parse(readFileSync(before,'utf8')),p='studio/electron/renderer/linear-composite-target.ts';
assert.equal(b.status,'PASS');for(const k of['failures','skips','changedInputs'])assert.deepEqual(b[k],[]);
const originalPath=join(dirname(before),b.sourceSnapshots[p]);assert.equal(hashFile(originalPath),b.hashes[p]);
mkdirSync('artifacts/engine-functional/r15-owned-final-composite-gpu',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-owned-final-composite-gpu/run-')),files:string[]=[];
const save=(name:string,text:string)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const old=save('original.ts',readFileSync(originalPath,'utf8')),adapter=resolve(p).replaceAll('\\','/');
const renderer=save('renderer.ts',String.raw`
import {LinearCompositeTarget} from ${JSON.stringify(adapter)};
import {LinearCompositeTarget as Original} from ${JSON.stringify(old.replaceAll('\\','/'))};
window.run=()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},reject=f=>{let error=false;try{f()}catch{error=true}check(error,'expected rejection')};
 let comparisons=0,ownedAfterDispose=0;const contexts=[];
 for(const options of [{alpha:false,premultipliedAlpha:false},{alpha:true,premultipliedAlpha:false},{alpha:true,premultipliedAlpha:true}]){
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;document.body.append(canvas);
  const gl=canvas.getContext('webgl2',{...options,antialias:false,preserveDrawingBuffer:true});check(gl,'actual WebGL unavailable');
  const owned=new Set();for(const kind of ['Texture','Framebuffer','Renderbuffer','VertexArray','Program','Shader']){
   const c=gl['create'+kind].bind(gl),d=gl['delete'+kind].bind(gl);gl['create'+kind]=(...a)=>{const v=c(...a);if(v)owned.add(v);return v};gl['delete'+kind]=v=>{owned.delete(v);return d(v)};
  }
  const original=new Original(gl),selected=new LinearCompositeTarget(gl),vao=gl.createVertexArray(),texture=gl.createTexture();
  gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
  const draw=(target,w,h,alpha)=>{
   canvas.width=w;canvas.height=h;target.begin(w,h);gl.colorMask(true,true,true,true);gl.depthMask(true);gl.disable(gl.SCISSOR_TEST);
   gl.clearColor(.1,.2,.3,alpha);gl.clearDepth(1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.enable(gl.SCISSOR_TEST);gl.scissor(0,0,w/2,h);gl.clearColor(.5,.1,.05,alpha);gl.clear(gl.COLOR_BUFFER_BIT);gl.disable(gl.SCISSOR_TEST);
  };
  const setCaller=(w,h)=>{gl.useProgram(null);gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,texture);gl.depthMask(false);gl.viewport(2,3,w-4,h-6);for(const c of[gl.DEPTH_TEST,gl.BLEND,gl.CULL_FACE,gl.SCISSOR_TEST])gl.enable(c);};
  const state=()=>[gl.getParameter(gl.CURRENT_PROGRAM),gl.getParameter(gl.VERTEX_ARRAY_BINDING),gl.getParameter(gl.ACTIVE_TEXTURE),gl.getParameter(gl.TEXTURE_BINDING_2D),gl.getParameter(gl.DEPTH_WRITEMASK),Array.from(gl.getParameter(gl.VIEWPORT)),...[gl.DEPTH_TEST,gl.BLEND,gl.CULL_FACE,gl.SCISSOR_TEST].map(c=>gl.isEnabled(c))];
  const same=(a,b)=>a.length===b.length&&a.every((v,i)=>Array.isArray(v)?JSON.stringify(v)===JSON.stringify(b[i]):v===b[i]);
  const pixels=(w,h)=>{const x=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,x);return x;};
  let queryCount=0;const parameter=gl.getParameter.bind(gl),enabled=gl.isEnabled.bind(gl);
  gl.getParameter=(...a)=>{queryCount++;return parameter(...a)};gl.isEnabled=(...a)=>{queryCount++;return enabled(...a)};
  for(const[w,h]of[[64,64],[32,48],[64,64]])for(const alpha of [1,.35])for(const flip of[false,true]){
   draw(original,w,h,alpha);setCaller(w,h);const before=state();original.present(flip);check(same(before,state()),'frozen original caller state differs');const expected=pixels(w,h);
   draw(selected,w,h,alpha);setCaller(w,h);const current=state();selected.present(flip);check(same(current,state()),'standalone caller state not restored');check(same(Array.from(expected),Array.from(pixels(w,h))),'standalone original pixels differ');
   draw(selected,w,h,alpha);setCaller(w,h);const queries=queryCount;selected.presentFinalFrame(flip);check(queryCount===queries,'final frame queried external state');
   check(parameter(gl.DEPTH_WRITEMASK)===true,'next frame depth clear masked');check(parameter(gl.FRAMEBUFFER_BINDING)===null,'final framebuffer not default');check(parameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE0,'final texture unit differs');
   const actual=pixels(w,h);check(expected.some((v,i)=>i%4!==3&&v>0),'empty fixture');check(same(Array.from(expected),Array.from(actual)),'final linear/alpha/orientation pixels differ');
   check(gl.getError()===gl.NO_ERROR,'actual driver error');comparisons+=2;
  }
  original.dispose();selected.dispose();reject(()=>selected.presentFinalFrame());reject(()=>selected.present());
  gl.deleteTexture(texture);gl.deleteVertexArray(vao);ownedAfterDispose+=owned.size;check(owned.size===0,'GPU ownership leaked');
  contexts.push({actual:gl.getContextAttributes(),comparisons:24,finalStateQueries:0});
 }
 return{status:'PASS',contexts,comparisons,ownedAfterDispose,branches:['frozenOriginalPixels','standaloneState','ownerFinalZeroQueries','depthClearPostcondition','linearAlpha','flipY','resize','disposedRejects','ownedZero']};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return{status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));w?.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','owned-final-composite-gpu','ACTUAL_FROZEN_ORIGINAL_COMPOSITION_AND_OWNER_FINAL_ENTRY_NOT_PARENT_PERFORMANCE',[{id:'three-real-contexts-original-exact-pixels-state-postconditions-dispose',run(){
 const c=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024});save('process.json',JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(result);
 assert(!c.error);assert.equal(c.status,0,c.stderr);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert.equal(r.contexts.length,3);assert.equal(r.comparisons,72);assert.equal(r.ownedAfterDispose,0);
 const rendererSource=readFileSync('studio/electron/renderer/webgl3d-renderer.ts','utf8');assert.equal(rendererSource.split('.presentFinalFrame(').length,2);assert(rendererSource.includes('if(asyncIdentity&&!input.animationBatch?.onStats)'));assert(rendererSource.includes('if(gl&&!preservedContexts.get(gl))composites.get(gl)?.present(true);'));
 return r;
}}],['scripts/engine/check-r15-owned-final-composite-gpu.ts','docs/design/R15-OWNED-FINAL-COMPOSITE-CONTRACT.json','studio/electron/renderer/webgl3d-renderer.ts',...Object.keys(deps.metafile!.inputs).filter(p=>!p.startsWith('artifacts')),before,originalPath],()=>files);
