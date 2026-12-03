import assert from 'node:assert/strict';import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';import {build} from 'esbuild';
import {createControllerAlternateSceneFixture} from './controller-alternate-scene-fixture.ts';import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {runEngineGate} from './evidence.ts';import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-lifecycle',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-lifecycle/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-lifecycle.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'}),player=resolve('target/debug/ai-game-player.exe');
await runEngineGate('R15','r15-render-animation/1','controller-player-lifecycle','ACTUAL_WORKER_PHYSICAL480_RESTORE_AND_SDK_SCENES_PLAYERAPP_SAME_DEVICE_COLD_REUSE_PARTIAL_PARENT_QUALIFICATION_PENDING',[
 {id:'normal14-complete-480physical-checkpoint120tick-continuation-equality-and-sdk-full-basic-full-same-device-cold-version-main-shadow',run(){
  const f=createControllerAlternateSceneFixture(out),basic=JSON.parse(readFileSync(join(f.root,'scripts/runtime.json'),'utf8'));
  const command=`const command=ctx.readInput('fixture:lifecycle')||0;const lifecycle=ctx.getState()||{};
if(command&&command!==lifecycle.previous){ctx.requestScene(command===1?'fixture:controller':'fixture:basic');}ctx.setState({previous:command});\n`;
  const full=readFileSync(join(f.root,'scripts/render-animation.ts'),'utf8');assert(full.includes('onFixedUpdate(ctx)'));
  f.put('scripts/render-animation.ts',full.replace('onFixedUpdate(ctx){','onFixedUpdate(ctx){\n'+command));
  f.put('scripts/basic-render-animation.ts',`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){${command}}});\n`);
  for(const m of [basic,f.fullManifest]){m.input_actions['fixture:lifecycle']='number';m.persistence='native-persistence-mailbox/2';}
  f.put('scripts/basic-runtime.json',basic);f.put('scripts/runtime.json',f.fullManifest);f.put('scripts/controller-runtime.json',f.fullManifest);
  f.put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:controller':{manifest:'scripts/controller-runtime.json'},'fixture:basic':{manifest:'scripts/basic-runtime.json'}}});
  const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-lifecycle',name:'Controller lifecycle',version:'1'},f.fullManifest.scene,'functional-r15');assert.equal(compiled.payload.runtime.native.version,'native-player/14');
  const path=join(f.root,'lifecycle-package.json'),request=join(out,'request.json'),output=join(out,'lifecycle.json');writeFileSync(path,JSON.stringify(compiled.payload));writeFileSync(request,JSON.stringify({ticks:600,savedTick:480}));
  const c=spawnSync(player,['--package',path,'--observe-controller-lifecycle',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024}),raw=join(out,'process.json');
  writeFileSync(raw,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(raw,request);assert(!c.error,c.error?.message);assert.equal(c.status,0,c.stdout+c.stderr);
  const r=JSON.parse(readFileSync(output,'utf8'));assert.equal(r.version,'native-controller-player-lifecycle/1');assert.equal(r.actualCompleteContinuationEqual,true);assert.deepEqual(r.originalCheckpoint,r.resumedCheckpoint);
  assert.equal(r.savedCheckpoint.physicsCheckpoint.version,'native-physics-transfer/1');assert(r.savedCheckpoint.physicsCheckpoint.base64.length>10000,'Full solver checkpoint absent');assert.equal(r.saved.tick,480);assert.equal(r.loaded.tick,480);
  assert.equal(r.actualRestoredPngBytesEqual,true);assert(readFileSync(join(out,'saved480.png')).equals(readFileSync(join(out,'restored480.png'))));
  assert.equal(r.rows[1].presentation.pending,false,'Saved capture must consume its completed GPU candidate');
  assert.equal(r.rows[3].presentation.pending,false,'Restored capture must consume its completed GPU candidate');
  assert.deepEqual(r.rows.map((v:{tick:number})=>v.tick),[0,480,600,480,600,0,0]);assert.equal(r.rows[5].scene,'scene:r15-basic-default');assert.equal(r.rows[6].scene,'scene:r15-controller-alternate');
  assert.notEqual(r.rows[1].session,r.rows[3].session);assert.notEqual(r.rows[4].session,r.rows[5].session);assert.notEqual(r.rows[5].session,r.rows[6].session);
  assert.equal(r.presentation.work.coldVertexUploads,4);assert.equal(r.presentation.work.coldDeltaUploads,4);assert.equal(r.presentation.work.coldAttributeUploads,4);assert.equal(r.presentation.work.hotVertexUploads,0);assert.equal(r.presentation.scopeChanges,3);
  assert.equal(r.controllerResources.actualSourceReads,1);assert.equal(r.controllerResources.actualMeshReads,4);assert(r.rows[6].passes.mainSubmissions>0&&r.rows[6].passes.shadowSubmissions>0);assert.notEqual(r.adapter.deviceType,'Cpu');
  files.push(output,join(out,'saved480.png'),join(out,'restored480.png'),...readdirSync(join(out,'save-slots'),{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)),...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{output,raw,physicalSaveTick:480,continuationTicks:120,fullCheckpointEqual:true,actualRestoredPngBytesEqual:true,sceneReplacements:2,sameDeviceVersions:1,coldResources:r.controllerResources,presentation:r.presentation,adapter:r.adapter,scope:r.scope,formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-lifecycle.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json'],()=>files);
