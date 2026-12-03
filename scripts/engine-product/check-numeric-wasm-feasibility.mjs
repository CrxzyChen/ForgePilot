import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-NUMERIC-WASM-FEASIBILITY.json',spec=JSON.parse(readFileSync(contract,'utf8'));
for(const r of spec.sources)assert.equal(hashFile(r.path),r.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/numeric-wasm-feasibility-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const wasm=join(out,'kernel.wasm'),source=resolve('scripts/engine-product/skin-output-wasm-feasibility.rs');
const args=[source,'--crate-type','cdylib','--target','wasm32-wasip1','-C','opt-level=3','-C','lto=fat','-C','codegen-units=1','-C','strip=symbols','-C','target-feature=+simd128','-C','panic=abort','-C','link-arg=-zstack-size=65536','-C','link-arg=--initial-memory=131072','-C','link-arg=--max-memory=16973824','-o',wasm];
const compiled=spawnSync('rustc',args,{encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(compiled.status,0,compiled.stderr);files.push(wasm);
const binary=readFileSync(wasm),module=new WebAssembly.Module(binary);assert.deepEqual(WebAssembly.Module.imports(module),[]);
save('compiler.json',JSON.stringify({args,version:spawnSync('rustc',['--version','--verbose'],{encoding:'utf8',windowsHide:true}).stdout,stdout:compiled.stdout,stderr:compiled.stderr,sha256:hashFile(wasm),exports:WebAssembly.Module.exports(module),imports:[]},null,2));
const renderer=save('renderer.ts',`import{validateSkinOutputSegment as original}from${JSON.stringify(resolve('studio/electron/renderer/skin-output-numeric-kernel.ts').replaceAll('\\','/'))};
const check=(v,m)=>{if(!v)throw Error(m)};
const exact=(a,b)=>{if(typeof a==='number'&&typeof b==='number')return Object.is(a,b);if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>exact(v,b[i]));if(a&&b&&typeof a==='object'&&typeof b==='object'){const k=Object.keys(a);return k.length===Object.keys(b).length&&k.every(n=>Object.hasOwn(b,n)&&exact(a[n],b[n]));}return a===b;};
const bytes=Uint8Array.from(atob(${JSON.stringify(binary.toString('base64'))}),v=>v.charCodeAt(0));
const instance=new WebAssembly.Instance(new WebAssembly.Module(bytes)),memory=instance.exports.memory,validate=instance.exports.validate;
const pointer=147456,boundPointer=131072,descriptorPointer=143360,length=49152*16;
memory.grow(Math.ceil((pointer+length*4-memory.buffer.byteLength)/65536));
const native=new Float32Array(memory.buffer,pointer,length),bound=new Float64Array(memory.buffer,boundPointer,256*6),descriptors=new Uint32Array(memory.buffer,descriptorPointer,256*4),js=new Float32Array(length);
const messages=['','动画变形产生退化切线框架。','动画变形方向无效。','动画变形坐标无效。'];
function wasmValidate(output,start,end,morph,min,max){check(output===native&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start&&end<=output.length&&start%16===0&&end%16===0,'Range/ownership');bound.set(min);bound.set(max,3);const code=validate(pointer,start,end,morph?1:0,boundPointer);for(let a=0;a<3;a++){min[a]=bound[a];max[a]=bound[a+3];}if(code)throw Error(messages[code]??'UNKNOWN_WASM_ERROR');}
function run(kernel,values,morph=true,start=0,end=values.length,initialMin=[Infinity,Infinity,Infinity],initialMax=[-Infinity,-Infinity,-Infinity]){const bounds=[];let error;try{for(let at=start;at<end;at+=6144){const min=[...initialMin],max=[...initialMax];bounds.push({min,max});kernel(values,at,Math.min(at+6144,end),morph,min,max);}}catch(e){error=e.message;}return{bounds,error};}
function full(kernel,values){return run(kernel,values);}
function fullJs(values){const bounds=[];let error;try{for(let at=0;at<values.length;at+=6144){const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];bounds.push({min,max});original(values,at,at+6144,true,min,max);}}catch(e){error=e.message;}return{bounds,error};}
function fullBatch(values,morph=true,start=0,end=length,initialMin=[Infinity,Infinity,Infinity],initialMax=[-Infinity,-Infinity,-Infinity]){
 check(values===native&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start&&end<=length&&start%16===0&&end%16===0,'Batch range/ownership');const count=Math.ceil((end-start)/6144);check(count<=256,'Batch bound');
 for(let segment=0,at=start;segment<count;segment++,at+=6144){bound.set(initialMin,segment*6);bound.set(initialMax,segment*6+3);descriptors[segment*4]=at;descriptors[segment*4+1]=Math.min(at+6144,end);descriptors[segment*4+2]=morph?1:0;descriptors[segment*4+3]=boundPointer+segment*48;}
 const code=instance.exports.validate_batch(pointer,descriptorPointer,count),stop=code?(code&65535):count,bounds=[];check(stop<=count,'Failure index');
 for(let segment=0;segment<stop;segment++){const at=segment*6;bounds.push({min:[bound[at],bound[at+1],bound[at+2]],max:[bound[at+3],bound[at+4],bound[at+5]]});}
 return{bounds,error:code?messages[code>>>16]:undefined};
}
for(let i=0;i<length;i+=16){js[i]=Math.sin(i*.001);js[i+1]=(i%32)?-0:0;js[i+2]=i*.00001;for(const lane of [6,7,8,11,14,15])js[i+lane]=1;}
native.set(js);
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',v)));
window.run=async()=>{
 const initial=await digest(js),expected=full(original,js);check(!expected.error&&expected.bounds.length===128,'Neutral reference');check(exact(full(wasmValidate,native),expected),'Initial exact bounds');let comparisons=0,rejections=0;
 const compare=(morph=true,start=0,end=length,min,max)=>{const a=run(original,js,morph,start,end,min,max),b=run(wasmValidate,native,morph,start,end,min,max);const batch=fullBatch(native,morph,start,end,min,max);check(exact(a,b)&&exact(a,batch),'Numeric parity '+JSON.stringify({morph,start,end,a,b}));comparisons++;if(a.error)rejections++;};
 for(const morph of [false,true]){
  compare(morph);compare(morph,16,32);compare(morph,32,32);
  for(const at of [0,17*16,length-16])for(let lane=0;lane<16;lane++)for(const value of [NaN,Infinity,-Infinity]){const old=js[at+lane];js[at+lane]=value;native[at+lane]=value;compare(morph);js[at+lane]=old;native[at+lane]=old;}
  for(const [lane,value]of [[7,0],[4,1],[8,0],[11,.5],[14,0],[15,NaN]]){const old=js[17*16+lane];js[17*16+lane]=value;native[17*16+lane]=value;compare(morph);js[17*16+lane]=old;native[17*16+lane]=old;}
 }
 const view=new DataView(new ArrayBuffer(4));
 for(const value of [Math.sqrt(1+1e-3),Math.sqrt(1-1e-3),1e-3]){view.setFloat32(0,value,true);const bits=view.getUint32(0,true);for(const delta of [-1,0,1]){view.setUint32(0,bits+delta,true);const next=view.getFloat32(0,true);for(const lane of [4,6,8,11,14]){const old=js[lane];js[lane]=next;native[lane]=next;compare(true);js[lane]=old;native[lane]=old;}}}
 for(const v of [0,-0,NaN,Infinity,-Infinity])compare(false,0,16,[v,v,v],[v,v,v]);
 check(exact(await digest(js),initial)&&exact(await digest(native),initial),'All original bytes conserved');
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});check(gl,'Actual WebGL2 required');
 const buffer=gl.createBuffer();gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.bufferData(gl.COPY_READ_BUFFER,js,gl.DYNAMIC_READ);check(gl.getError()===gl.NO_ERROR,'GPU fixture upload');
 const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();let polls=0;while(true){const result=gl.clientWaitSync(fence,0,0);polls++;if(result===gl.ALREADY_SIGNALED||result===gl.CONDITION_SATISFIED)break;check(result===gl.TIMEOUT_EXPIRED&&polls<500,'Fixture fence failed');await new Promise(r=>setTimeout(r,1));}gl.deleteSync(fence);
 const samples={js:[],wasm:[]};
 for(let pair=-12;pair<60;pair++)for(const mode of pair%2?['wasm','js']:['js','wasm']){
  const values=mode==='js'?js:native,kernel=mode==='js'?original:wasmValidate,start=performance.now();values.fill(0);const cleared=performance.now();gl.getBufferSubData(gl.COPY_READ_BUFFER,0,values);const read=performance.now();check(gl.getError()===gl.NO_ERROR,'Readback GL failure');const result=mode==='js'?fullJs(values):fullBatch(values),end=performance.now();check(exact(result,expected),'Readback exact128bounds');if(pair>=0)samples[mode].push({total:end-start,clear:cleared-start,read:read-cleared,numeric:end-read});await new Promise(requestAnimationFrame);
 }
 check(exact(await digest(native),initial)&&exact(await digest(js),initial),'Final full readback bytes');gl.bindBuffer(gl.COPY_READ_BUFFER,null);gl.deleteBuffer(buffer);check(!gl.isBuffer(buffer),'GPU buffer retired');gl.getExtension('WEBGL_lose_context')?.loseContext();
 const stats=rows=>Object.fromEntries(['total','clear','read','numeric'].map(key=>{const v=rows.map(r=>r[key]).sort((a,b)=>a-b);return[key,{samples:v.length,p50:(v[29]+v[30])/2,p95:v[56],maximum:v.at(-1)}]}));
 return{status:'PASS',comparisons,rejections,thresholdNeighbours:true,exactSignedZeroAndPartialBounds:true,fullByteHashes:true,imports:[],memoryBytes:memory.buffer.byteLength,wasmBytes:bytes.length,bytes:js.byteLength,segments:128,vertices:49152,pairs:60,batchCallsPerPair:1,scalarComparisons:comparisons,batchComparisons:comparisons,staticJsBaseline:true,samples,timing:{js:stats(samples.js),wasm:stats(samples.wasm)},gpu:{real:true,fencePolls:polls,bufferRetired:true},qualification:'NOT_RUN',scope:'Same-renderer synchronous WASM feasibility with real fenced GPU readback; no production path/input/fullframe qualification.'};
};`);
const built=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','numeric-wasm-simd-feasibility','ACTUAL_ELECTRON_STANDARD_SIMD_FULL_NUMERIC_AND_GPU_READBACK_NOT_PRODUCTION',[
 {id:'original-all-lane-errors-thresholds-bounds-and-60paired-fenced3mib-readbacks',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);assert(r.comparisons>=300&&r.rejections>=180);assert.equal(r.pairs,60);assert(r.gpu.bufferRetired);return r;}}
],[import.meta.filename,source,contract,'docs/development/contracts/N08-NUMERIC-WASM-SIMD-FEASIBILITY.json','docs/development/contracts/N08-NUMERIC-WASM-BATCH-FEASIBILITY.json',...spec.sources.map(r=>r.snapshot),...Object.keys(built.metafile.inputs)],()=>files);
