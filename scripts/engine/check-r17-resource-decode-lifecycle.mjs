import assert from 'node:assert/strict';
import {prepareWithResourceCost} from '../../studio/runtime-host/native-resource-preparation-cost.ts';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { NativeSessionHost as WorkerHost } from '../../studio/runtime-host/native-session-host.ts';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { admitMcpToolEnvelope } from '../../studio/server/mcp-wire-admission.ts';
import { runtimeToolView } from '../../studio/server/native-runtime-tool-view.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const profilePath='docs/testing/R17-COST-COMMANDS-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture);
const base=resolve('artifacts/engine-functional/r17-resource-decode-lifecycle');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),rows=[],raw=join(out,'observations.json');
const backend={imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],'docs/testing/R17-COST-LIFECYCLE-FIXTURE-CORRECTION-v1.json',profilePath,profile.contract,'docs/design/R17-RESOURCE-DECODE-DELIVERY-v2.json',profile.fixture,process.execPath,'target/debug/game-runtime.exe',backend.imageInspectorExecutable,backend.uiFontPath,...Object.keys(deps.metafile.inputs)]);
const jobs=fixture.presets.map(seed=>{const root=join(out,seed.preset);mkdirSync(root);for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(from);inputs.add(to);}return{root,seed};});
const cacheRoot=join(out,'cache');mkdirSync(cacheRoot);for(const[p,h]of Object.entries(fixture.presets[0].sourceHashes)){const from=join(fixture.presets[0].root,p),to=join(cacheRoot,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(to);}
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');
const cases=jobs.map(({root,seed})=>({id:`${seed.preset}/failed-preparation-recovery-and-close`,async run(){
 const row={preset:seed.preset};rows.push(row);
 const session=await NativeProjectSession.open(root,resolve('target/debug/game-runtime.exe'),{observeResourceCost:true,observeResourceDecode:true,compilerBackend:backend});
 try {
  row.open=session.resourceDecodeCost;assert.equal(row.open.operation,'open');assert.equal(row.open.status,'PREPARED');
  const file=join(root,row.open.compiler.records[0].inputPath),original=readFileSync(file),bad=Buffer.from(original);bad[0]^=1;
  try{writeFileSync(file,bad);await assert.rejects(session.savePersistent({write(){throw Error('Should never commit');}},'cost'),{code:'NATIVE_RESOURCE_HASH_MISMATCH'});row.failed=session.resourceDecodeCost;assert.equal(row.failed.status,'FAILED');assert.equal(row.failed.operation,'save-revision');assert.equal(row.failed.projectRevision,null);assert.equal(row.failed.compiler.records.length,0);}
  finally{writeFileSync(file,original);}
  const storageFailure=Error('Controlled storage rejection');
  await assert.rejects(session.savePersistent({write(slot,version){row.storageBoundary={slot,version};throw storageFailure;}},'cost'),error=>error===storageFailure);
  assert.equal(row.storageBoundary.version,3);
  row.recovered=session.resourceDecodeCost;assert.equal(row.recovered.status,'PREPARED');assert.equal(row.recovered.operation,'save-revision');assert.equal(row.recovered.projectRevision,row.open.projectRevision);
  const copy=session.resourceDecodeCost;copy.scope='mutated';assert.deepEqual(session.resourceDecodeCost,row.recovered);
  await assert.rejects(session.restore({}));row.restore=session.resourceDecodeCost;assert.equal(row.restore.operation,'restore');assert.equal(row.restore.status,'PREPARED');
  for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(root,p)),h);
  row.status='PASS';return{failedPreparationExplicit:true,sourceRestored:true,recoveredPreparationDoesNotClaimSave:true,detached:true,restorePreparation:true};
 }finally{await session.close();assert.equal(session.resourceDecodeCost,undefined);row.closedClears=true;flush();}
}}));
cases.push({id:'owner-replacement-rejects-delayed-resource-read',async run(){
 const root=jobs[0].root,controller=new NativeStudioRuntime(root,resolve('target/debug/game-runtime.exe'),()=>{},()=>{},backend);
 const original=Object.getOwnPropertyDescriptor(WorkerHost.prototype,'resourceDecodeCost').value;let release,observed;
 const hold=new Promise(r=>{release=r;}),ready=new Promise(r=>{observed=r;});
 try{
  await controller.execute('runtime.start',{ticks:1,continuous:false,costObservation:'native-cost-observation/2'});
  WorkerHost.prototype.resourceDecodeCost=async function(){const value=await original.call(this);observed();await hold;return value;};
  const pending=controller.execute('runtime.read_costs',{domain:'resource-decode'});
  const rejected=assert.rejects(pending,{code:'RUNTIME_SESSION_STALE'});
  await ready;await controller.stop();release();await rejected;
  const invalid=[];
  for(const domain of [undefined,{},[],null,'unknown'])await assert.rejects(controller.execute('runtime.read_costs',{domain}),e=>{invalid.push(e.code);return e.code==='NATIVE_COST_DOMAIN';});
  const unavailable=[];
  for(const domain of ['gpu-residency','backend-phases']){const report=await controller.execute('runtime.read_costs',{domain});assert.equal(report.status,'UNAVAILABLE');assert.equal(report.reason,'NOT_IMPLEMENTED');unavailable.push(report);}
  rows.push({id:'stale-read',status:'PASS',boundary:'Real Worker result delayed at host RPC method; stop retires original owner before delivery.',invalid,unavailable});flush();return{staleReadRejected:true,invalidDomains:5,unsupportedDomains:2};
 }finally{release();WorkerHost.prototype.resourceDecodeCost=original;await controller.stop();await NativeSessionHost.shutdownIdleWorkers();}
}});
cases.push({id:'cost-tool-bound-discovery-and-complete-envelope',run(){
 const schema={type:'object',properties:{domain:{enum:['systems']}}};
 const tools=runtimeToolView([{name:'runtime.read_costs',description:'Partial costs.',inputSchema:schema}],true);assert.equal(tools.length,1);assert.deepEqual(tools[0].inputSchema,schema);assert.match(tools[0].description,/No local fallback/);
 const result={content:[{type:'text',text:'x'.repeat(3*1048576+8192)}],structuredContent:{status:'OBSERVED'}};
 assert.throws(()=>admitMcpToolEnvelope('runtime.read_costs',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});
 const row={id:'envelope',status:'PASS',envelopeRejected:true,boundDiscoveryPreserved:true,scope:'Controlled oversized full reply; no real oversized collector workload or live bound GUI claim.'};rows.push(row);flush();return row;
}});
cases.push({id:'same-compiler-cache-does-not-force-decode',run(){let cold,warm;const a=prepareWithResourceCost([cacheRoot,undefined,undefined,backend],'open',r=>{cold=r;},true);const b=prepareWithResourceCost([cacheRoot,undefined,undefined,backend],'open',r=>{warm=r;},true);assert.equal(a,b);assert.equal(cold.decode.compiler.records.length,1);assert.equal(warm.decode.compiler.records.length,0);assert.equal(warm.decode.player.records.length,0);rows.push({id:'cache',status:'PASS',cold:cold.decode,warm:warm.decode});flush();return{sameDefinition:true,coldPcm:1,warmDecodes:0};}});
await runEngineGate('R17','r17-studio-ai-delivery/1','resource-decode-lifecycle','BASELINE',cases,[...inputs],()=>[raw]);
