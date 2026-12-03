import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const candidatePath=resolve('artifacts/engine-product/N08/adjacent-transform-candidate-rzjh9_rp/candidate.json'),candidate=JSON.parse(readFileSync(candidatePath,'utf8'));
assert.equal(hashFile(candidate.source),candidate.sourceSha256);assert.equal(hashFile(candidate.candidate),candidate.candidateSha256);
const source=resolve('scripts/engine-product/check-current-transform-sharing-census.mjs'),out=mkdtempSync(resolve('artifacts/engine-product/N08/adjacent-transform-census-')),artifacts=[];
await runEngineGate('N08','engine-product-development/1','adjacent-transform-census','ISOLATED_REAL_FIXTURE_OUTPUT_AND_ALLOCATION_NOT_PERFORMANCE',[
 {id:'original-and-candidate624ticks-exact24canonical-payloads',async run(){
  const results=[];
  for(const label of ['original','candidate']){
   let code=readFileSync(source,'utf8');const edits=[];const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});};
   code="import {createHash} from 'node:crypto';\n"+code;
   replace("'current-transform-sharing-census','ACTUAL624TICK_ADJACENT_TRANSFORM_CENSUS_NOT_PERFORMANCE'",JSON.stringify('adjacent-transform-'+label)+",'ISOLATED_REAL_FIXTURE_CENSUS_NOT_QUALIFICATION'");
   replace('encoder=new NativeRenderEncoder(),fields=new NativeWorkerRenderFieldEncoder(),samples=[];', 'encoder=new NativeRenderEncoder(),fields=new NativeWorkerRenderFieldEncoder(),samples=[],payloadHashes=[];');
   replace('    if(tick>600){', "    if(tick>600){const canonical=structuredClone(next);canonical.controller.observation.session='session:canonical-census';payloadHashes.push(createHash('sha256').update(JSON.stringify(canonical)).digest('hex'));");
   replace('samples,closed}', 'samples,closed,payloadHashes}');
   replace('actors:32,closed,first:', 'actors:32,closed,payloadHashes,first:');
   code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(resolve(dirname(source),f).replaceAll('\\','/')));
   const entry=join(out,label+'.mjs'),bundle=join(out,label+'-bundle.mjs');writeFileSync(entry,code);
   const result=await build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',plugins:label==='candidate'?[{name:'isolated-adjacent-transform',setup(b){b.onLoad({filter:/native-render-projection\.ts$/},args=>{if(resolve(args.path)!==resolve(candidate.source))return;return{contents:readFileSync(candidate.candidate,'utf8'),loader:'ts',resolveDir:dirname(candidate.source)};});}}]:[]});
   const meta=join(out,label+'-build.json');writeFileSync(meta,JSON.stringify({metafile:result.metafile,source,sourceSha256:hashFile(source),edits,candidate:label==='candidate'?candidate:null}));
   const process=spawnSync(globalThis.process.execPath,[bundle],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});const log=join(out,label+'-process.json');writeFileSync(log,JSON.stringify({status:process.status,error:process.error?.message,stdout:process.stdout,stderr:process.stderr}));artifacts.push(entry,bundle,meta,log);assert(!process.error);assert.equal(process.status,0,process.stderr);
   const match=process.stdout.match(/; ([^\r\n]+)/);assert(match);const gatePath=join(match[1].trim(),'result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);assert.equal(gate.failures.length,0);assert.equal(gate.skips.length,0);const details=gate.cases[0].details;assert(details.closed);results.push({label,gate:gatePath,details});artifacts.push(gatePath,details.path);
  }
  assert.deepEqual(results[0].details.payloadHashes,results[1].details.payloadHashes);assert.equal(results[0].details.payloadHashes.length,24);
  const a=JSON.parse(readFileSync(results[0].details.path,'utf8')),b=JSON.parse(readFileSync(results[1].details.path,'utf8'));
  for(let i=0;i<24;i++){assert.equal(a.samples[i].changed,b.samples[i].changed);assert.equal(a.samples[i].adjacentEqualWorldAndTransform,b.samples[i].adjacentEqualWorldAndTransform);assert(b.samples[i].objectNodes<a.samples[i].objectNodes);}
  return{canonicalFramesEqual:24,normalizedOnly:'payload.controller.observation.session',original:results[0],candidate:results[1],productionChanged:false,qualification:'NOT_RUN'};
 }},
],[import.meta.filename,source,candidatePath,candidate.source,candidate.candidate,candidate.snapshot,candidate.contract],()=>artifacts);
