import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-JOINT-MATRIX-REUSE.json'),spec=JSON.parse(readFileSync(contract,'utf8')),row=spec.sources[0];
assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/joint-matrix-reuse-gpu-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const renderer=save('renderer.ts',`
import {WebGlSkinner as Old} from ${JSON.stringify(row.snapshot.replaceAll('\\','/'))};
import {WebGlSkinner as Current} from ${JSON.stringify(row.path.replaceAll('\\','/'))};
import {validateSkinOutputSegment} from ${JSON.stringify(resolve('studio/electron/renderer/skin-output-numeric-kernel.ts').replaceAll('\\','/'))};
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'WebGL2');
 const owned=new Set(),counts={created:0,deleted:0};
 for(const type of ['Buffer','Texture','Program','Shader','VertexArray','TransformFeedback']){
  const create=gl['create'+type].bind(gl),remove=gl['delete'+type].bind(gl);
  gl['create'+type]=(...args)=>{const v=create(...args);if(v){owned.add(v);counts.created++;}return v;};
  gl['delete'+type]=v=>{if(v){check(owned.delete(v),'double delete '+type);counts.deleted++;}return remove(v);};
 }
 const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],patterns=['single','repeated','mixed','dense','nonzero-first','varying'];
 let fields=0,comparisons=0,rejected=0,accepted=0,estimatedOriginalReads=0,estimatedCandidateReads=0;
 const results=[];
 function vertices(pattern){const bytes=new Uint8Array(384*128),v=new DataView(bytes.buffer);
  for(let i=0;i<384;i++){
   const values=[i%5===0?-0:(i%7-3)*.125,i%3*.25,0,1,0,1,0,0,1,0,0,i%2?-1:1,0,1,0,0];
   values.forEach((n,j)=>v.setFloat32(i*128+j*4,n,true));
   const ids=pattern==='single'?Array(8).fill(0):pattern==='repeated'?Array(8).fill(5):pattern==='mixed'?[3,1,3,2,3,4,3,5]:pattern==='dense'?[0,1,2,3,4,5,6,7]:pattern==='nonzero-first'?[7,0,0,0,0,0,0,0]:Array.from({length:8},(_,j)=>(i*3+j*j)%8);
   const weights=['single','nonzero-first'].includes(pattern)?[1,0,0,0,0,0,0,0]:Array(8).fill(.125);
   ids.forEach((id,j)=>{const base=i*128+(j<4?64:96)+(j%4)*4;v.setUint32(base,id,true);v.setFloat32(base+16,weights[j],true);});
   estimatedOriginalReads+=8;estimatedCandidateReads+=1+ids.slice(1).filter(n=>n!==ids[0]).length;
  }return bytes;
 }
 function palette(mode){const a=new Float32Array(8*16);for(let b=0;b<8;b++){const m=identity.slice();
  if(mode===0){m[12]=b*.125;m[13]=-.03125*b;}
  if(mode===1){m[0]=b%2?-2:1.25;m[5]=1.5;m[10]=.75;m[4]=.125;m[12]=b*.0625;}
  if(mode===2){m[0]=m[5]=m[10]=0;}
  if(mode===3){m[0]=1e20;m[5]=1e-20;m[12]=1e30;}
  if(mode===4){m[1]=-0;m[4]=-0;m[12]=-0;m[13]=-0;}
  a.set(m,b*16);
 }return new Uint8Array(a.buffer);}
 function morph(mode){if(!mode)return undefined;const deltas=new Float32Array(384*24);for(let i=0;i<384;i++){deltas[i*24+1]=.125;deltas[i*24+4]=.02;deltas[i*24+12]=.1;deltas[i*24+20+1]=.01;}
  return{deltas,targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:mode===2?[-2,0,0,0,0,3,0,0,0,0,4,0,5,6,7,1]:null,inverseTransform:mode===2?[-.5,0,0,0,0,1/3,0,0,0,0,.25,0,2.5,-2,-1.75,1]:null};}
 function validate(a,m){const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];let error;
  try{validateSkinOutputSegment(a,0,a.length,!!m,min,max);}catch(e){error=String(e);}return{min,max,error};}
 for(const pattern of patterns)for(const morphMode of [0,1,2]){
  const bytes=vertices(pattern),input=morph(morphMode),a=new Old(gl,bytes,8,input),b=new Current(gl,bytes,8,input);
  try{for(let mode=0;mode<5;mode++){
   const p=palette(mode);if(input){a.updateMorphOutput(p,[.375,-.5],a.buffer);b.updateMorphOutput(p,[.375,-.5],b.buffer);}else{a.update(p);b.update(p);}
   const x=a.read(),y=b.read(),xb=new Uint32Array(x.buffer),yb=new Uint32Array(y.buffer);check(x.length===y.length,'shape');
   for(let i=0;i<x.length;i++){check(Number.isNaN(x[i])?Number.isNaN(y[i]):xb[i]===yb[i],'GPU field '+[pattern,morphMode,mode,i,x[i],y[i]].join('/'));fields++;}
   const vx=validate(x,input),vy=validate(y,input);check(vx.error===vy.error,'validation error');for(let i=0;i<3;i++)check(Object.is(vx.min[i],vy.min[i])&&Object.is(vx.max[i],vy.max[i]),'bounds');
   if(vx.error)rejected++;else accepted++;comparisons++;results.push({pattern,morphMode,mode,rejected:Boolean(vx.error)});
  }}finally{a.dispose();b.dispose();}
  check(owned.size===0,'kernel teardown');
 }
 check(comparisons===90&&fields===552960&&accepted>0&&rejected>0,'coverage');check(counts.created===counts.deleted,'resource accounting');
 return{status:'PASS',comparisons,fields,accepted,rejected,results,ownedAfterClose:owned.size,counts,
  theoreticalReads:{original:estimatedOriginalReads,candidate:estimatedCandidateReads,scope:'GLSL semantic accesses only; compiler may flatten branches. No actual GPU speedup inferred.'},
  scope:'Actual frozen/current GPU bits including signedzero and nonfinite classes, base/morph/transformed-morph, six influence patterns, five palettes and actual output-validation parity. No window/input qualification.'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','joint-matrix-reuse-gpu','ACTUAL_FROZEN_SHADER_OUTPUT_PARITY_NOT_INPUT_QUALIFICATION',[
 {id:'base-morph-eight-influence-signedzero-extreme-and-degenerate-output-parity',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:120000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(run.status,0);assert.equal(r.comparisons,90);assert.equal(r.fields,552960);assert.equal(r.ownedAfterClose,0);return r;}}
],[import.meta.filename,contract,row.snapshot,...Object.keys(deps.metafile.inputs)],()=>files);
