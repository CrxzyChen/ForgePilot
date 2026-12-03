import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate,hashFile} from '../engine/evidence.ts';

const contract=resolve('docs/development/contracts/N08-CERTIFIED-FALLBACK-WORK.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const source=resolve('scripts/engine-product/certificate-copy-integration-probe.mjs');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certified-fallback-work-')),files=[],inputs=new Set();
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const replace=(code,before,after)=>{assert.equal(code.split(before).length,2,before);return code.replace(before,after);};
const results=[];
for(const frozen of [true,false]){
  const label=frozen?'before':'current',bundle=join(out,label+'.js');
  const built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'exact-frozen-reference-and-fallback-work-counter',setup(api){
    api.onLoad({filter:/(certificate-copy-integration-probe\.mjs|selected-skin-output-pool\.ts)$/},args=>{
      const snapshot=frozen?spec.sources.find(row=>resolve(row.path)===args.path)?.snapshot:undefined;
      let code=readFileSync(snapshot??args.path,'utf8');
      if(args.path===source){
        code=replace(code," const owned=new Set()",` const work=[];globalThis.__fallbackWork={segments:0,queries:0,binds:0};globalThis.__fallbackScope=false;
 const captureWork=label=>work.push({label,...globalThis.__fallbackWork});
 const parameter=gl.getParameter.bind(gl),bind=gl.bindBuffer.bind(gl);
 gl.getParameter=p=>{if(globalThis.__fallbackScope&&(p===gl.COPY_READ_BUFFER_BINDING||p===gl.COPY_WRITE_BUFFER_BINDING))globalThis.__fallbackWork.queries++;return parameter(p);};
 gl.bindBuffer=(target,value)=>{if(globalThis.__fallbackScope&&(target===gl.COPY_READ_BUFFER||target===gl.COPY_WRITE_BUFFER))globalThis.__fallbackWork.binds++;return bind(target,value);};
 const owned=new Set()`);
        for(const label of ['cold-ready','warm-ready','budget-ready','uncertain-ready'])
          code=replace(code,`account(pool,'${label}');`,`account(pool,'${label}');captureWork('${label}');`);
        code=code.replaceAll('await finish(', 'await preservingFinish(');
        code=replace(code,' const pool=new SelectedSkinOutputPool(gl);',` const preservingFinish=async(candidate,id)=>{
 const read=gl.createBuffer(),write=gl.createBuffer();check(read&&write,'Foreign binding allocation');
 gl.bindBuffer(gl.COPY_READ_BUFFER,read);gl.bindBuffer(gl.COPY_WRITE_BUFFER,write);
 try{return await finish(candidate,id);}finally{
 check(gl.getParameter(gl.COPY_READ_BUFFER_BINDING)===read&&gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING)===write,'Foreign read/write state changed');
 gl.bindBuffer(gl.COPY_READ_BUFFER,null);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);gl.deleteBuffer(read);gl.deleteBuffer(write);
 }};
 const pool=new SelectedSkinOutputPool(gl);`);
        code=replace(code,"return{status:'PASS',cases,allocationPattern", "return{status:'PASS',work,cases,allocationPattern");
      }else{
        code=replace(code,'chunk.segments.push({row,offset,bytes,target:chunk.bytes});','globalThis.__fallbackWork.segments++;chunk.segments.push({row,offset,bytes,target:chunk.bytes});');
        const boundary=code.indexOf('      let certified=false;');assert(boundary>0);
        let tail=code.slice(boundary);
        tail=replace(tail,'      const previousRead=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),previousWrite=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);','      globalThis.__fallbackScope=true;\n      const previousRead=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),previousWrite=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);');
        tail=replace(tail,'      }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previousRead);gl.bindBuffer(gl.COPY_WRITE_BUFFER,previousWrite);}','      }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previousRead);gl.bindBuffer(gl.COPY_WRITE_BUFFER,previousWrite);globalThis.__fallbackScope=false;}');
        code=code.slice(0,boundary)+tail;
      }
      save(label+'-'+(args.path===source?'probe.mjs':'pool.ts'),code);
      return{contents:code,loader:args.path.endsWith('.ts')?'ts':'js',resolveDir:dirname(args.path)};
    });
  }}]});
  files.push(bundle);for(const input of Object.keys(built.metafile.inputs))inputs.add(input);
  const html=save(label+'.html',`<script src="${label}.js"></script>`),result=join(out,label+'-result.json');
  const main=save(label+'.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,label+'-profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
  const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});
  save(label+'-process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
  results.push({label,run,result});
}
await runEngineGate('N08','engine-product-development/1','certified-fallback-work','ACTUAL_COMPLETE_CERTIFICATE_AND_FALLBACK_LIFECYCLE_WITH_FROZEN_WORK_COUNTS',results.map(({label,run,result})=>({id:label+'-original-ten-lifecycle-cases-and-fallback-work',run(){
  assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);
  assert.equal(r.cases.length,10);assert.equal(r.faults.length,r.allocationPattern.length+2);assert(r.allocationPattern.length>=10);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);
  const counts=label==='before'?[128,256,384,640]:[0,0,128,256];
  assert.deepEqual(r.work.map(row=>row.segments),counts);
  assert.deepEqual(r.work.map(row=>row.queries),counts.map(n=>n/128*2));
  // CPU fallback additionally binds the actual arena for its full numeric read.
  assert.deepEqual(r.work.map(row=>row.binds),counts.map((n,i)=>n/128*2+(i<2?0:i===2?1:2)));
  return r;
}})),[import.meta.filename,source,contract,...spec.sources.map(row=>row.snapshot),...inputs],()=>files);
