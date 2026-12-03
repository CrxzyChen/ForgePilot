import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(fixture.sourceHashes))assert.equal(hashFile(join(fixture.root,p)),h);
const base=resolve('artifacts/engine-functional/r17-test-report-mcp');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const fixtures=[{id:'small-complete',path:'tests/neutral.json',section:'all',rejected:false},{id:'summary-identity',path:'x'.repeat(2097152),section:'summary',rejected:true},{id:'page-identity',path:'x'.repeat(2097152),section:'snapshots',rejected:true}].map(spec=>{
  const root=join(out,spec.id);cpSync(fixture.root,root,{recursive:true});
  const report=persistRuntimeTestReport(root,spec.path,{status:'passed',tick:1,snapshots:[{tick:1,scene:{objects:[]}}],diagnostics:[]});return{...spec,root,...report};
});
const deps=await build({entryPoints:[process.argv[1]!,'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});const artifacts:string[]=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-test-report-mcp','ACTUAL_DURABLE_REPORT_SOURCE_STDIO',fixtures.map(f=>({id:f.id,run(){
  const before=workspaceFingerprint(f.root),hash=hashFile(f.reportPath);
  const request={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'test.result',arguments:{id:f.testRunId,section:f.section}}};
  const args=[resolve('studio/server/engine-mcp-server.ts'),'--project',f.root];
  const child=spawnSync(process.execPath,args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:5*1024*1024,env:{...process.env,AIGAME_STUDIO_KERNEL_CLI:resolve('target/debug/kernelctl.exe'),AIGAME_STUDIO_ASSET_BROKER_URL:'',AIGAME_STUDIO_ASSET_BROKER_TOKEN:''},input:JSON.stringify(request)+'\n'});
  for(const[suffix,value]of [['stdout',child.stdout],['stderr',child.stderr],['process.json',JSON.stringify({command:process.execPath,args,pid:child.pid,exit:child.status,signal:child.signal,error:child.error?.message,request})]]){const p=join(out,f.id+'-'+suffix);writeFileSync(p,value??'');artifacts.push(p);}
  assert.equal(child.status,0,child.stderr);assert.equal(workspaceFingerprint(f.root),before);assert.equal(hashFile(f.reportPath),hash);
  const replies=child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));assert.equal(replies.length,1);const result=replies[0].result;assert.equal(result.isError,f.rejected);
  if(f.rejected){assert.equal(result.structuredContent.code,'TEST_RESULT_RESPONSE_LIMIT');assert.equal(result.structuredContent.details.maxReturnedBytes,2097152);}else assert.deepEqual(result.structuredContent,JSON.parse(f.report));
  return{replies:1,payloadBytes:Buffer.byteLength(JSON.stringify(result.structuredContent)),durableReportUnchanged:true,sourceWrites:0,testExecution:'NOT_RUN_STORED_DTO_FIXTURE_ONLY'};
}})),[process.argv[1]!,fixturePath,'docs/design/R17-TRACE-RETURN-CONTRACT-v2.json',...Object.keys(deps.metafile!.inputs),...fixtures.flatMap(f=>[f.reportPath,...Object.keys(fixture.sourceHashes).map(p=>join(f.root,p))])],()=>artifacts);
