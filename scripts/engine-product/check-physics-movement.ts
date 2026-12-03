import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createMotionFixture,motionBodyId } from '../engine/motion-fixture.ts';
import { checkMotionCharacterVariants } from '../engine/motion-character-variants.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust=verifiedRustRegression();mkdirSync('artifacts/engine-product/N04',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-product/N04/physics-movement-'));
const exe=resolve('target/debug/game-runtime.exe'),player=resolve('target/debug/ai-game-player.exe');
const control=await build({stdin:{contents:"export {NativeProjectSession} from './studio/workspace/project-session-service.ts';export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';",resolveDir:process.cwd(),sourcefile:'physics-control.ts'},outfile:join(out,'control/main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const worker=await build({entryPoints:['studio/workspace/runtime-session-worker.ts'],outfile:join(out,'native-session-worker/worker.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const graphs=[];for(const source of [import.meta.filename,'scripts/engine/check-r14-content-v2.ts','scripts/engine/check-r14-physics-negatives.ts'])graphs.push(await build({entryPoints:[source],write:false,outfile:join(out,'preparation.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true}));
const installed=await import(pathToFileURL(join(out,'control/main.mjs')).href);
const inputs=[...new Set(['docs/development/contracts/N04-PHYSICS-MOVEMENT.md','sdk/game-sdk/game-sdk.d.ts',rust.report,...Object.keys(rust.binaries),...[control,worker,...graphs].flatMap(g=>Object.keys(g.metafile!.inputs))])].filter(p=>p!=='physics-control.ts');
const hashes:Record<string,string>=Object.fromEntries(inputs.map(p=>[p,hashFile(p)]));
const artifacts:string[]=[];const record=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);return p};
const cases:Array<{id:string;status:string;details?:unknown;error?:string}>=[];
async function check(id:string,run:()=>Promise<unknown>){console.log('N04',id);try{cases.push({id,status:'PASS',details:await run()})}catch(error){cases.push({id,status:'FAIL',error:String(error instanceof Error?error.stack:error)})}}
async function maintainedProbe(script:string,args:string[],expected:string[]){
 const child=spawnSync(process.execPath,[script,...args],{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:4*1024*1024});
 record(script.split('/').at(-1)!.replace('.ts',''),{exit:child.status,stdout:child.stdout,stderr:child.stderr,error:child.error?.message});
 const folder=child.stdout.match(/; ([^\r\n]+)\s*$/)?.[1];assert(folder,child.stdout+'\n'+child.stderr);const report=join(folder,'result.json');artifacts.push(report);
 const receipt=JSON.parse(readFileSync(report,'utf8'));assert.equal(child.status,0,child.stderr);assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.cases.map((c:{id:string})=>c.id),expected);assert(receipt.cases.every((c:{status:string})=>c.status==='PASS'));assert.deepEqual(receipt.failures,[]);assert.deepEqual(receipt.skips,[]);assert.deepEqual(receipt.changedInputs,[]);
 for(const [p,h] of Object.entries({...receipt.hashes,...receipt.artifactHashes}))assert.equal(hashFile(p),h,p);
 return {report,cases:expected.length,legacyIdentityIsOnlyTestIdentity:true};
}
await check('selected-2d-3d-contact-bounce-and-complete-solver-restore',()=>maintainedProbe('scripts/engine/check-r14-content-v2.ts',[],['selection-schema-discovery-and-negatives','resident-contacts-negative-and-restore-unit-cases','ordinary-sdk-player-and-full-solver-continuation']));
await check('full-scale-character-idle-wall-jump-climb-steep-both-hosts',async()=>{const results=await checkMotionCharacterVariants(out,exe,player,artifacts);assert.deepEqual(results.map(r=>r.mode),['idle','slide','jump','climb','steep']);record('characters',results);return {modes:5,bodies:256,characters:32,admittedAgents:64,ticksPerRun:120,batches:[1,8],playerMatches:true};});
await check('selected-query-layers-configuration-and-guest-failure-atomicity',()=>maintainedProbe('scripts/engine/check-r14-physics-negatives.ts',[exe],['full-scale-ray-ball-box-layer-sensor-and-exclude','compiler-rejects-illegal-shapes-layers-and-motion','actual-guest-permission-budget-conflict-and-failure-atomicity']));
await check('ordinary-sdk-physical-wall-detour-both-hosts',async()=>{
 const fixture=createMotionFixture(out,'detour'),root=fixture.root;
 const scenePath=join(root,fixture.scenes[1]!),scene=JSON.parse(readFileSync(scenePath,'utf8'));
 const data=(i:number,type:string)=>scene.objects[i].components.find((c:{type:string})=>c.type===type).data;
 data(0,'core:transform3d').position={x:-4,y:.76,z:0};data(96,'core:transform3d').position={x:0,y:1,z:0};data(96,'physics:collider3d').size={x:1,y:2,z:2};writeFileSync(scenePath,JSON.stringify(scene));
 const manifestPath=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));manifest.physics.version='native-scene-physics/2';manifest.physics.layers.forEach((l:{restitution:number})=>l.restitution=0);writeFileSync(manifestPath,JSON.stringify(manifest));
 writeFileSync(join(root,'scripts/motion-3d.ts'),`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.updateNavigationObstacles!({expectedRevision:ctx.readNavigationMesh!().revision,changes:[{op:'upsert',obstacle:{id:'obstacle:wall',min:[-.5,0,-1],max:[.5,2,1]}}]});ctx.navigate!({agent:'agent:0',target:[4,.1,0]});}
 const p=ctx.readField('motion:body-000','instance:t','/position') as {x:number;y:number;z:number};const old=ctx.getState() as {detour?:number}|null;const detour=Math.max(old?.detour||0,Math.abs(p.z));const navigation=ctx.readNavigation!('agent:0');
 if(ctx.tick===600&&(navigation?.following!=='Arrived'||detour<1.2||Math.abs(p.x-4)>.2))throw Error('DETOUR_FAILED '+JSON.stringify({p,detour,navigation}));ctx.setState({detour,navigation});}});`);
 artifacts.push(...fixture.files);const keys=Array.from({length:256},(_,i)=>({object:motionBodyId(i),component:'instance:t'}));
 const host=await installed.NativeProjectSession.open(root,exe,{observeSdkAccess:true});let observed;
 try{const receipts=[];for(let tick=0;tick<601;tick+=8){const receipt=await host.advance(Array.from({length:Math.min(8,601-tick)},()=>[]));receipts.push(receipt);assert.equal(receipt.failure,null,JSON.stringify(receipt.failure))}observed=await host.observeNative(keys);record('detour-host',{receipts,observed});assert.equal(receipts.at(-1).backend_work.physics.configured_insertions,256)}finally{await host.close()}
 const {payload}=prepareNativePlayerPackage(root,{id:'fixture:detour',name:'Neutral wall detour',version:'1'},fixture.scenes[1]!,'0.4.0-preview.1');const packagePath=record('detour-package',payload),request=record('detour-request',{ticks:601,inputs:[]}),destination=join(out,'detour-player-observation.json');
 const child=spawnSync(player,['--package',packagePath,'--observe-runtime',destination,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000});record('detour-player-run',{exit:child.status,stdout:child.stdout,stderr:child.stderr});assert.equal(child.status,0,child.stdout+child.stderr);artifacts.push(destination);const result=JSON.parse(readFileSync(destination,'utf8'));assert.equal(result.tick,601);assert.deepEqual(result.components.filter(([key]:[{component:string}])=>key.component==='instance:t'),observed.components.map((r:{key:unknown;component:unknown})=>[r.key,r.component]));return {bodies:256,admittedAgents:64,charactersRetained:32,detouringAgents:1,ticks:601,guestChecks:'Arrived, lateral detour >=1.2, target distance <=.2',allTransformsMatch:true};
});
await check('ordinary-studio-worker-physics-pause-step-resume',async()=>{
 const rows=[];
 for(const index of [0,1]){
  const fixture=createMotionFixture(out,'worker-'+index),root=fixture.root;
  assert.equal(readFileSync(join(root,'scripts/game-sdk.d.ts'),'utf8'),readInstalledSdkContract().content);
  const manifest=JSON.parse(readFileSync(join(root,fixture.manifests[index]!), 'utf8'));assert.equal(manifest.version,index?'game-project/7':'game-project/6');manifest.physics.version='native-scene-physics/2';manifest.physics.layers.forEach((l:{restitution:number})=>l.restitution=0);writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify(manifest));artifacts.push(...fixture.files);
  const commands=new installed.StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:exe,playerExecutablePath:player});
  const keys=Array.from({length:256},(_,i)=>({object:motionBodyId(i),component:'instance:t'}));let direct;
  try{const started=await commands.executeAsync('runtime.start',{ticks:4,continuous:false});assert.equal(started.runtime!.tick,4);assert.equal(started.runtime!.status,'paused');
   await commands.executeAsync('runtime.pause',{});const before=(await commands.executeAsync('runtime.read_trace',{components:keys})).data;
   await new Promise(done=>setTimeout(done,150));const held=(await commands.executeAsync('runtime.read_trace',{components:keys})).data;assert.deepEqual(held.observation,before.observation);
   const stepped=await commands.executeAsync('runtime.step_tick',{});assert.equal(stepped.runtime!.tick,5);assert.equal(stepped.runtime!.status,'paused');
   const resumed=await commands.executeAsync('runtime.resume',{ticks:3,continuous:false});assert.equal(resumed.runtime!.tick,8);
   const final=(await commands.executeAsync('runtime.read_trace',{components:keys})).data;
   direct=await installed.NativeProjectSession.open(root,exe,{render:false});const receipt=await direct.advance(Array.from({length:8},()=>[]));assert.equal(receipt.failure,null);const continuous=await direct.observeNative(keys);assert.deepEqual(final.observation.components,continuous.components);
   record('worker-'+index,{before,held,stepped:stepped.runtime!,resumed:resumed.runtime!,final,continuous});rows.push({dimension:index?'3d':'2d',pausedTick:4,stepTick:5,resumedTick:8,all256TransformsMatchContinuous:true});
  }finally{await direct?.close();await commands.executeAsync('runtime.stop',{});commands.dispose();await installed.NativeSessionHost.shutdownIdleWorkers()}
 }return rows;
});
const changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h),status=cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS':'FAIL';
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-physics-movement/1',task:'N04-01',status,cases,hashes,changedInputs,artifactHashes:Object.fromEntries([...new Set(artifacts)].filter(p=>!p.replaceAll('\\','/').includes('/.aigame/local/')).map(p=>[p,hashFile(p)])),rust:rust.report,performanceQualification:'NOT_RUN',physicalDevices:'NOT_TESTED'},null,2));console.log(JSON.stringify({out,status,cases}));assert.equal(status,'PASS');
