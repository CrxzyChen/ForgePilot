import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createMotionFixture,motionBodyId } from '../engine/motion-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust=verifiedRustRegression();mkdirSync('artifacts/engine-product/N04',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-product/N04/navigation-lifecycle-'));
const exe=resolve('target/debug/game-runtime.exe'),player=resolve('target/debug/ai-game-player.exe');
const probes=[
 ['lifecycle',['actual-full-scale-navigation-source-change-rejects-obsolete-save','actual-64-agent-cancel-retarget-and-complete-solver-save']],
 ['states',['actual-64-agent-outside-sdk-and-player','actual-64-agent-unreachable-sdk-and-player']],
 ['negatives',['actual-full-scale-navigation-admission-and-failed-intent-isolation','actual-project-compiler-rejects-invalid-navigation-resources']],
 ['follow',['actual64-agent-crossing-terminates-with-attributable-arrival-or-blockage-and-full-restore']],
] as const;
const control=await build({stdin:{contents:"export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';",resolveDir:process.cwd(),sourcefile:'navigation-control.ts'},outfile:join(out,'control/main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const worker=await build({entryPoints:['studio/workspace/runtime-session-worker.ts'],outfile:join(out,'native-session-worker/worker.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const graphs=[];for(const source of [import.meta.filename,...probes.map(([name])=>'scripts/engine/check-r14-navigation-'+name+'.ts')])graphs.push(await build({entryPoints:[source],write:false,outfile:join(out,'preparation.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true}));
const inputs=[...new Set([import.meta.filename,'docs/development/contracts/N04-NAVIGATION-LIFECYCLE.md','sdk/game-sdk/game-sdk.d.ts',rust.report,...Object.keys(rust.binaries),...[control,worker,...graphs].flatMap(g=>Object.keys(g.metafile!.inputs))])].filter(p=>p!=='navigation-control.ts');const hashes=Object.fromEntries(inputs.map(p=>[p,hashFile(p)]));
const installed=await import(pathToFileURL(join(out,'control/main.mjs')).href),artifacts:string[]=[];const record=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);return p};
const cases:Array<{id:string;status:string;details?:unknown;error?:string}>=[];async function check(id:string,run:()=>Promise<unknown>){console.log('N04 navigation',id);try{cases.push({id,status:'PASS',details:await run()})}catch(error){cases.push({id,status:'FAIL',error:String(error instanceof Error?error.stack:error)})}}
for(const [name,ids] of probes)await check(name,async()=>{
 const script='scripts/engine/check-r14-navigation-'+name+'.ts';const child=spawnSync(process.execPath,[script,exe,player],{encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:4*1024*1024});record(name+'-process',{exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});const folder=child.stdout.match(/; ([^\r\n]+)\s*$/)?.[1];assert(folder,child.stdout+'\n'+child.stderr);const path=join(folder,'result.json');artifacts.push(path);const report=JSON.parse(readFileSync(path,'utf8'));assert.equal(child.status,0,child.stderr);assert.equal(report.status,'PASS');assert.deepEqual(report.cases.map((c:{id:string})=>c.id),ids);assert(report.cases.every((c:{status:string})=>c.status==='PASS'));assert.deepEqual(report.failures,[]);assert.deepEqual(report.skips,[]);assert.deepEqual(report.changedInputs,[]);for(const [p,h] of Object.entries({...report.hashes,...report.artifactHashes}))assert.equal(hashFile(p),h,p);return {report:path,cases:ids.length,oldPlanNotAdopted:true};
});
await check('ordinary-worker-player-caught-errors-retarget-cancel-and-retry',async()=>{
 const fixture=createMotionFixture(out,'recoverable'),root=fixture.root;assert.equal(readFileSync(join(root,'scripts/game-sdk.d.ts'),'utf8'),readInstalledSdkContract().content);
 const path=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path,'utf8'));assert.equal(manifest.version,'game-project/7');manifest.physics.version='native-scene-physics/2';manifest.physics.layers.forEach((l:{restitution:number})=>l.restitution=0);writeFileSync(path,JSON.stringify(manifest));
 const script=join(root,'scripts/motion-3d.ts');writeFileSync(script,`import {defineSystem,type SemanticId} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
 if(!ctx.navigate||!ctx.cancelNavigation||!ctx.readNavigation||!ctx.readNavigationMesh||!ctx.updateNavigationObstacles)throw Error('SDK_UNSELECTED');
 const navigate=ctx.navigate,read=ctx.readNavigation,update=ctx.updateNavigationObstacles,mesh=ctx.readNavigationMesh();const before=read('agent:0');let caught=0;
 function denied(code:string,run:()=>void){try{run()}catch(e){if((e as {code?:string}).code!==code)throw e;caught++;return}throw Error('EXPECTED_'+code)}
 if(ctx.tick===0){
 denied('NAV_STALE_MESH',()=>update({expectedRevision:0,changes:[]}));
 denied('NAV_OBSTACLE_BUDGET',()=>update({expectedRevision:mesh.revision,changes:Array.from({length:17},(_,i)=>({op:'upsert',obstacle:{id:('obstacle:'+i) as SemanticId,min:[9.75,0,-15.25+2*i],max:[10.25,2,-14.75+2*i]}}))}));
 denied('NAV_OBSTACLE_BOUNDS',()=>update({expectedRevision:mesh.revision,changes:[{op:'upsert',obstacle:{id:'obstacle:outside',min:[90,0,0],max:[91,2,1]}}]}));
 denied('NAV_OBSTACLE_INVALID',()=>update({expectedRevision:mesh.revision,changes:[{op:'upsert',obstacle:{id:'obstacle:invalid',min:[1,0,0],max:[0,2,1]}}]}));
 if(JSON.stringify(ctx.readNavigationMesh())!==JSON.stringify(mesh)||caught!==4)throw Error('INVALID_UPDATE_POLLUTED_MESH');navigate({agent:'agent:0',target:[-14.5,.1,-16]});ctx.setState({caught});
 }
 if(ctx.tick===1){if(before?.destinationVersion!==1)throw Error('FIRST_VERSION');navigate({agent:'agent:0',target:[-15.25,.1,-16]});}
 if(ctx.tick===2){if(before?.destinationVersion!==2)throw Error('RETARGET_VERSION');ctx.cancelNavigation('agent:0');}
 if(ctx.tick===3){if(before?.status!=='cancelled'||before.following!=='Stopped'||before.destinationVersion!==2)throw Error('CANCEL_RECEIPT');navigate({agent:'agent:0',target:[-15,.1,-16]});update({expectedRevision:mesh.revision,changes:[{op:'upsert',obstacle:{id:'obstacle:valid',min:[9.75,0,0],max:[10.25,2,1]}}]});}
 if(ctx.tick>=4&&(before?.destinationVersion!==3||before.meshRevision!==2||before.status==='cancelled'))throw Error('OLD_RESULT_OVERWROTE_NEW');
 if(JSON.stringify(read('agent:0'))!==JSON.stringify(before)||JSON.stringify(ctx.readNavigationMesh())!==JSON.stringify(mesh))throw Error('EARLY_VISIBILITY');
 if(ctx.tick===159&&(before?.following!=='Arrived'||Math.abs(Number(ctx.readField('motion:body-000','instance:t','/position/x'))+15)>.2))throw Error('RETRY_NOT_ARRIVED');
 }});`);artifacts.push(...fixture.files);
 const typed=spawnSync(process.execPath,[resolve('node_modules/typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--target','es2022','--module','commonjs',join(root,'scripts/game-sdk.d.ts'),script],{encoding:'utf8',timeout:30000,windowsHide:true});record('recoverable-types',{exit:typed.status,stdout:typed.stdout,stderr:typed.stderr});assert.equal(typed.status,0,typed.stdout+typed.stderr);
 const commands=new installed.StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:exe,playerExecutablePath:player});let observed;
 try{const trace=[(await commands.executeAsync('runtime.start',{ticks:8,continuous:false})).runtime!];for(let i=1;i<20;i++)trace.push((await commands.executeAsync('runtime.resume',{ticks:8,continuous:false})).runtime!);assert.equal(trace.at(-1).tick,160);assert.equal(trace.at(-1).status,'paused');observed=(await commands.executeAsync('runtime.read_trace',{components:Array.from({length:256},(_,i)=>({object:motionBodyId(i),component:'instance:t'}))})).data.observation;record('recoverable-worker',{trace,observed})}finally{await commands.executeAsync('runtime.stop',{});commands.dispose();await installed.NativeSessionHost.shutdownIdleWorkers()}
 const {payload}=prepareNativePlayerPackage(root,{id:'fixture:nav-retry',name:'Navigation retry',version:'1'},fixture.scenes[1]!,'0.4.0-preview.1');const packagePath=record('recoverable-package',payload),request=record('recoverable-request',{ticks:160,inputs:[]}),destination=join(out,'recoverable-player.json');const child=spawnSync(player,['--package',packagePath,'--observe-runtime',destination,'--request',request],{encoding:'utf8',timeout:60000,windowsHide:true});record('recoverable-player-process',{exit:child.status,stdout:child.stdout,stderr:child.stderr});assert.equal(child.status,0,child.stdout+child.stderr);artifacts.push(destination);const result=JSON.parse(readFileSync(destination,'utf8'));assert.equal(result.tick,160);assert.deepEqual(result.components.filter(([k]:[{component:string}])=>k.component==='instance:t'),observed.components.map((r:{key:unknown;component:unknown})=>[r.key,r.component]));return {bodies:256,admittedAgents:64,characters:32,ticks:160,caughtErrors:4,destinationVersion:3,meshRevision:2,retryArrived:true,allTransformsMatch:true};
});
const changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h),status=cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS':'FAIL';writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-navigation-lifecycle/1',task:'N04-02',status,cases,hashes,changedInputs,artifactHashes:Object.fromEntries([...new Set(artifacts)].filter(p=>!p.replaceAll('\\','/').includes('/.aigame/local/')).map(p=>[p,hashFile(p)])),rust:rust.report,performanceQualification:'NOT_RUN'},null,2));console.log(JSON.stringify({out,status,cases}));assert.equal(status,'PASS');
