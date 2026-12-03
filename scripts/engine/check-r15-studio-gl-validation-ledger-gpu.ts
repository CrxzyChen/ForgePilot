import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-gl-validation-ledger-gpu',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-gl-validation-ledger-gpu/run-'));
const files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const pool=resolve('studio/electron/renderer/selected-skin-output-pool.ts').replaceAll('\\','/');
const skin=resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/');
const mainState=resolve('studio/electron/renderer/studio-main-draw-state.ts').replaceAll('\\','/');
const ledger=resolve('studio/electron/renderer/studio-gl-validation-ledger.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{StudioMainDrawState}from${JSON.stringify(mainState)};
import{StudioGlValidationLedger}from${JSON.stringify(ledger)};
window.run=()=>{
const check=(value,message)=>{if(!value)throw Error(message)},reject=fn=>{let failed=false;try{fn()}catch{failed=true}check(failed,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual WebGL2 unavailable');
const owned=new Set(),deleted=new Set();for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const create=gl['create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const value=create(...args);if(value)owned.add(value);return value};gl['delete'+kind]=value=>{if(value){check(!deleted.has(value),'Double GPU deletion');deleted.add(value);owned.delete(value)}return remove(value)}}
const cases=[];
const compile=(type,source)=>{const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);check(gl.getShaderParameter(shader,gl.COMPILE_STATUS),gl.getShaderInfoLog(shader));return shader};
const createProgram=context=>{const vertex=compile(gl.VERTEX_SHADER,'#version 300 es\\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0,1);}');
const names=Array.from({length:75},(_,i)=>'u'+i),decl=names.map(n=>'uniform float '+n+';').join(''),sum=names.join('+');
const fragment=compile(gl.FRAGMENT_SHADER,'#version 300 es\\nprecision highp float;uniform float s;uniform int k;uniform vec2 x;uniform vec3 y;uniform vec4 z;uniform sampler2D t0;uniform sampler2D t1;uniform vec4 vectorArray[16];'+decl+'out vec4 color;void main(){float extra=0.0;for(int i=0;i<16;i++)extra+=vectorArray[i].x; color=texture(t0,vec2(.5))*.25+texture(t1,vec2(.5))*.25+vec4(s+x.x+y.x+z.x+float(k)*.01+('+sum+')*.001+extra*.001,x.y+y.y+z.y,y.z+z.z,z.w)*.1;}');
const program=gl.createProgram();gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);check(gl.getProgramParameter(program,gl.LINK_STATUS),gl.getProgramInfoLog(program));gl.deleteShader(vertex);gl.deleteShader(fragment);return program};
const program=createProgram(),other=createProgram();gl.useProgram(program);
const locations=Object.fromEntries(['s','k','x','y','z','t0','t1',...Array.from({length:75},(_,i)=>'u'+i)].map(n=>[n,gl.getUniformLocation(program,n)]));
const texture=bytes=>{const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(bytes));gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);return t};
const red=texture([255,0,0,255]),green=texture([0,255,0,255]),blue=texture([0,0,255,255]);
const pixels=()=>{gl.viewport(0,0,64,64);gl.drawArrays(gl.TRIANGLES,0,3);const p=new Uint8Array(64*64*4);gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,p);check(gl.getError()===gl.NO_ERROR,'Actual draw failure');return Array.from(p)};
const run=enabled=>{const cache=new StudioMainDrawState(gl,program,enabled),vec=[.1,.2,.3,.4];for(let i=0;i<75;i++)gl.uniform1f(locations['u'+i],0);for(let i=0;i<20;i++){cache.f(locations.s,i%2?.2:.1);cache.i(locations.k,i%2);cache.v2(locations.x,[.1,.2]);cache.v3(locations.y,[.1,.2,.3]);cache.v4(locations.z,vec);cache.i(locations.t0,0);cache.i(locations.t1,1);cache.texture(0,i%2?red:blue);cache.texture(1,green)}vec[0]=.4;cache.v4(locations.z,vec);cache.finish();return{pixels:pixels(),work:cache.report()}};
const reference=run(false),cached=run(true);check(JSON.stringify(reference.pixels)===JSON.stringify(cached.pixels),'Actual original pixels differ');check(cached.work.physicalUniforms<reference.work.physicalUniforms&&cached.work.physicalTextureBinds<reference.work.physicalTextureBinds,'No physical work reduction');check(cached.work.requestedUniforms===reference.work.requestedUniforms,'Requests changed');cases.push('actualOriginalPixelsAndRequestedVersusPhysical');
let cache=new StudioMainDrawState(gl,program);const mutable=[.3,.2,.1];cache.v3(locations.y,mutable);mutable[0]=.4;cache.v3(locations.y,mutable);check(gl.getUniform(program,locations.y)[0]===Math.fround(.4),'Cached numeric caller ownership');cache.v3(locations.y,[.4,.2,.1]);check(cache.report().reusedUniforms===1,'Equal values not reused');cases.push('copiedMutableVectors');
const before=cache.report().physicalUniforms;cache.f(locations.s,-0);cache.f(locations.s,0);check(cache.report().physicalUniforms===before+2,'Signed zero silently canonicalized');cases.push('signedZeroExactInputs');
for(const fn of [()=>cache.f(locations.s,NaN),()=>cache.f(locations.s,Infinity),()=>cache.i(locations.k,.5),()=>cache.v2(locations.x,[1]),()=>cache.v4(locations.z,Array(68).fill(0))])reject(fn);check(cache.report().uniformRows===0,'Invalid request retained knowledge');cases.push('finiteIntegerShapeAndBudgetNegatives');
reject(()=>cache.i(locations.s,1));check(cache.report().uniformRows===0,'Actual GL type failure cached');cache.f(locations.s,.2);cases.push('actualUniformTypeErrorAndRecovery');
const originalUniform=gl.uniform1f.bind(gl);gl.uniform1f=()=>{throw Error('Injected uniform submission failure')};reject(()=>cache.f(locations.s,.3));gl.uniform1f=originalUniform;check(cache.report().uniformRows===0,'Thrown submission became a hit');cache.f(locations.s,.3);cases.push('submissionFailureClearsKnowledge');
cache.texture(0,red);cache.texture(1,green);check(cache.report().textureUnits===2,'Texture units collapsed');const textureBefore=cache.report().physicalTextureBinds;cache.texture(0,red);check(cache.report().physicalTextureBinds===textureBefore,'Warm texture repeated bind');gl.activeTexture(gl.TEXTURE1);check(gl.getParameter(gl.TEXTURE_BINDING_2D)===green,'Unit isolation failed');cache.invalidateTextures();cache.texture(0,red);cache.finish();cases.push('unitsAndLiveIdentity');
gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,blue);cache.invalidateTextures();cache.texture(0,red);check(gl.getParameter(gl.TEXTURE_BINDING_2D)===red,'Cold helper upload invalidation missed');cases.push('coldUploadInvalidation');
reject(()=>cache.texture(-1,red));reject(()=>cache.texture(999,red));reject(()=>cache.texture(0,null));const dead=texture([255,255,255,255]);cache.invalidateTextures();cache.texture(0,dead);gl.deleteTexture(dead);reject(()=>cache.texture(0,dead));cases.push('invalidAndDeletedTextureBeforeHit');
const gl2=document.createElement('canvas').getContext('webgl2'),foreign=gl2.createTexture();gl2.bindTexture(gl2.TEXTURE_2D,foreign);reject(()=>cache.texture(0,foreign));gl2.deleteTexture(foreign);cases.push('contextIsolation');
cache.f(locations.s,.2);gl.uniform1f(locations.s,.6);cache.invalidate();cache.f(locations.s,.2);check(gl.getUniform(program,locations.s)===Math.fround(.2),'External uniform invalidation missed');cases.push('externalUniformInvalidation');
gl.useProgram(other);reject(()=>new StudioMainDrawState(gl,program));reject(()=>cache.finish());gl.useProgram(program);cache=new StudioMainDrawState(gl,program);cases.push('programAdmissionAndCompletion');
for(let i=0;i<75;i++)cache.f(locations['u'+i],i*.001);check(cache.report().uniformRows===64,'Uniform row bound differs');const pressure=cache.report().physicalUniforms;cache.f(locations.u74,.074);check(cache.report().physicalUniforms===pressure+1,'Pressure fabricated hit');cache.f(locations.u0,0);check(cache.report().reusedUniforms===1,'Pressure damaged retained row');check(cache.report().retainedNumericBytesEstimate<=16384,'Numeric estimate unbounded');cases.push('uniformPressureOriginalForwarding');
for(let i=0;i<9;i++)cache.texture(i,red);check(cache.report().textureUnits===8,'Unit row bound differs');const tp=cache.report().physicalTextureBinds;cache.texture(8,red);check(cache.report().physicalTextureBinds===tp+1,'Unit pressure fabricated hit');cache.finish();check(gl.getParameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE0,'Final active unit differs');cases.push('texturePressureAndFinalActiveUnit');
const disabled=new StudioMainDrawState(gl,program,false);disabled.f(locations.s,.2);disabled.f(locations.s,.2);disabled.texture(0,red);disabled.texture(0,red);disabled.finish();check(disabled.report().physicalUniforms===2&&disabled.report().physicalTextureBinds===2&&disabled.report().uniformRows===0&&disabled.report().errorChecks===0,'Disabled original path changed');const next=new StudioMainDrawState(gl,program);next.f(locations.s,.2);check(next.report().physicalUniforms===1&&next.report().reusedUniforms===0,'Pass history leaked');cases.push('disabledAndNextPass');
const arrayLocation=gl.getUniformLocation(program,'vectorArray'),prefix=new StudioMainDrawState(gl,program);
prefix.v4(arrayLocation,[.1,.1,.1,.1]);for(let i=0;i<63;i++)prefix.f(locations['u'+i],.3);
check(prefix.report().uniformRows===64,'Array prefix pressure fixture mismatch');prefix.v4(arrayLocation,Array(64).fill(.2));const prefixBefore=prefix.report().physicalUniforms;prefix.v4(arrayLocation,[.1,.1,.1,.1]);check(prefix.report().physicalUniforms===prefixBefore+1,'New admitted length retained stale pressure row');check(gl.getUniform(program,arrayLocation)[0]===Math.fround(.1),'Prefix actual GPU value not restored');prefix.finish();cases.push('newSignatureLengthAtFullRowCapacity');
const lifetime=StudioGlValidationLedger.forContext(gl),warm=new StudioMainDrawState(gl,program),admittedBefore=lifetime.report();
const rawError=gl.getError.bind(gl),rawTexture=gl.isTexture.bind(gl),rawParameter=gl.getParameter.bind(gl);let errorCalls=0,textureCalls=0,programCalls=0;
gl.getError=(...a)=>{errorCalls++;return rawError(...a)};gl.isTexture=(...a)=>{textureCalls++;return rawTexture(...a)};gl.getParameter=(...a)=>{if(a[0]===gl.CURRENT_PROGRAM)programCalls++;return rawParameter(...a)};
for(let i=0;i<20;i++){warm.f(locations.s,.2);warm.v4(locations.z,[.1,.2,.3,.4]);warm.texture(0,red)}warm.finish();
gl.getError=rawError;gl.isTexture=rawTexture;gl.getParameter=rawParameter;
check(textureCalls===0&&errorCalls===1&&programCalls===1,'Warm path repeatedly queried device');check(lifetime.report().signatureAdmissions===admittedBefore.signatureAdmissions,'Warm signature re-admitted');cases.push('warmZeroTextureAndSignatureQueriesWithFinalChecks');
const beforeLink=lifetime.report();gl.linkProgram(program);check(gl.getProgramParameter(program,gl.LINK_STATUS),'Actual relink failed');reject(()=>warm.f(locations.s,.3));check(lifetime.report().linkNotifications===beforeLink.linkNotifications+1,'Relink notification missing');const newLocation=gl.getUniformLocation(program,'s'),newPass=new StudioMainDrawState(gl,program);newPass.f(newLocation,.3);newPass.finish();check(gl.getUniform(program,newLocation)===Math.fround(.3),'New link epoch admission failed');cases.push('actualRelinkRejectsOldLocationAndAdmitsNew');
for(const shader of gl.getAttachedShaders(program))gl.detachShader(program,shader);gl.linkProgram(program);check(!gl.getProgramParameter(program,gl.LINK_STATUS),'Missing shader link unexpectedly succeeded');reject(()=>new StudioMainDrawState(gl,program));cases.push('failedLinkRemainsUnavailable');
gl.useProgram(other);const otherPass=new StudioMainDrawState(gl,other),otherLocation=gl.getUniformLocation(other,'s');otherPass.f(otherLocation,.1);otherPass.finish();gl.deleteProgram(other);reject(()=>otherPass.f(otherLocation,.2));reject(()=>new StudioMainDrawState(gl,other));gl.useProgram(null);cases.push('deletedProgramNotificationAndHostChain');
const gl3=document.createElement('canvas').getContext('webgl2'),temporary=gl3.createTexture();gl3.bindTexture(gl3.TEXTURE_2D,temporary);const rawDelete=gl3.deleteTexture.bind(gl3);gl3.deleteTexture=()=>{throw Error('Injected host deletion failure')};const ledger3=StudioGlValidationLedger.forContext(gl3);check(ledger3.validTexture(temporary),'Cold third-context admission failed');reject(()=>gl3.deleteTexture(temporary));check(!ledger3.validTexture(temporary)&&gl3.isTexture(temporary),'Failed deletion fabricated successful cleanup or continued lifetime');rawDelete(temporary);check(!gl3.isTexture(temporary),'Explicit failed-context cleanup did not delete actual texture');cases.push('failedHostDeletionIsConservativelyUnavailable');
gl.deleteTexture(red);gl.deleteTexture(green);gl.deleteTexture(blue);gl.deleteProgram(program);check(owned.size===0,'Private state owner leaked GPU objects');cases.push('teardownNoGpuOwnership');
return{status:'PASS',actualDevice:gl.getParameter(gl.VERSION),reference:reference.work,cached:cached.work,cases,ownedAfterTeardown:owned.size,scope:'Neutral actual GPU state and pixel reference; full ordinary host proof and600frame target separate'};

};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>');
const result=join(output,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return {status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-gl-validation-ledger-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'actual-immutable-output-sharing-errors-pressure-reference-pixels-and-release',run(){
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
    files.push(result);assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));
    const receipt=JSON.parse(readFileSync(result,'utf8'));assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,22);assert.equal(receipt.ownedAfterTeardown,0);return receipt;
  }
}],['scripts/engine/check-r15-studio-gl-validation-ledger-gpu.ts','docs/design/R15-STUDIO-GL-VALIDATION-LEDGER-CONTRACT.json',
  ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
