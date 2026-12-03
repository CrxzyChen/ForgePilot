/** Current original pipeline; nonoverlapping GPU ranges, no candidate comparison. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CERTIFICATE-GPU-STAGES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.hashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-gpu-stages-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const source=resolve('scripts/engine-product/certificate-block64-probe.mjs'),certificate=resolve('studio/electron/renderer/skin-output-certificate.ts');
let code=readFileSync(source,'utf8').replaceAll('\r\n','\n'),cert=readFileSync(certificate,'utf8').replaceAll('\r\n','\n');const edits=[];
const change=(text,a,b,file)=>{assert.equal(text.split(a).length,2,a);edits.push({file,before:a,after:b});return text.replace(a,()=>b);};
const patch=(a,b)=>{code=change(code,a,b,source);};
const certPatch=(a,b)=>{cert=change(cert,a,b,certificate);};
patch("'./certificate-block64-candidate.ts'",JSON.stringify(certificate.replaceAll('\\','/')));
patch('a[2][128*8+lane]','a[2][64*8+lane]');
patch("pair%2?['candidate','original']:['original','candidate']","['original']");
const observer=`
 const stageNames=['skin','transfer','raster','pack'],stageRows=[];let stageQueries=[],activeStage;
 const stageObserver={phase(name){check(stageNames[stageQueries.length]===name,'GPU stage order');if(activeStage)gl.endQuery(ext.TIME_ELAPSED_EXT);const query=gl.createQuery();check(query,'GPU stage allocation');stageQueries.push({name,query});gl.beginQuery(ext.TIME_ELAPSED_EXT,query);activeStage=name;},end(){check(activeStage==='pack','GPU stage incomplete');gl.endQuery(ext.TIME_ELAPSED_EXT);activeStage=undefined;}};
 globalThis.__n08CertificateStages=stageObserver;
`;
patch(' const samples={original:[],candidate:[]};',observer+'\n const samples={original:[],candidate:[]};');
patch('  arena=WebGlSkinner.submitUnpublishedInstancedBatch','  stageQueries=[];stageObserver.phase("skin");arena=WebGlSkinner.submitUnpublishedInstancedBatch');
patch('  const query=gl.createQuery(),enqueueStart=performance.now();gl.beginQuery(ext.TIME_ELAPSED_EXT,query);owner.enqueue(arena.buffer,49152,target);gl.endQuery(ext.TIME_ELAPSED_EXT);',
 '  const enqueueStart=performance.now();stageObserver.phase("transfer");owner.enqueue(arena.buffer,49152,target);stageObserver.end();');
patch("  const deadline=performance.now()+5000;while(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)){check(performance.now()<deadline,'Query timeout');await pause();}\n  check(!gl.getParameter(ext.GPU_DISJOINT_EXT),'Disjoint GPU clock');const gpuMs=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;gl.deleteQuery(query);",
 `  const deadline=performance.now()+5000;while(stageQueries.some(r=>!gl.getQueryParameter(r.query,gl.QUERY_RESULT_AVAILABLE))){check(performance.now()<deadline,'Query timeout');await pause();}
  check(!gl.getParameter(ext.GPU_DISJOINT_EXT),'Disjoint GPU clock');const stages=Object.fromEntries(stageQueries.map(r=>[r.name,gl.getQueryParameter(r.query,gl.QUERY_RESULT)/1e6]));for(const r of stageQueries)gl.deleteQuery(r.query);check(!activeStage&&Object.keys(stages).join()===stageNames.join(),'stage completeness');const gpuMs=Object.values(stages).reduce((a,b)=>a+b,0);if(pair>=0)stageRows.push({pair,stages});`);
patch(' gl.deleteBuffer(arena.buffer);',' delete globalThis.__n08CertificateStages;gl.deleteBuffer(arena.buffer);');
patch('timing:{original:stats(samples.original),candidate:stats(samples.candidate)}','timing:{original:stats(samples.original)},stageRows');
certPatch('   gl.useProgram(this.program);gl.uniform1i','   (globalThis as any).__n08CertificateStages?.phase("raster");gl.useProgram(this.program);gl.uniform1i');
certPatch('gl.drawArrays(gl.TRIANGLES,0,3);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.output);','gl.drawArrays(gl.TRIANGLES,0,3);(globalThis as any).__n08CertificateStages?.phase("pack");gl.bindBuffer(gl.PIXEL_PACK_BUFFER,this.output);');
save('probe.mjs',code);save('skin-output-certificate.ts',cert);save('derivation.json',JSON.stringify({contract,edits},null,2));
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'certificate-stages',setup(b){b.onLoad({filter:/certificate-block64-probe\.mjs$/},a=>({contents:code,loader:'js',resolveDir:dirname(a.path)}));b.onLoad({filter:/skin-output-certificate\.ts$/},a=>({contents:cert,loader:'ts',resolveDir:dirname(a.path)}));}}]});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','certificate-gpu-stages','CURRENT_ORIGINAL_FOUR_GPU_RANGES_DIAGNOSTIC_ONLY',[
 {id:'original-numerics-faults-and30-fourstage-ranges',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));files.push(result);assert(!p.error);
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(p.status,0);
  assert(r.comparisons>=360&&r.invalid>=256&&r.validFallbacks>0);assert.equal(r.controls.length,6);assert(r.foreignStateRestored);
  assert.equal(r.stageRows.length,30);assert.equal(r.actualParts,128);assert.equal(r.actualVertices,49152);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);
  for(const[rowIndex,row]of r.stageRows.entries()){assert.equal(row.pair,rowIndex);assert.deepEqual(Object.keys(row.stages),['skin','transfer','raster','pack']);assert(Object.values(row.stages).every(n=>Number.isFinite(n)&&n>=0));}
  return r;
 }}
],[import.meta.filename,contract,electron,...Object.keys(built.metafile.inputs)],()=>files);
