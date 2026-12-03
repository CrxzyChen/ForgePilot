import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {engineMcpLaunch} from '../../studio/electron/engine-mcp-launch.ts';
import {readJson,hashFile,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2],prepared=readJson(preparedPath);for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const source='artifacts/engine-functional/r17-player-decode-stdio/run-h6c1chnw/result.json',root=readJson(source).cases[0].root;
const base=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v9');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'discovery-')),artifacts=[];
const dep=await build({entryPoints:['studio/server/engine-mcp-server.ts',process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','upload-tool-discovery','BASELINE',['source','packaged'].map(mode=>({id:mode,async run(){
 const launch=mode==='packaged'?engineMcpLaunch(prepared.applicationRoot,prepared.runtimeExecutable,'',null):{command:process.execPath,args:[resolve('studio/server/engine-mcp-server.ts'),'--project',root],env:{}};
 const child=spawn(launch.command,launch.args,{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,...launch.env,NODE_OPTIONS:'',NODE_PATH:'',AIGAME_STUDIO_THREAD_BINDING:'',AIGAME_STUDIO_ASSET_BROKER_URL:'',AIGAME_STUDIO_ASSET_BROKER_TOKEN:'',AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,mode+'-compute')}});
 let stderr='',total=0;child.stderr.on('data',b=>stderr=(stderr+b).slice(-65536));const terminal=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));let response;
 const lines=createInterface({input:child.stdout});
 try {response=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('tools/list timeout')),20000);child.once('error',e=>{clearTimeout(timer);reject(e);});lines.on('line',line=>{try{total+=Buffer.byteLength(line)+1;assert(total<=8*1024*1024);const r=JSON.parse(line);if(r.id===1){clearTimeout(timer);resolve(r);}}catch(e){clearTimeout(timer);reject(e);}});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})+'\n');});
 } finally {child.stdin.end();const timer=setTimeout(()=>child.kill(),5000);const exit=await terminal;clearTimeout(timer);lines.close();const log=join(out,mode+'.json');writeFileSync(log,JSON.stringify({response,exit,stderr},null,2));artifacts.push(log);assert.equal(exit.code,0);}
 assert(!response.error);const selected=Object.fromEntries(response.result.tools.filter(t=>t.name.startsWith('player.diagnostics.')).map(t=>[t.name,t]));
 assert.equal(selected['player.diagnostics.start'].inputSchema.properties.version.enum.at(-1),'native-player-diagnostic-session/9');
 assert(selected['player.diagnostics.renderer'].description.startsWith('Versions 3-9:'));
 assert(selected['player.diagnostics.renderer'].description.includes('Versions 8/9 additionally reports persistent frame-target logical payload separately'));
 assert(selected['player.diagnostics.controller-gpu'].description.startsWith('Versions 7/8/9:'));
 assert(selected['player.diagnostics.gpu'].description.startsWith('Versions 4-9:'));
 assert(selected['player.diagnostics.audio'].description.startsWith('Versions 2-9:'));
 assert.equal(selected['player.diagnostics.uploads'].inputSchema.additionalProperties,false);assert.deepEqual(selected['player.diagnostics.uploads'].inputSchema.required,['sessionId']);assert(selected['player.diagnostics.uploads'].description.startsWith('Version 9 only:'));assert(selected['player.diagnostics.uploads'].description.includes('not causal proof'));
 return{playerTools:Object.keys(selected).length,descriptions:Object.fromEntries(Object.entries(selected).map(([k,v])=>[k,v.description]))};
}})),[process.argv[1],preparedPath,source,...Object.keys(prepared.hashes),...Object.keys(dep.metafile.inputs)],()=>artifacts);
