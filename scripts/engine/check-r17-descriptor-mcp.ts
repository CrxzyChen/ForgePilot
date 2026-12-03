import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
const baselinePath='artifacts/engine-functional/R17/P88-02-descriptor-return/run-0JDpCt/result.json';
const baseline=readJson<{hashes:Record<string,string>}>(baselinePath);
const seed='artifacts/engine-functional/r17-descriptor-return/run-s18PZX';
for(const[path,hash]of Object.entries(baseline.hashes))if(path.includes('run-s18PZX'))assert.equal(hashFile(path),hash);
const base=resolve('artifacts/engine-functional/r17-descriptor-mcp');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const fixtures=['component-exact-boundary','component-boundary-plus-one','component-escaped-utf8-aggregate'].map(id=>{const root=join(out,id);cpSync(join(seed,id),root,{recursive:true});return{id,root};});
const artifacts:string[]=[];
const deps=await build({entryPoints:['studio/server/engine-mcp-server.ts',process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-descriptor-mcp','ACTUAL_SOURCE_STDIO_TRANSPORT',fixtures.map(f=>({id:f.id,run(){
  const requests=['component.types','runtime.sdk.describe'].map((name,i)=>({jsonrpc:'2.0',id:i+1,method:'tools/call',params:{name,arguments:{}}}));
  const fingerprint=workspaceFingerprint(f.root);
  const child=spawnSync(process.execPath,[resolve('studio/server/engine-mcp-server.ts'),'--project',f.root],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:8*1024*1024,env:{...process.env,AIGAME_STUDIO_KERNEL_CLI:resolve('target/debug/kernelctl.exe'),AIGAME_STUDIO_ASSET_BROKER_URL:'',AIGAME_STUDIO_ASSET_BROKER_TOKEN:''},input:requests.map(r=>JSON.stringify(r)).join('\n')+'\n'});
  for(const[suffix,value]of [['stdout',child.stdout],['stderr',child.stderr],['process.json',JSON.stringify({pid:child.pid,status:child.status,signal:child.signal,error:child.error?.message,executable:process.execPath,node:process.version,requests})]]){const path=join(out,f.id+'-'+suffix);writeFileSync(path,value??'');artifacts.push(path);}
  assert.equal(child.status,0,child.stderr);assert.equal(workspaceFingerprint(f.root),fingerprint);
  const replies=child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));
  const component=replies.find(r=>r.id===1)?.result,sdk=replies.find(r=>r.id===2)?.result;
  assert(component&&sdk);assert.equal(sdk.isError,false);assert.equal(sdk.structuredContent.state,'selection-checked');
  assert.equal(component.isError,f.id!=='component-exact-boundary');
  if(component.isError){assert.equal(component.structuredContent.code,'DESCRIPTOR_RETURN_BUDGET_EXCEEDED');assert.equal(component.structuredContent.details.maxReturnedBytes,1048576);assert.equal(component.structuredContent.details.operation,'component.types');}
  else assert.equal(Buffer.byteLength(JSON.stringify(component.structuredContent)),1048576);
  return{actualReplies:replies.length,payloadBytes:Buffer.byteLength(JSON.stringify(component.structuredContent)),wireBytes:Buffer.byteLength(child.stdout),sourceWrites:0,installedDistribution:false};
}})),[process.argv[1]!,baselinePath,...Object.keys(deps.metafile!.inputs),...fixtures.map(f=>join(f.root,'capabilities/components.json'))],()=>artifacts);
