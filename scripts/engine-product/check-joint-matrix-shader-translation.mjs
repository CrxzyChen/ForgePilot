/** Read actual ANGLE translation without changing production shaders or GPU settings. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const baseline=resolve('artifacts/engine-product/N08/joint-matrix-reuse-progress-jykt839q/result.json'),prior=JSON.parse(readFileSync(baseline,'utf8'));
const sources=[prior.original,prior.firstVariant,prior.lastVariant];
for(const p of sources)assert.equal(hashFile(p),prior.hashes[p]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/joint-matrix-shader-translation-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const renderer=save('renderer.ts',sources.map((p,i)=>`import {WebGlSkinner as Kernel${i}} from ${JSON.stringify(p.replaceAll('\\','/'))};`).join('\n')+`
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'WebGL2');
 const extension=gl.getExtension('WEBGL_debug_shaders');check(extension,'WEBGL_debug_shaders unavailable; translation NOT_RUN');
 const owned=new Set(),counts={created:0,deleted:0},rows=[];let label='';
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback']){
  const create=gl['create'+type].bind(gl),remove=gl['delete'+type].bind(gl);
  gl['create'+type]=(...args)=>{const v=create(...args);if(v){owned.add(v);counts.created++;}return v;};
  gl['delete'+type]=v=>{if(v){check(owned.delete(v),'double delete '+type);counts.deleted++;}return remove(v);};
 }
 const link=gl.linkProgram.bind(gl);
 gl.linkProgram=program=>{link(program);check(gl.getProgramParameter(program,gl.LINK_STATUS),'link failed');
  for(const shader of gl.getAttachedShaders(program))if(gl.getShaderParameter(shader,gl.SHADER_TYPE)===gl.VERTEX_SHADER){
   const source=gl.getShaderSource(shader),translated=extension.getTranslatedShaderSource(shader);check(translated&&translated.length,'empty translation');
   rows.push({label,source,translated});
  }
 };
 const bytes=new Uint8Array(128),v=new DataView(bytes.buffer);v.setFloat32(12,1,true);v.setFloat32(20,1,true);v.setFloat32(32,1,true);v.setFloat32(44,1,true);v.setFloat32(52,1,true);v.setFloat32(80,1,true);
 for(const [name,Kernel]of [['original',Kernel0],['first',Kernel1],['last',Kernel2]])for(const morph of [false,true]){
  label=name+(morph?'-morph':'-base');const input=morph?{deltas:new Float32Array(24),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null}:undefined;
  const kernel=new Kernel(gl,bytes,8,input);kernel.dispose();check(owned.size===0,'resources '+label);
 }
 check(rows.length===6&&counts.created===counts.deleted,'coverage');check(gl.getError()===gl.NO_ERROR,'GL error');
 const info=gl.getExtension('WEBGL_debug_renderer_info');
 return{status:'PASS',rows,counts,ownedAfterClose:owned.size,renderer:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION),glsl:gl.getParameter(gl.SHADING_LANGUAGE_VERSION),scope:'ANGLE translated source after actual compile/link. Not final vendor ISA, dynamic executed texture counts, timings or input qualification.'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'translation.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','joint-matrix-shader-translation','ACTUAL_ANGLE_TRANSLATION_NOT_VENDOR_ISA_OR_PERFORMANCE',[
 {id:'original-first-last-base-morph-translation-and-retirement',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:30000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(run.status,0);assert.equal(r.rows.length,6);assert.equal(r.ownedAfterClose,0);return{status:r.status,renderer:r.renderer,version:r.version,glsl:r.glsl,rows:r.rows.map(row=>({label:row.label,sourceChars:row.source.length,translatedChars:row.translated.length})),counts:r.counts,ownedAfterClose:r.ownedAfterClose,translation:result,scope:r.scope};}}
],[import.meta.filename,baseline,...sources,...Object.keys(deps.metafile.inputs)],()=>files);
