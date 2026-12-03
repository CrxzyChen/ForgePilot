/** Exercise the actual certificate through the unchanged production lifecycle probe. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-uniform-test-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const original=resolve('scripts/engine-product/certificate-copy-integration-probe.mjs');
let code=readFileSync(original,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace(' const owned=new Set()',` const queried=new Map();let queries=0,missing=null;const getUniform=gl.getUniformLocation.bind(gl);
 gl.getUniformLocation=(program,name)=>{if(missing===name)return null;let names=queried.get(program);if(!names){names=new Set();queried.set(program,names);}check(!names.has(name),'Repeated uniform lookup within program lifetime: '+name);names.add(name);queries++;return getUniform(program,name);};
 const owned=new Set()`);
replace(' const vertices=new Uint8Array',` for(const name of ['sourceBits','ranges']){missing=name;let error;try{error=reject(()=>new SkinOutputCertificate(gl));}finally{missing=null;}check(error.includes('SUMMARY_UNIFORM'),'Missing uniform not rejected');check(!owned.size&&!actual(),'Missing uniform leaked resources');faults.push({type:'missing-uniform',name,error});}
 const vertices=new Uint8Array`);
replace(" return{status:'PASS',cases,", " check(queries>4,'No real linked programs exercised');return{status:'PASS',uniformQueries:queries,programsQueried:queried.size,warmDuplicateQueries:0,cases,");
code=code.replace(/from (["'])([^"']+)\1/g,(_m,_q,p)=>'from '+JSON.stringify(resolve('scripts/engine-product',p)));
const probe=save('probe.mjs',code);save('derivation.json',JSON.stringify({original,edits},null,2));
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[probe],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','certificate-uniform','CURRENT_PRODUCTION_CACHED_UNIFORMS_AND_ORIGINAL_LIFECYCLE',[{id:'warm-uniform-reuse-missing-location-cleanup-and-original-cases',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);assert.equal(r.faults.length,r.allocationPattern.length+4);assert.equal(r.cases.length,10);assert.equal(r.warmDuplicateQueries,0);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);return r;}}],[import.meta.filename,original,resolve('docs/development/contracts/N08-CERTIFICATE-UNIFORM.json'),...Object.keys(built.metafile.inputs)],()=>files);
