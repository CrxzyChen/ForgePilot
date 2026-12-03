import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-PALETTE-STORAGE-PAIRED.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const before=JSON.parse(readFileSync(spec.before,'utf8')),fixture=JSON.parse(readFileSync(spec.fixture,'utf8'));
assert.equal(hashFile(before.snapshot),before.sha256);assert.equal(fixture.status,'PASS');
const fixturePath=Object.keys(fixture.artifactHashes).find(p=>p.endsWith('renderer.ts'));
assert.equal(hashFile(fixturePath),fixture.artifactHashes[fixturePath]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-storage-paired-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;},modulePath=p=>JSON.stringify(resolve(p).replaceAll('\\','/'));
const pool='studio/electron/renderer/selected-skin-output-pool.ts';
const originalPool=save('original-pool.ts',readFileSync(pool,'utf8').replace(/from\s*(['"])(\.[^'"]+)\1/gu,(_,q,p)=>'from '+modulePath(p==='./webgl-animation-skinner.ts'?before.snapshot:resolve(dirname(pool),p))));
const fixtureSource=String(readFileSync(fixturePath,'utf8')),prefix=fixtureSource.slice(0,fixtureSource.indexOf('window.run='));
const setup=fixtureSource.slice(fixtureSource.indexOf('const pins='),fixtureSource.indexOf('const legacy='));
const renderer=save('renderer.ts',`import {SelectedSkinOutputPool as Current} from ${modulePath(pool)};
import {SelectedSkinOutputPool as Original} from ${modulePath(originalPool)};
${prefix}
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'WebGL2 unavailable');
 const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');check(ext,'GPU timer UNAVAILABLE');
 const owned=new Set();for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader','Query','Sync']){const create=gl[kind==='Sync'?'fenceSync':'create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);gl[kind==='Sync'?'fenceSync':'create'+kind]=(...a)=>{const v=create(...a);if(v)owned.add(v);return v;};gl['delete'+kind]=v=>{if(v)check(owned.delete(v),'Foreign/double GPU deletion');return remove(v);};}
 ${setup}
 const pools={original:new Original(gl),current:new Current(gl)},owners=data.map(()=>({})),held={original:[],current:[]},rows=[];
 let fields=0,created=0,deleted=0;const next=()=>new Promise(requestAnimationFrame);
 const read=lease=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),a=new Float32Array(384*16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,lease.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);return new Uint32Array(a.buffer);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old);}};
 const measure=async(name,requests,step)=>{
  const q=gl.createQuery();check(q,'Query allocation');created++;const disjointBefore=Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT)),start=performance.now();let candidate;
  // End before the existing fence: its existing flush must include the query end.
  const nativeFence=gl.fenceSync.bind(gl);let ended=false;gl.fenceSync=(...args)=>{gl.endQuery(ext.TIME_ELAPSED_EXT);ended=true;return nativeFence(...args);};
  gl.beginQuery(ext.TIME_ELAPSED_EXT,q);try{candidate=pools[name].beginAsyncBatch(requests,name+':'+step);}finally{gl.fenceSync=nativeFence;if(!ended)gl.endQuery(ext.TIME_ELAPSED_EXT);}
  check(ended,'Missing first candidate fence');
  const submitMs=performance.now()-start;let leases,queryMs=null,status='PENDING',polls=0;
  try{
   for(;polls<600;polls++){const result=candidate.poll(name+':'+step);if(result.status==='ready'){leases=result.value;break;}await next();}
   check(leases,'Candidate fence timeout');
   for(let wait=0;wait<300;wait++){if(gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE)){const disjoint=disjointBefore||Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));status=disjoint?'INVALID_DISJOINT':'MEASURED';if(!disjoint){queryMs=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;check(Number.isFinite(queryMs)&&queryMs>=0,'Invalid GPU value');}break;}await next();}
   held[name].forEach(x=>x.release());held[name]=leases;
   const report=pools[name].report();check(report.residentInputKernels===4&&report.residentUniqueOutputs===128,'Wrong work shape');
   return{name,step,status,gpuMs:queryMs,submitMs,polls,report};
  }finally{gl.deleteQuery(q);deleted++;if(!leases)candidate.cancel();}
 };
 for(let step=0;step<40;step++){
  const sample=structuredClone(samples[9]);for(const p of sample.actors)p.boneWorlds['bone:joint0'][12]+=step*.017;
  const frame=plan.prepare(sample.actors,sample.tick),requests=sample.actors.flatMap(p=>data.map((d,i)=>({owner:owners[i],vertices:d.animation.parts[0].vertexBytes,boneCount:16,palette:frame.packedPalette(p.instance,d.binding.skinId),morph:{input:morphs[i],weights:[p.deformation.morphWeights['morph:lift'],p.deformation.morphWeights['morph:spread']]}})));
  const order=step%2?['current','original']:['original','current'],pair={step,warmup:step<10,order};for(const name of order)pair[name]=await measure(name,requests,step);
  for(let i=0;i<128;i++){check(JSON.stringify(held.original[i].bounds)===JSON.stringify(held.current[i].bounds),'Bounds differ');const a=read(held.original[i]),b=read(held.current[i]);for(let j=0;j<a.length;j++){check(a[j]===b[j],'GPU bits differ');fields++;}}
  rows.push(pair);
 }
 for(const name of ['original','current']){held[name].forEach(x=>x.release());pools[name].dispose();}
 check(owned.size===0&&created===deleted,'GPU resources retained');check(gl.getError()===gl.NO_ERROR,'GPU error');
 const summarize=values=>{const a=values.slice().sort((a,b)=>a-b);return{count:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],min:a[0],max:a.at(-1)};};
 const measured=rows.filter(r=>!r.warmup&&r.original.status==='MEASURED'&&r.current.status==='MEASURED');
 return{status:'PASS',qualification:'NOT_RUN',fields,created,deleted,ownedAfterClose:owned.size,validPairs:measured.length,originalGpuMs:summarize(measured.map(r=>r.original.gpuMs)),currentGpuMs:summarize(measured.map(r=>r.current.gpuMs)),pairedDifferenceMs:summarize(measured.map(r=>r.current.gpuMs-r.original.gpuMs)),rows};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const value=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(value));w.destroy();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.destroy();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','palette-storage-paired','ALTERNATING_ACTUAL_GPU_BATCH_DIAGNOSTIC_NOT_QUALIFICATION',[{id:'thirty-pairs-full-gpu-bit-bounds-and-resource-retirement',run(){
 const child=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(result);assert(!child.error);assert.equal(child.status,0);
 const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert.equal(r.fields,40*32*1536*16);assert.equal(r.created,80);assert.equal(r.deleted,80);assert.equal(r.ownedAfterClose,0);assert.equal(r.validPairs,30);return r;
}}],['scripts/engine-product/check-palette-storage-paired.mjs',contract,spec.before,spec.fixture,fixturePath,before.snapshot,pool,...Object.keys(deps.metafile.inputs)],()=>files);
