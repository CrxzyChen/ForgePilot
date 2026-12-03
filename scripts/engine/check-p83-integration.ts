import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {describeRuntimeSdk} from '../../studio/capabilities/game-sdk-description.ts';
import {componentRuntimeSupport,inspectGameRuntimeSelection} from '../../studio/capabilities/runtime-support.ts';
import {handleRuntimeBrokerRequest} from '../../studio/electron/runtime-broker-http.ts';
import {nativeMcpClient} from '../r10/native-mcp-client.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-integration',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-integration/run-')),
 runtime=resolve('target/debug/game-runtime.exe'),player=resolve('target/debug/ai-game-player.exe'),kernel=resolve('target/debug/kernelctl.exe'),files:string[]=[];
function walk(dir:string){return readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));}
function raw(name:string,value:unknown){const p=join(output,name+'.json');writeFileSync(p,JSON.stringify(value,null,2)+'\n');files.push(p);return p;}
const fixture=createControllerAttachmentProjectFixture(output),snapshots:RuntimeRenderSnapshot[]=[];
const keys=Array.from({length:32},(_,i)=>['instance:controller','instance:deformation','instance:root'].map(component=>({object:'actor:'+i,component}))).flat();
const deps=await build({entryPoints:['scripts/engine/check-p83-integration.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outdir:'unused-p83-deps',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','P83-01','INTEGRATION',[
 {id:'P83-01-C1',async run(){
  const path=join(fixture.root,'scripts/runtime.json'),original=readFileSync(path,'utf8'),rows=[];
  try{for(const version of [1,2,3]){
   const animation=version===3?fixture.manifest.animation:version===2?{version:'native-scene-animation/2',source:fixture.manifest.animation.source,skins:fixture.manifest.animation.skins}:{version:'native-scene-animation/1',source:fixture.manifest.animation.source};
   writeFileSync(path,JSON.stringify({...fixture.manifest,animation}));
   assert.equal(inspectGameRuntimeSelection(fixture.root).animation,'native-scene-animation/'+version);
   const d=describeRuntimeSdk(fixture.root);assert.equal(d.state,'selection-checked');assert.equal(d.sdkVersion,'game-sdk/2');assert.equal(d.qualification,'NOT_EVALUATED');
   for(const op of ['ctx.readAnimation','ctx.controlAnimation'])assert.equal(d.operations.find(o=>o.name===op)!.state,'available');
   assert.equal(componentRuntimeSupport(fixture.root)('animation:deformation-parameters').state,version===3?'available':'not-selected');rows.push({version,description:d});
  }}finally{writeFileSync(path,original);}raw('selection-descriptions',rows);
  const observations:unknown[]=[];
  for(const mode of ['direct','worker'] as const){
   const host=mode==='direct'?await NativeProjectSession.open(fixture.root,runtime,{render:true}):await NativeSessionHost.open(fixture.root,runtime,{render:true});
   try{if(mode==='worker')snapshots.push(structuredClone(host.renderSnapshot(1,0)!));
    for(let tick=0;tick<135;tick++)assert.equal((await host.advance([[]])).failure,null);
    const observation=mode==='direct'?await (host as NativeProjectSession).observeNative(keys):await (host as NativeSessionHost).observe(keys);
    assert.equal(observation.tick,135);observations.push(observation.components);raw(mode+'-observation',observation);
    if(mode==='worker')snapshots.push(structuredClone(host.renderSnapshot(1,135)!));
   }finally{await host.close();if(mode==='worker')assert.equal((host as NativeSessionHost).residency.native,0);else assert.equal((host as NativeProjectSession).transportResidency.childProcesses,0);}
  }assert.deepEqual(observations[1],observations[0]);await NativeSessionHost.shutdownIdleWorkers();
  const bundle=prepareNativePlayerPackage(fixture.root,{id:'fixture:r15-integration',name:'R15 integration',version:'1'},fixture.manifest.scene,'r15-integration'),packagePath=join(fixture.root,'integration-player.json');writeFileSync(packagePath,JSON.stringify(bundle.payload));
  const request=raw('player-request',{ticks:135,inputs:[]}),observationPath=join(output,'player-observation.json');
  const child=spawnSync(player,['--package',packagePath,'--observe-runtime',observationPath,'--request',request],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024**2});raw('player-observation-process',{exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});assert(!child.error);assert.equal(child.status,0);files.push(observationPath);
  const result=JSON.parse(readFileSync(observationPath,'utf8')),keyText=(k:{object:string;component:string})=>JSON.stringify([k.object,k.component]),byKey=new Set(keys.map(keyText));
  const actual=result.components.filter(([k]:[{object:string;component:string}])=>byKey.has(keyText(k))).sort(([a]:any,[b]:any)=>keyText(a).localeCompare(keyText(b)));
  const expected=(observations[0] as Array<{key:{object:string;component:string};component:unknown}>).map(row=>[row.key,row.component]).sort(([a]:any,[b]:any)=>keyText(a).localeCompare(keyText(b)));
  assert.equal(actual.length,96);assert.deepEqual(actual,expected);
  return{ticks:135,actors:32,parts:128,followers:32,components:96,directWorkerPlayerExactEqual:true,selectionVersions:[1,2,3],qualification:'NOT_EVALUATED'};
 }},
 {id:'P83-01-C2',run(){
  const child=spawnSync(process.execPath,['scripts/engine/check-r15-authoring-parity.ts'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024**2});raw('authoring-process',{exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});assert(!child.error);assert.equal(child.status,0);
  const directory=child.stdout.match(/D:\\game-creator\\artifacts\\[^\r\n]+/u)?.[0]?.trim();assert(directory);const report=JSON.parse(readFileSync(join(directory,'result.json'),'utf8'));assert.equal(report.status,'PASS');assert.equal(report.cases.length,2);assert.deepEqual(report.failures,[]);assert.deepEqual(report.skips,[]);assert.deepEqual(report.changedInputs,[]);for(const[p,h]of Object.entries({...report.hashes,...report.artifactHashes}))assert.equal(hashFile(p),h);files.push(...walk(directory));
  return{report:join(directory,'result.json'),cases:report.cases,scope:'Actual human and MCP commands, approval and durable audit plus three-file atomic source transaction. Autonomous model journey remains R17.'};
 }},
 {id:'P83-01-C3',run(){
  const instructions=join(fixture.root,'AGENTS.md'),local=readFileSync(instructions,'utf8')+'\nLocal rule: preserve semantic actors.\n';writeFileSync(instructions,local);
  const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(output,'reopen'),engineVersion:'0.4.0-preview.1'});manager.openProject(fixture.root);manager.closeProject();assert.equal(readFileSync(instructions,'utf8'),local);
  let references=0;for(const skill of walk(join(fixture.root,'.agents/skills')).filter(p=>p.endsWith('SKILL.md'))){
   const relative=skill.slice(fixture.root.length+1),source=['sdk','base','3d','2d'].map(t=>join('templates',t,'files',relative)).find(existsSync);assert(source);assert.equal(hashFile(skill),hashFile(source));
   for(const link of readFileSync(skill,'utf8').matchAll(/\]\(((?:references\/|\.\.\/)[^)#]+)(?:#[^)]*)?\)/gu)){
    const installed=resolve(dirname(skill),link[1]!),relativeReference=installed.slice(fixture.root.length+1),referenceSource=['sdk','base','3d','2d'].map(t=>join('templates',t,'files',relativeReference)).find(existsSync);assert(referenceSource,'Installed link has no composed template source: '+relativeReference);assert.equal(hashFile(installed),hashFile(referenceSource));references++;
   }
  }
  const note=join(fixture.root,'.agents/skills/author-gameplay-feature/references/render-animation.md');assert(existsSync(note));assert(readFileSync(note,'utf8').includes('native-controller-attachments/1'));assert.equal(hashFile(join(fixture.root,'scripts/game-sdk.d.ts')),hashFile('sdk/game-sdk/game-sdk.d.ts'));
  const controllerPath=join(fixture.root,'animations/controllers.json'),before=readFileSync(controllerPath);try{writeFileSync(controllerPath,Buffer.concat([before,Buffer.from(' ')]));assert.throws(()=>prepareNativeProjectDefinition(fixture.root),{code:'NATIVE_CONTROLLER_RESOURCE_INVALID'});}finally{writeFileSync(controllerPath,before);}assert(prepareNativeProjectDefinition(fixture.root).controllerAttachments);
  return{references,noteHash:hashFile(note),localRulesPreserved:true,actualPinnedByteInvalidationRejected:true,hotResourceReload:'UNAVAILABLE',scope:'Fresh template installation and local-rule-preserving reopen; no historical fallback or modeling migration'};
 }},
 {id:'P83-01-C4',async run(){
  assert.equal(snapshots.length,2);const viewport=join(output,'studio-window');mkdirSync(viewport);const studioRaw=await captureControllerViewport(viewport,fixture.root,snapshots,files),studio=JSON.parse(readFileSync(studioRaw,'utf8'));assert.equal(studio.samples.length,2);assert.equal(studio.release.owned,0);
  const png=join(output,'player135.png'),packagePath=join(fixture.root,'integration-player.json'),child=spawnSync(player,['--package',packagePath,'--smoke','2','--smoke-tick','135','--smoke-capture',png,'--native-debug-controls'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024**2});raw('player-window-process',{exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});assert(!child.error);assert.equal(child.status,0);const result=JSON.parse(child.stdout);assert.equal(result.ticksExecuted,135);assert.equal(result.drawableCount,672);assert.equal(result.controllerWindowConstruction.residentOutputsAfterClose,0);files.push(png);
  const actual=result.nativeDebugRender.payload.drawables,expected=snapshots[1]!.payload.drawables;for(const binding of fixture.document.attachments.bindings){const p=actual.find((d:any)=>d.objectId===binding.object),s=expected.find(d=>d.objectId===binding.object);assert(p?.worldMatrix&&s?.worldMatrix);for(let i=0;i<16;i++)assert(Math.abs(p.worldMatrix[i]-s.worldMatrix[i]!)<1e-9);}
  const owner=new StudioCommandRegistry({projectRoot:fixture.root,kernelCliPath:kernel,worldRuntimePath:runtime}),token=randomUUID(),server=createServer((req,res)=>{void handleRuntimeBrokerRequest({token,activeRoot:()=>fixture.root,owner:()=>owner},req,res);});await new Promise<void>(yes=>server.listen(0,'127.0.0.1',yes));const address=server.address();assert(address&&typeof address!=='string');const mcp=nativeMcpClient(fixture.root,{url:`http://127.0.0.1:${address.port}/v1/asset-tools`,token});
  try{await owner.executeNativeLive('runtime.run',{ticks:1,continuous:false});await mcp.call('runtime.step_tick',{});const query={components:keys},remote=await mcp.call<{observation:{tick:number};traceId:string}>('runtime.read_trace',query),human=await owner.executeNativeLive('runtime.read_trace',query) as {observation:unknown};assert.deepEqual(remote.observation,human.observation);assert.equal(remote.observation.tick,2);raw('human-mcp-trace',remote);await mcp.call('runtime.step_tick',{});const stale=await mcp.call<{code:string}>('runtime.read_trace',{section:'summary',expectedTraceId:remote.traceId},true);assert.equal(stale.code,'RUNTIME_TRACE_CHANGED');raw('stale-trace',stale);
   return{studioRaw,actualStudioFrames:2,actualPlayerFrames:2,playerSourceTicks:135,followersEqual:32,ordinaryWorkerAndResourcePath:true,humanMcpSharedOwner:true,staleTraceRejected:true,physicalKeyboard:'NOT_RUN',photonLatency:'NOT_RUN',wholeFramePerformance:'NOT_RUN'};
  }finally{await mcp.close();await owner.executeAsync('runtime.stop');owner.dispose();await NativeSessionHost.shutdownIdleWorkers();await new Promise<void>((yes,no)=>server.close(e=>e?no(e):yes()));}
 }}
],['docs/design/R15-INTEGRATION-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json',runtime,player,kernel,...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...['studio','schemas','templates'].flatMap(walk)],()=>[...new Set([...files,...walk(fixture.root)])]);
