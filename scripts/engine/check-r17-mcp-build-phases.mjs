import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {engineMcpLaunch} from '../../studio/electron/engine-mcp-launch.ts';
import {selectMcpBuildCost,withMcpBuildCost} from '../../studio/server/mcp-build-cost.ts';
import {mcpJsonResult} from '../../studio/server/mcp-review-page.ts';
import {mcpErrorResult} from '../../studio/server/mcp-error-result.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath='docs/testing/R17-MCP-BUILD-PHASES-v1.json',profile=readJson(profilePath),preparedPath=process.argv[2];assert(preparedPath);
const prepared=readJson(preparedPath),fixture=readJson(profile.fixture),delivery={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const[p,h]of Object.entries(delivery))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-mcp-build-phases'),out=mkdtempSync(join(base,'run-')),rows=[],artifacts=[],raw=join(out,'observations.json');artifacts.push(raw);
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],profilePath,profile.contract,profile.fixture,preparedPath,process.execPath,...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
const selector={costObservation:'workspace-command-cost/2'};
function assertCost(result,command,state){const s=result._meta?.['ai-game/build-cost'];assert(s);assert.equal(s.command,command);assert.equal(s.format,'workspace-command-cost/2');assert.equal(s.state,state);assert.equal(s.complete,true);assert.equal(s.droppedRecords,0);assert(Buffer.byteLength(JSON.stringify(s))<=65536);for(const[i,r]of s.records.entries()){assert.equal(r.id,i);assert(Number.isFinite(r.startMs)&&Number.isFinite(r.endMs));assert.equal(r.durationMs,r.endMs-r.startMs);assert(r.durationMs>=0);if(i){assert(Number.isInteger(r.parentId)&&r.parentId<i&&r.parentId>=0);const p=s.records[r.parentId];assert(r.startMs>=p.startMs&&r.endMs<=p.endMs);}else{assert.equal(r.parentId,null);assert.equal(r.phase,'command');assert.equal(r.status,state);}}return s;}
const cases=[{id:'selection-default-error-concurrency-and-envelope',async run(){
 const value=mcpJsonResult({kept:true});assert.equal(withMcpBuildCost(value),value);assert.equal(selectMcpBuildCost('build.windows',{profile:'development'}),undefined);
 for(const input of [{...selector}, {...selector,profile:['development']}, {...selector,profile:'development',extra:1}, {profile:'development',costObservation:null}, {profile:'development',costObservation:'wrong'}])assert.throws(()=>selectMcpBuildCost('build.windows',input),{code:'BUILD_COST_SELECTION_INVALID'});
 const a=selectMcpBuildCost('build.windows',{profile:'development',...selector}),b=selectMcpBuildCost('build.read_report',{profile:'release',...selector});let resume;const hold=new Promise(r=>{resume=r;}),error=new Error('exact original');const pending=a.run('build.windows',async()=>{await hold;return value;});await assert.rejects(b.run('build.read_report',()=>{throw error;}),e=>e===error);resume();assert.equal(await pending,value);
 const ok=withMcpBuildCost(value,a),bad=withMcpBuildCost(mcpJsonResult(mcpErrorResult(error),true),b);assert.equal(ok.structuredContent,value.structuredContent);assertCost(ok,'build.windows','SUCCEEDED');assertCost(bad,'build.read_report','FAILED');assert.equal(bad.structuredContent.message,'exact original');assert.equal(value._meta,undefined);
 const admitted=admitMcpToolEnvelope('build.windows',1,ok);assert(admitted.result._meta);assert.throws(()=>admitMcpToolEnvelope('build.windows',1,{...ok,_meta:{'ai-game/build-cost':{huge:'x'.repeat(800000)}}}),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});
 rows.push({id:'unit',defaultUnchanged:true,concurrent:[ok,bad],invalidSelections:5,envelopeOverflowRejected:true});flush();
}}];
for(const seed of fixture.presets)for(const entry of profile.entries){
 for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);inputs.add(join(seed.root,p));}
 cases.push({id:seed.preset+'/'+entry,async run(){
  const root=join(out,seed.preset,entry,'project');mkdirSync(root,{recursive:true});for(const p of Object.keys(seed.sourceHashes)){const dst=join(root,p);mkdirSync(dirname(dst),{recursive:true});copyFileSync(join(seed.root,p),dst);}
  const sources=()=>Object.fromEntries(r17SourceFiles(root).filter(p=>!relative(root,p).replaceAll('\\','/').startsWith('out/')).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),original=sources();
  const outputFiles=()=>Object.fromEntries(['out','.aigame/local/builds'].flatMap(local=>{const dir=join(root,local);return existsSync(dir)?readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const p=join(e.parentPath,e.name);return[relative(root,p),hashFile(p)];}):[];}));
  const launch=entry==='packaged-mcp'?engineMcpLaunch(prepared.applicationRoot,prepared.runtimeExecutable,'',null):{command:process.execPath,args:[resolve('studio/server/engine-mcp-server.ts'),'--project',root],env:{}};
  const child=spawnSync(launch.command,launch.args,{cwd:root,env:{...process.env,...launch.env,NODE_OPTIONS:'',NODE_PATH:'',AIGAME_STUDIO_THREAD_BINDING:'',AIGAME_STUDIO_ASSET_BROKER_URL:'',AIGAME_STUDIO_ASSET_BROKER_TOKEN:''},input:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n',encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
  const listPath=join(out,seed.preset+'-'+entry+'-discovery.json');writeFileSync(listPath,JSON.stringify({command:launch.command,args:launch.args,pid:child.pid,exit:child.status,stdout:child.stdout,stderr:child.stderr},null,2));artifacts.push(listPath);assert.equal(child.status,0,child.stderr);const list=JSON.parse(child.stdout.trim());for(const name of ['build.windows','build.read_report'])assert.deepEqual(list.result.tools.find(t=>t.name===name).inputSchema.properties.costObservation,{enum:['workspace-command-cost/2']});
  const transcript=join(out,seed.preset+'-'+entry+'-wire.jsonl'),client=measurementClient(root,transcript,entry,prepared,profile,join(out,'compute',seed.preset,entry));artifacts.push(transcript,transcript+'-launch.json');const row={preset:seed.preset,entry,root,calls:[]};rows.push(row);flush();
  async function call(name,args){const wire=await client.call(name,args);const result=wire.reply.result;assert.deepEqual(JSON.parse(result.content[0].text),result.structuredContent);row.calls.push({name,args,bytes:wire.bytes,ms:wire.ms,reply:wire.reply});flush();return result;}
  try{
   for(const buildProfile of profile.profiles){
    const reports=[];
    for(const observed of [false,true]){
     const result=await call('build.windows',{profile:buildProfile,...(observed?selector:{})});assert.equal(result.isError,false);const report=result.structuredContent;assert.equal(report.ok,true);assert.equal(hashFile(report.zipPath),report.zipSha256);const archiveEvidence=join(out,seed.preset+'-'+entry+'-'+buildProfile+'-'+String(observed)+'.zip');copyFileSync(report.zipPath,archiveEvidence);artifacts.push(archiveEvidence);row.calls.at(-1).archiveEvidence=archiveEvidence;assert.equal(hashFile(archiveEvidence),report.zipSha256);for(const[p,h]of Object.entries(report.files))assert.equal(hashFile(join(report.outputDirectory,p)),h);assert.deepEqual(readJson(join(root,'.aigame/local/builds',buildProfile+'.json')),report);assert.deepEqual(sources(),original);assert.equal(report.costObservation,undefined);if(observed){const s=assertCost(result,'build.windows','SUCCEEDED');for(const name of ['build-native-prepare','build-archive','build-report-write'])assert(s.records.some(r=>r.phase===name));}else assert.equal(result._meta,undefined);reports.push(report);
     const read=await call('build.read_report',{profile:buildProfile,...selector});assert.equal(read.isError,false);assert.deepEqual(read.structuredContent,report);const s=assertCost(read,'build.read_report','SUCCEEDED');assert(s.records.some(r=>r.phase==='build-report-read'));assert(!s.records.some(r=>r.phase==='build-archive'));
    }
    assert.deepEqual(reports[0].files,reports[1].files);assert.equal(reports[0].reproducibleCoreHash,reports[1].reproducibleCoreHash);
   }
   const beforeOutput=outputFiles();for(const args of [{profile:'development',costObservation:'wrong'},{profile:['development'],...selector},{profile:'development',...selector,extra:1},{...selector},{profile:'development',costObservation:null}]){const result=await call('build.windows',args);assert.equal(result.isError,true);assert.equal(result.structuredContent.code,'BUILD_COST_SELECTION_INVALID');assert.equal(result.structuredContent.details.operationStatus,'NOT_DISPATCHED');assert.equal(result._meta,undefined);assert.deepEqual(outputFiles(),beforeOutput);assert.deepEqual(sources(),original);}
   const path=join(root,'build/windows.development.json'),old=readFileSync(path);writeFileSync(path,'{');try{const normal=await call('build.windows',{profile:'development'}),observed=await call('build.windows',{profile:'development',...selector});assert.equal(normal.isError,true);assert.equal(observed.isError,true);assert.deepEqual(normal.structuredContent,observed.structuredContent);assert.equal(normal.structuredContent.code,'BUILD_CONFIG_INVALID');assert.equal(normal._meta,undefined);const s=assertCost(observed,'build.windows','FAILED');assert(s.records.some(r=>r.phase==='build-config-read'&&r.status==='FAILED'));assert.deepEqual(outputFiles(),beforeOutput);}finally{writeFileSync(path,old);}assert.deepEqual(sources(),original);
   const final=await call('build.read_report',{profile:'development'});assert.equal(final.isError,false);assert.equal(final._meta,undefined);row.sourceRestored=true;row.outputUnchangedOnFailure=true;row.status='PASS';flush();return{builds:4,observedReads:4,invalidSelections:5,configFailures:2,defaultReadAfterFailure:true};
  }finally{await client.close();flush();}
 }});
}
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','mcp-build-phases','SOURCE_AND_PRIVATE_ORDINARY_PACKAGED_MCP',cases,[...inputs],()=>artifacts);console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));
