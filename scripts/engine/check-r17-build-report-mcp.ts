import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
const sourceReportPath='artifacts/engine-functional/R17/P88-02-build-return/run-Q9zVvR/result.json';
const sourceReport=readJson<{hashes:Record<string,string>;artifactHashes:Record<string,string>}>(sourceReportPath);
const observationPath=Object.keys(sourceReport.artifactHashes).find(p=>p.endsWith('observations.json'))!;
assert.equal(hashFile(observationPath),sourceReport.artifactHashes[observationPath]);const seed=dirname(observationPath);
const base=resolve('artifacts/engine-functional/r17-build-report-mcp');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(fixture.sourceHashes))assert.equal(hashFile(join(fixture.root,p)),h);
const roots=['read-exact-boundary','read-boundary-plus-one','read-escaped-utf8'].map(id=>{
  const root=join(out,id);cpSync(fixture.root,root,{recursive:true});
  const from=join(seed,id,'.aigame/local/builds/development.json');assert.equal(hashFile(from),sourceReport.hashes[from]);cpSync(dirname(from),join(root,'.aigame/local/builds'),{recursive:true});return{id,root};
});
const deps=await build({entryPoints:[process.argv[1]!,'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const artifacts:string[]=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-build-report-mcp','ACTUAL_SOURCE_STDIO_REPORT_READ',roots.map(f=>({id:f.id,run(){
  const fingerprint=workspaceFingerprint(f.root),reportPath=join(f.root,'.aigame/local/builds/development.json'),reportHash=hashFile(reportPath);
  const request={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'build.read_report',arguments:{profile:'development'}}};
  const args=[resolve('studio/server/engine-mcp-server.ts'),'--project',f.root];
  const child=spawnSync(process.execPath,args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024,env:{...process.env,AIGAME_STUDIO_KERNEL_CLI:resolve('target/debug/kernelctl.exe'),AIGAME_STUDIO_ASSET_BROKER_URL:'',AIGAME_STUDIO_ASSET_BROKER_TOKEN:''},input:JSON.stringify(request)+'\n'});
  for(const[suffix,value]of [['stdout',child.stdout],['stderr',child.stderr],['process.json',JSON.stringify({command:process.execPath,args,pid:child.pid,exit:child.status,signal:child.signal,error:child.error?.message,request})]]){const p=join(out,f.id+'-'+suffix);writeFileSync(p,value??'');artifacts.push(p);}
  assert.equal(child.status,0,child.stderr);assert.equal(workspaceFingerprint(f.root),fingerprint);assert.equal(hashFile(reportPath),reportHash);
  const replies=child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));assert.equal(replies.length,1);const result=replies[0].result;
  assert.equal(result.isError,f.id!=='read-exact-boundary');
  if(result.isError){assert.equal(result.structuredContent.code,'BUILD_REPORT_BUDGET_EXCEEDED');assert.equal(result.structuredContent.details.maxReturnedBytes,262144);assert.equal(result.structuredContent.details.operation,'build.read_report');}
  else{assert.deepEqual(result.structuredContent,readJson(reportPath));assert.equal(Buffer.byteLength(JSON.stringify(result.structuredContent)),262144);}
  return{replyCount:1,payloadBytes:Buffer.byteLength(JSON.stringify(result.structuredContent)),wireBytes:Buffer.byteLength(child.stdout),reportBytesPreserved:true,sourceWrites:0};
}})),[process.argv[1]!,sourceReportPath,fixturePath,...Object.keys(deps.metafile!.inputs),...roots.flatMap(f=>[...Object.keys(fixture.sourceHashes).map(p=>join(f.root,p)),join(f.root,'.aigame/local/builds/development.json')])],()=>artifacts);
