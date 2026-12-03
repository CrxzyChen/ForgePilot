import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson(fixturePath),base=resolve('artifacts/engine-functional/r17-native-scene-source-delivery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'preview-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const executable=resolve('target/debug/ai-game-player.exe'),uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const workerPath='studio/workspace/player-diagnostic-worker.ts';
const workerUrl=new URL('../../'+workerPath,import.meta.url);
const deps=await build({entryPoints:[workerPath],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],fixturePath,'docs/design/R17-NATIVE-SCENE-SOURCE-DELIVERY-v1.json',executable,uiFontPath,process.execPath,...Object.keys(deps.metafile.inputs),...walk('crates/player')]);
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const projects=fixture.presets.map(seed=>{
 const root=join(out,seed.preset+'-project'),scratch=join(out,seed.preset+'-package');mkdirSync(root);mkdirSync(scratch);
 for(const[path,hash]of Object.entries(seed.sourceHashes)){const source=join(seed.root,path);assert.equal(hashFile(source),hash);inputs.add(source);const target=join(root,path);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);}
 return{...seed,root,scratch};
});
const cases=projects.map(project=>({id:project.preset+'/actual-diagnostic-worker-to-offline-player',async run(){
 const messages=[];let worker;
 await new Promise((done,fail)=>{
  worker=new Worker(workerUrl,{workerData:{root:project.root,scratch:project.scratch,executable,uiFontPath}});
  const timer=setTimeout(()=>{void worker.terminate();fail(Error('SOURCE_PREVIEW_WORKER_TIMEOUT'));},60000);
  worker.on('message',message=>messages.push(message));worker.once('error',error=>{clearTimeout(timer);fail(error);});
  worker.once('exit',code=>{clearTimeout(timer);rows.push({preset:project.preset,workerExit:code,messages});flush();if(code!==0)fail(Error('SOURCE_PREVIEW_WORKER_EXIT:'+code));else done();});
 });
 assert.equal(messages.length,1);assert.equal(messages[0].error,undefined);assert.match(messages[0].projectRevision,/^[a-f0-9]{64}$/u);
 const pkg=join(project.scratch,'player.json'),payload=readJson(pkg),path='scenes/main.game.json',scene=readJson(join(project.root,path));
 const entry={selection:null,sceneId:scene.id,path,sourceSha256:hashFile(join(project.root,path))};
 assert.deepEqual(payload.runtime.native.source_index,{format:'native-scene-source-index/1',entries:[entry]});
 assert.equal(existsSync(join(project.scratch,path)),false);assert(Buffer.byteLength(JSON.stringify(payload))<=67108864);
 const request=join(project.scratch,'source-request.json'),output=join(project.scratch,'source-address.json');writeFileSync(request,JSON.stringify({ticks:0,observeSource:'native-scene-source-address/1'})+'\n');
 const child=spawnSync(executable,['--package',pkg,'--observe-runtime',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
 rows.push({preset:project.preset,index:payload.runtime.native.source_index,pkg,request,output,exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});flush();
 assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);
 const observed=readJson(output);assert.equal(observed.tick,0);assert.match(observed.source_address.sourceRevision,/^[a-f0-9]{64}$/u);
 assert.deepEqual(observed.source_address,{format:'native-scene-source-address/1',...entry,sourceRevision:observed.source_address.sourceRevision});
 for(const[file,hash]of Object.entries(project.sourceHashes))assert.equal(hashFile(join(project.root,file)),hash);
 artifacts.push(...walk(project.scratch));return{actualWorker:true,actualPlayer:true,originalSceneNotDelivered:true,sourceUnchanged:true};
}}));
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','native-scene-source-preview','DIAGNOSTIC_PACKAGE_PREPARATION_AND_OFFLINE_ADDRESS_ONLY',cases,[...inputs],()=>artifacts);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,qualification:'NOT_RUN'}));
