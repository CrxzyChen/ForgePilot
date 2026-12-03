import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/contiguous-arena-admission-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const renderer=save('renderer.ts',`import {WebGlSkinner} from ${JSON.stringify(resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/'))};
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},reject=(fn,match)=>{let e;try{fn()}catch(error){e=String(error)}check(e&&e.includes(match),'Expected '+match+', got '+e);};
 const a=document.querySelector('#a').getContext('webgl2'),b=document.querySelector('#b').getContext('webgl2');check(a&&b,'Actual contexts');
 const owned=new Set();let allocations=0,deletions=0;
 for(const gl of [a,b])for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback']){
  const make=gl['create'+type].bind(gl),remove=gl['delete'+type].bind(gl);
  gl['create'+type]=(...args)=>{const value=make(...args);if(value){owned.add(value);allocations++;}return value;};
  gl['delete'+type]=value=>{if(value){check(owned.delete(value),'Duplicate delete');deletions++;}return remove(value);};
 }
 const vertices=new Uint8Array(128),v=new DataView(vertices.buffer);for(const [i,n]of [[3,1],[5,1],[8,1],[11,1],[13,1],[20,1]])v.setFloat32(i*4,n,true);
 const palette=x=>{const p=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1]);return new Uint8Array(p.buffer);};
 const ka=new WebGlSkinner(a,vertices,1),kb=new WebGlSkinner(b,vertices,1),jobs=[{kernel:ka,palette:palette(3)},{kernel:ka,palette:palette(9)}];
 const dummy=a.createBuffer();a.bindBuffer(a.COPY_WRITE_BUFFER,dummy);a.bufferData(a.COPY_WRITE_BUFFER,64,a.DYNAMIC_READ);
 const arena=WebGlSkinner.submitUnpublishedContiguousBatch(jobs);
 check(a.getParameter(a.COPY_WRITE_BUFFER_BINDING)===dummy,'COPY_WRITE binding not restored');
 check(arena.bytes===128&&arena.offsets.join(',')==='0,64'&&Object.isFrozen(arena)&&Object.isFrozen(arena.offsets),'Private arena ranges');
 const read=()=>{const previous=a.getParameter(a.COPY_READ_BUFFER_BINDING),data=new Float32Array(32);try{a.bindBuffer(a.COPY_READ_BUFFER,arena.buffer);a.getBufferSubData(a.COPY_READ_BUFFER,0,data);return data;}finally{a.bindBuffer(a.COPY_READ_BUFFER,previous);}};
 const first=read();check(first[0]===3&&first[16]===9&&first.every(Number.isFinite),'Disjoint range output');
 const before=allocations;
 reject(()=>WebGlSkinner.submitUnpublishedContiguousBatch(jobs,undefined,undefined,undefined,{...arena}),'RECYCLED_ARENA_INVALID');
 reject(()=>WebGlSkinner.submitUnpublishedContiguousBatch([{kernel:kb,palette:palette(3)},{kernel:kb,palette:palette(9)}],undefined,undefined,undefined,arena),'RECYCLED_ARENA_INVALID');
 reject(()=>WebGlSkinner.submitUnpublishedContiguousBatch([jobs[0]],undefined,undefined,undefined,arena),'RECYCLED_ARENA_INVALID');
 reject(()=>WebGlSkinner.submitUnpublishedContiguousBatch([jobs[0],{kernel:kb,palette:palette(1)}]),'BATCH_KERNEL_INVALID');
 reject(()=>WebGlSkinner.submitUnpublishedContiguousBatch(Array(257).fill(jobs[0])),'REQUEST_BUDGET');
 check(allocations===before&&read().every((n,i)=>n===first[i]),'Rejected owner/size/context mutated or allocated');
 const reused=WebGlSkinner.submitUnpublishedContiguousBatch([{kernel:ka,palette:palette(4)},{kernel:ka,palette:palette(8)}],undefined,undefined,undefined,arena);
 check(reused.buffer===arena.buffer&&allocations===before&&read()[0]===4&&read()[16]===8,'Owned whole arena reuse');
 const dead=new WebGlSkinner(a,vertices,1);dead.dispose();const beforeDead=allocations;
 reject(()=>WebGlSkinner.submitUnpublishedContiguousBatch([{kernel:dead,palette:palette(0)}]),'BATCH_KERNEL_INVALID');check(allocations===beforeDead,'Disposed kernel allocated');
 check(a.getError()===a.NO_ERROR&&b.getError()===b.NO_ERROR,'Actual GL error');
 a.bindBuffer(a.COPY_WRITE_BUFFER,null);a.deleteBuffer(dummy);a.deleteBuffer(arena.buffer);ka.dispose();kb.dispose();
 check(owned.size===0&&allocations===deletions,'Resource leak');
 return{status:'PASS',negativeCases:6,contexts:2,exactRangePositions:[[3,9],[4,8]],noRejectedAllocationOrMutation:true,copyWriteBindingRestored:true,allocations,deletions,ownedAfterClose:owned.size,scope:'Private factory ownership/context/range and exact simple GPU outputs. Synchronous diagnostic reads, not performance evidence.'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas id="a"></canvas><canvas id="b"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','contiguous-arena-admission','ACTUAL_PRIVATE_ARENA_CONTEXT_AND_RANGE_ADMISSION',[
 {id:'unforgeable-context-sized-range-ownership-and-restored-binding',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:30000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(run.status,0);assert.equal(r.negativeCases,6);assert.equal(r.ownedAfterClose,0);return r;}}
],[import.meta.filename,'docs/development/contracts/N08-CONTIGUOUS-CONTROLLER-OUTPUT.json','docs/development/contracts/N08-CONTIGUOUS-OUTPUT-READ-HINT.json',...Object.keys(deps.metafile.inputs)],()=>files);
