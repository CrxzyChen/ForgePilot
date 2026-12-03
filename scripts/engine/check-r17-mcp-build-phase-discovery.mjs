import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
const contract='docs/design/R17-MCP-BUILD-PHASES-v1.json',fixture='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const base=resolve('artifacts/engine-functional/r17-mcp-build-phases');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'discovery-')),raw=join(out,'process.json');
const deps=await build({entryPoints:['studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','mcp-build-phase-discovery','BASELINE',[{id:'source-tools-list-build-cost-selection',run(){
 const root=readJson(fixture).presets[0].root,args=[resolve('studio/server/engine-mcp-server.ts'),'--project',root];
 const request={jsonrpc:'2.0',id:1,method:'tools/list'},child=spawnSync(process.execPath,args,{input:JSON.stringify(request)+'\n',encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
 writeFileSync(raw,JSON.stringify({args,request,pid:child.pid,exit:child.status,stdout:child.stdout,stderr:child.stderr},null,2));assert.equal(child.status,0,child.stderr);
 const reply=JSON.parse(child.stdout.trim());for(const name of readJson(contract).tools){const tool=reply.result.tools.find(t=>t.name===name);assert.deepEqual(tool.inputSchema.properties.costObservation,{enum:['workspace-command-cost/2']});assert(tool.description.includes('_meta'));}
}}],[process.argv[1],contract,fixture,process.execPath,...Object.keys(deps.metafile.inputs)],()=>[raw]);console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw}));
