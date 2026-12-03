import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const candidatePath=resolve('artifacts/engine-product/N08/static-leaf-pool-candidate-r34nepjn/candidate.json'),candidate=JSON.parse(readFileSync(candidatePath,'utf8'));
assert.equal(hashFile(candidate.source),candidate.sourceSha256);assert.equal(hashFile(candidate.candidate),candidate.candidateSha256);assert.equal(hashFile(candidate.helper),candidate.helperSha256);
const source=resolve('scripts/engine-product/check-receiver-unique-graph-census.mjs'),out=mkdtempSync(resolve('artifacts/engine-product/N08/static-leaf-census-')),artifacts=[];
await runEngineGate('N08','engine-product-development/1','static-leaf-census','ACTUAL_PORT_CANONICAL_VALUES_AND_UNIQUE_GRAPH_NOT_PERFORMANCE',[
 {id:'two720tick-121canonical-payloads-and-120actual-port-graphs',async run(){
  const results=[];
  for(const label of ['original','candidate']){
   let code=readFileSync(source,'utf8');const edits=[];const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});};
   code="import {createHash} from 'node:crypto';\n"+code;
   replace("const executable=resolve('target/release/game-runtime.exe')", "const player=Object.keys(p.artifactHashes).find(path=>path.endsWith('ai-game-player.exe'));assert(player);assert.equal(hashFile(player),p.artifactHashes[player]);const font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');\nconst executable=resolve('target/release/game-runtime.exe')");
   replace("componentObservation:'presentation-audio2-components/1'});", "componentObservation:'presentation-audio2-components/1',compilerBackend:{imageInspectorExecutable:player,uiFontPath:font}});");
   replace("preparedPath,receipt,executable,...Object.keys(p.projectHashes)", "preparedPath,receipt,executable,player,font,...Object.keys(p.projectHashes)");
   replace("'receiver-unique-graph-census','ACTUAL_WARM_ORDINARY_PORT_DRAWABLE_FIELD_CENSUS_NOT_PERFORMANCE'",JSON.stringify('static-leaf-census-'+label)+",'ISOLATED_CURRENT_PORT_CENSUS_NOT_QUALIFICATION'");
   replace('receivedFields={},receivedRows=[];', 'receivedFields={},receivedRows=[],payloadHashes=[];');
   replace('assert.deepEqual(structuredClone(next),structuredClone(runtime));', "assert.deepEqual(structuredClone(next),structuredClone(runtime));const canonical=structuredClone(next.renderSnapshot.payload);canonical.controller.observation.session='session:canonical-census';payloadHashes.push(createHash('sha256').update(JSON.stringify(canonical)).digest('hex'));");
   replace('const result={warmup:600,', 'const result={payloadHashes,warmup:600,');
   replace('return{file,fields,receivedFields,', 'return{file,payloadHashes,fields,receivedFields,');
   code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(resolve(dirname(source),f).replaceAll('\\','/')));
   const entry=join(out,label+'.mjs'),bundle=join(out,label+'-bundle.mjs');writeFileSync(entry,code);
   const result=await build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',plugins:label==='candidate'?[{name:'isolated-static-leaves',setup(b){b.onLoad({filter:/native-render-projection\.ts$/},args=>resolve(args.path)===resolve(candidate.source)?{contents:readFileSync(candidate.candidate,'utf8'),loader:'ts',resolveDir:dirname(candidate.source)}:undefined);}}]:[]});
   const meta=join(out,label+'-build.json');writeFileSync(meta,JSON.stringify({metafile:result.metafile,source,sourceSha256:hashFile(source),edits,candidate:label==='candidate'?candidate:null}));
   const process=spawnSync(globalThis.process.execPath,[bundle],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});const log=join(out,label+'-process.json');writeFileSync(log,JSON.stringify({status:process.status,error:process.error?.message,stdout:process.stdout,stderr:process.stderr}));artifacts.push(entry,bundle,meta,log);assert(!process.error);assert.equal(process.status,0,process.stderr);
   const match=process.stdout.match(/; ([^\r\n]+)/);assert(match);const gatePath=join(match[1].trim(),'result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);assert.equal(gate.failures.length,0);assert.equal(gate.skips.length,0);const details=gate.cases[0].details;assert(details.portsClosed);results.push({label,gate:gatePath,details});artifacts.push(gatePath,details.file);
  }
  assert.deepEqual(results[0].details.payloadHashes,results[1].details.payloadHashes);assert.equal(results[0].details.payloadHashes.length,121);
  const a=results[0].details.receivedGraphTotals,b=results[1].details.receivedGraphTotals;assert.equal(a.changed,b.changed);
  const record={canonicalFramesEqual:121,normalizedOnly:'payload.controller.observation.session',original:results[0],candidate:results[1],nodeReduction:(a.nodes-b.nodes)/a.nodes,productionChanged:false,decision:b.nodes<a.nodes?'GRAPH_REDUCTION_OBSERVED_REQUIRE_COMPLETE_HANDOFF_COST':'NO_GRAPH_REDUCTION_REJECT',qualification:'NOT_RUN'};
  const path=join(out,'analysis.json');writeFileSync(path,JSON.stringify(record,null,2));artifacts.push(path);return{path,canonicalFramesEqual:121,original:a,candidate:b,nodeReduction:record.nodeReduction,decision:record.decision};
 }},
],[import.meta.filename,source,candidatePath,candidate.source,candidate.candidate,candidate.snapshot,candidate.helper,candidate.contract],()=>artifacts);
