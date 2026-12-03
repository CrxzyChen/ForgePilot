import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h);
const base=resolve('artifacts/engine-functional/r17-native-trace-mcp');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),root=join(out,'project');cpSync(seed.root,root,{recursive:true});
const player=resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe');
const deps=await build({entryPoints:[process.argv[1]!,'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});const rows:unknown[]=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-native-trace-mcp','ACTUAL_NATIVE_SESSION_SOURCE_STDIO',[
  {id:'normal-native-trace-read-does-not-advance',async run(){
    const beforeSource=workspaceFingerprint(root);
    const client=nativeMcpClient(root,undefined,process.execPath,{command:process.execPath,args:[resolve('studio/server/engine-mcp-server.ts'),'--project',root],env:{AIGAME_STUDIO_GAME_RUNTIME:player,AIGAME_STUDIO_UI_FONT:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
    try{
      const start=await client.call<Record<string,unknown>>('runtime.run',{ticks:1,continuous:false});rows.push({operation:'runtime.run',value:start});
      const before=await client.call<Record<string,unknown>>('runtime.read_state',{});
      const trace=await client.call<Record<string,unknown>>('runtime.read_trace',{});rows.push({operation:'runtime.read_trace',value:trace});
      assert.match(String(trace.traceId),/^trace:[a-f0-9]{64}$/);assert.equal(trace.tick,1);assert.equal(trace.sessionId,before.sessionId);assert.equal(trace.generation,before.generation);assert.equal((trace.observation as {tick:number}).tick,1);assert.equal(typeof trace.hostPid,'number');
      const summary=await client.call<Record<string,unknown>>('runtime.read_trace',{section:'summary',expectedTraceId:trace.traceId});rows.push({operation:'runtime.read_trace/summary',value:summary});assert.equal(summary.view,'summary');assert.equal(summary.traceId,trace.traceId);
      const after=await client.call<Record<string,unknown>>('runtime.read_state',{});assert.equal(after.tick,before.tick);assert.equal(after.sessionId,before.sessionId);assert.equal(after.generation,before.generation);assert.equal(workspaceFingerprint(root),beforeSource);
      const bytes=Buffer.byteLength(JSON.stringify(trace));assert(bytes<=1048576);assert(Buffer.byteLength(JSON.stringify(summary))<=1048576);
      return{tick:1,reads:2,hostPid:trace.hostPid,traceBytes:bytes,sessionUnchanged:true,sourceWrites:0};
    }finally{try{await client.call('runtime.stop',{});}finally{await client.close();}}
  }},
],[process.argv[1]!,fixturePath,player,'target/debug/game-runtime.exe','target/debug/kernelctl.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf','node_modules/typescript/lib/typescript.js','docs/design/R17-TRACE-RETURN-CONTRACT-v2.json',...Object.keys(deps.metafile!.inputs),...Object.keys(seed.sourceHashes).map(p=>join(root,p))],()=>{const path=join(out,'observations.json');writeFileSync(path,JSON.stringify(rows,null,2));return[path];});
