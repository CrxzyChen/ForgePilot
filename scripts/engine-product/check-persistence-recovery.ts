import assert from 'node:assert/strict';
import { chmodSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { encodeNativeCheckpoint } from '../../studio/runtime-host/native-persistent-save.ts';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust=verifiedRustRegression();mkdirSync('artifacts/engine-product/N03',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-product/N03/persistence-recovery-'));
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'manager'),engineVersion:'0.4.0-preview.1'});
const project=manager.createProject({parentDirectory:out,directoryName:'project',name:'Neutral Persistence',preset:'empty-2d',initializeGit:false}),root=project.root;
const put=(folder:string,path:string,value:unknown)=>writeFileSync(join(folder,path),typeof value==='string'?value:JSON.stringify(value,null,2));
const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));assert.equal(manifest.version,'game-project/6');assert.equal(readFileSync(join(root,'scripts/game-sdk.d.ts'),'utf8'),readInstalledSdkContract().content);
manifest.persistence='native-persistence-mailbox/2';manifest.input_actions={'fixture:command':'number'};manifest.modules=[{id:'fixture:module',source:'scripts/persistence.ts'}];manifest.systems=['movement','receiver'].map(name=>({id:'fixture:'+name,module:'fixture:module',export:name,writable:[{object:'fixture:actor',component:'instance:n'}],object_namespace:null}));put(root,'scripts/runtime.json',manifest);
const registry=JSON.parse(readFileSync(join(root,'capabilities/components.json'),'utf8'));registry.components.push({type:'fixture:counter',label:'Counter',fields:[{name:'n',type:'number',default:0}]});put(root,'capabilities/components.json',registry);
const scene=JSON.parse(readFileSync(join(root,manifest.scene),'utf8'));scene.objects.push({id:'fixture:actor',name:'Actor',enabled:true,parentId:null,order:0,components:[{id:'instance:n',type:'fixture:counter',enabled:true,data:{n:0}}]});put(root,manifest.scene,scene);
put(root,'input/actions.json',{version:'input-actions/1',actions:[{id:'fixture:command',bindings:['KeyG']}]});
const source=`import {defineSystem} from '@aigame/sdk';
export const movement=defineSystem({onFixedUpdate(ctx){const s=ctx.getState()||{count:0,receipts:[]};s.count++;s.random=ctx.randomU32();const command=ctx.readInput('fixture:command');ctx.writeField('fixture:actor','instance:n','/n',s.count);ctx.emit('fixture:event',{tick:ctx.tick,random:s.random});
 if(command===1&&!s.id)s.id=ctx.requestSave('campaign');if(command===2&&!s.retried){s.id=ctx.requestSave('campaign');s.retried=true;}
 if(s.id){const receipt=ctx.takePersistenceResult(s.id);if(receipt){s.receipts.push(receipt);if(ctx.takePersistenceResult(s.id)!==null)throw Error('DUPLICATE_RESULT');}}ctx.setState(s);}});
export const receiver=defineSystem({onEvent(event,ctx){const s=ctx.getState()||{received:0};s.received++;s.last=event.payload;s.random=ctx.randomU32();ctx.setState(s);}});`;
put(root,'scripts/persistence.ts',source);
const sceneRoot=join(out,'scene-project');cpSync(root,sceneRoot,{recursive:true});
const second={...manifest,scene:'scenes/second.game.json',seed:123,modules:[{id:'fixture:module',source:'scripts/second.ts'}]};
put(sceneRoot,'scenes/second.game.json',{...scene,id:'fixture:second',name:'Second'});put(sceneRoot,'scripts/second.json',second);
put(sceneRoot,'scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'fixture:second':{manifest:'scripts/second.json'}}});
put(sceneRoot,'scripts/persistence.ts',`import {defineSystem} from '@aigame/sdk';export const movement=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestScene('fixture:unknown')});if(ctx.tick===1){const r=ctx.takePersistenceResult(ctx.getState().id);if(r?.outcome.code!=='NATIVE_SCENE_UNKNOWN')throw Error('MISSING_SCENE_FAILURE');ctx.requestSave('before');ctx.requestScene('fixture:second');ctx.requestSave('after');}}});export const receiver=defineSystem({onFixedUpdate(ctx){ctx.setState({tick:ctx.tick})}});`);
put(sceneRoot,'scripts/second.ts',`import {defineSystem} from '@aigame/sdk';export const movement=defineSystem({onFixedUpdate(ctx){ctx.setState({scene:'second',tick:ctx.tick})}});export const receiver=defineSystem({onFixedUpdate(ctx){ctx.setState({ready:true})}});`);
const failedRoot=join(out,'failed-project');cpSync(sceneRoot,failedRoot,{recursive:true});put(failedRoot,'scripts/persistence.ts',`import {defineSystem} from '@aigame/sdk';export const movement=defineSystem({onFixedUpdate(ctx){ctx.requestSave('never');ctx.requestScene('fixture:second');throw Error('ABORT_BEFORE_COMMIT')}});export const receiver=defineSystem({});`);
const control=await build({stdin:{contents:"export {NativeProjectSession} from './studio/workspace/project-session-service.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';",resolveDir:process.cwd(),sourcefile:'persistence-control.ts'},outfile:join(out,'control/main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const worker=await build({entryPoints:['studio/workspace/runtime-session-worker.ts'],outfile:join(out,'native-session-worker/worker.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const own=await build({entryPoints:[import.meta.filename],write:false,outfile:join(out,'preparation.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const installed=await import(pathToFileURL(join(out,'control/main.mjs')).href),exe=resolve('target/debug/game-runtime.exe');
const fixtureFiles=[root,sceneRoot,failedRoot].flatMap(folder=>readdirSync(folder,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))).filter(p=>!p.replaceAll('\\','/').includes('/.aigame/local/'));
const inputs=[...new Set([import.meta.filename,'docs/development/contracts/N03-PERSISTENCE-RECOVERY.md','sdk/game-sdk/game-sdk.d.ts',...Object.keys(own.metafile!.inputs),...Object.keys(control.metafile!.inputs),...Object.keys(worker.metafile!.inputs),...fixtureFiles,rust.report,...Object.keys(rust.binaries)])].filter(p=>p!=='persistence-control.ts');const hashes=Object.fromEntries(inputs.map(p=>[p,hashFile(p)]));
const artifacts:string[]=[];const record=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);return p};
const cases:Array<{id:string;status:string;details?:unknown;error?:string}>=[];async function check(id:string,run:()=>Promise<unknown>){try{cases.push({id,status:'PASS',details:await run()})}catch(error){cases.push({id,status:'FAIL',error:String(error instanceof Error?error.stack:error)})}}
const saves=join(out,'manual-saves'),store=new PlayerSaveStore(saves,'fixture:persistence');
await check('new-process-two-systems-input-events-rng-and-queued-save-replay',async()=>{
 const a=await installed.NativeProjectSession.open(root,exe,{observe:true}),b=await installed.NativeProjectSession.open(root,exe,{observe:true});
 try{assert.notEqual(a.pid,b.pid);const advancing=a.advance([[{action:'fixture:command',phase:'value',value:0}],[],[]]),saving=a.savePersistent(store,'slot'),continuation=a.advance([[],[]]);const [first,saved,continued]=await Promise.all([advancing,saving,continuation]);assert.equal(first.failure,null);assert.equal(saved.tick,3);const loaded=await b.loadPersistent(store,'slot');assert.equal(loaded.status,'loaded');assert.equal(loaded.tick,3);const restored=await b.checkpoint();assert.deepEqual(Object.keys(restored.state.systems).sort(),['fixture:movement','fixture:receiver']);assert.equal(restored.state.inputs['fixture:command'],0);assert.equal(restored.state.pending_events.length,1);const replay=await b.advance([[],[]]);assert.deepEqual(replay.ticks,continued.ticks);assert.deepEqual(await b.checkpoint(),await a.checkpoint());record('new-process',{pids:[a.pid,b.pid],saved,loaded,restored,continued,replay});artifacts.push(join(saves,'slot.json'));return {processes:2,systems:2,savedTick:3,continuedTick:5};}
 finally{await a.close();await b.close()}
});
await check('corruption-and-compatibility-reject-without-world-or-slot-replacement',async()=>{
 const session=await installed.NativeProjectSession.open(root,exe,{observe:true});const path=join(saves,'slot.json'),good=readFileSync(path);const loaded=store.read('slot');assert.equal(loaded.status,'loaded');if(loaded.status!=='loaded')throw Error('missing save');const envelope=loaded.data as Record<string,unknown>;
 const failures:Array<{id:string;code:string}>=[];
 try{await session.advance([[],[]]);const before=await session.checkpoint();const variants:[string,string,()=>void][]=[
 ['truncated','SAVE_CORRUPT',()=>writeFileSync(path,good.subarray(0,25))],['hash','SAVE_CORRUPT',()=>writeFileSync(path,JSON.stringify({...JSON.parse(good.toString()),sha256:'0'.repeat(64)}))],
 ['game','SAVE_GAME_MISMATCH',()=>writeFileSync(path,JSON.stringify({...JSON.parse(good.toString()),gameId:'fixture:other'}))],
 ['format','NATIVE_SAVE_FORMAT',()=>store.write('slot',2,envelope)],['project','NATIVE_SAVE_REVISION_CONFLICT',()=>store.write('slot',1,{...envelope,projectRevision:'0'.repeat(64)})],['scene','NATIVE_SAVE_REVISION_CONFLICT',()=>store.write('slot',1,{...envelope,scene:'scenes/other.game.json'})],['checkpoint-json','NATIVE_SAVE_DATA_INVALID',()=>store.write('slot',1,{...envelope,checkpointJson:'{'})],
 ['execution','SDK_REVISION_CONFLICT',()=>{const checkpoint=JSON.parse(envelope.checkpointJson as string);checkpoint.execution_revision='0'.repeat(64);store.write('slot',1,{...envelope,checkpointJson:encodeNativeCheckpoint(checkpoint)})}],
 ];for(const [id,code,mutate] of variants){writeFileSync(path,good);mutate();const damaged=readFileSync(path);await assert.rejects(session.loadPersistent(store,'slot'),{code});assert.deepEqual(await session.checkpoint(),before);assert.deepEqual(readFileSync(path),damaged);failures.push({id,code})}
 writeFileSync(path,good);put(root,'scripts/persistence.ts',source+'\n// incompatible source\n');await assert.rejects(session.loadPersistent(store,'slot'),{code:'NATIVE_SAVE_REVISION_CONFLICT'});assert.deepEqual(await session.checkpoint(),before);assert.deepEqual(readFileSync(path),good);failures.push({id:'source',code:'NATIVE_SAVE_REVISION_CONFLICT'});record('rejections',failures);return {rejected:failures.length,worldPreserved:true,filesPreserved:true};}
 finally{writeFileSync(path,good);put(root,'scripts/persistence.ts',source);await session.close()}
});
await check('sdk-real-file-replacement-failure-preserves-original-and-explicit-retry',async()=>{
 const directory=join(out,'readonly-saves'),disk=new PlayerSaveStore(directory,'fixture:readonly');disk.write('campaign',1,{old:'preserve'});const path=join(directory,'campaign.json'),original=readFileSync(path);chmodSync(path,0o444);
 const host=await installed.NativeSessionHost.open(root,exe,{persistence:{root:directory,gameId:'fixture:readonly'}});
 try{const failed=await host.advancePersistent([[{action:'fixture:command',phase:'value',value:1}],[]]);record('readonly-failed',failed);assert.equal(failed.status,'advanced');assert.equal(failed.persistence.length,1);assert.equal(failed.persistence[0].status,'failed');assert.equal(failed.persistence[0].code,'SAVE_WRITE_FAILED');assert.deepEqual(readFileSync(path),original);const checkpoint=await host.checkpoint();assert.equal(checkpoint.state.systems['fixture:movement'].receipts.length,1);assert.equal(checkpoint.state.systems['fixture:movement'].receipts[0].outcome.status,'failed');chmodSync(path,0o666);const retried=await host.advancePersistent([[{action:'fixture:command',phase:'value',value:2}],[]]);assert.equal(retried.persistence[0].status,'saved');const final=await host.checkpoint();assert.deepEqual(final.state.systems['fixture:movement'].receipts.map((r:{outcome:{status:string}})=>r.outcome.status),['failed','saved']);assert.equal(readdirSync(directory).filter(p=>p.endsWith('.tmp')).length,0);record('readonly-retried',{retried,final});artifacts.push(path);return {originalPreserved:true,failedReceiptConsumedOnce:true,retrySaved:true,temporaryFiles:0};}
 finally{chmodSync(path,0o666);await host.close();await installed.NativeSessionHost.shutdownIdleWorkers()}
});
await check('ordinary-worker-scene-replacement-cancels-old-queue-and-later-save',async()=>{
 const directory=join(out,'scene-saves'),disk=new PlayerSaveStore(directory,'fixture:scenes');const host=await installed.NativeSessionHost.open(sceneRoot,exe,{render:true,persistence:{root:directory,gameId:'fixture:scenes'}});
 try{const old=host.identity.session;const pending=host.advancePersistent([[],[],[],[]]),queued=host.advancePersistent([[]]);const switched=await pending,cancelled=await queued;record('scene-switch',{switched,cancelled});assert.equal(switched.status,'replaced');assert.equal(switched.committedFrames,2);assert.equal(switched.cancelledFrames.length,2);assert.deepEqual(switched.persistence.map((r:{status:string})=>r.status),['failed','saved','switched','failed']);assert.equal(switched.persistence.at(-1).code,'NATIVE_SAVE_SCENE_REPLACED');assert.equal(cancelled.committedFrames,0);assert.equal(cancelled.cancelledFrames.length,1);assert.notEqual(host.identity.session,old);assert.equal(host.scenePath,'scenes/second.game.json');assert.equal(host.tick,0);assert.equal(disk.read('before').status,'loaded');assert.equal(disk.read('after').status,'missing');await host.advancePersistent([[]]);assert.equal(host.tick,1);artifacts.push(join(directory,'before.json'));return {oldFramesCancelled:3,oldSaveRejected:true,targetFirstTick:1};}
 finally{await host.close();await installed.NativeSessionHost.shutdownIdleWorkers()}
});
await check('failed-tick-never-dispatches-save-or-scene-and-refuses-continuation',async()=>{
 const directory=join(out,'failed-saves');const host=await installed.NativeSessionHost.open(failedRoot,exe,{persistence:{root:directory,gameId:'fixture:failed'}});
 try{const result=await host.advancePersistent([[],[]]);record('failed-tick',result);assert.equal(result.status,'failed');assert.equal(result.committedFrames,0);assert.deepEqual(result.persistence,[]);assert.equal(host.tick,0);assert(!existsSync(join(directory,'never.json')));await assert.rejects(host.advancePersistent([[]]));return {committedFrames:0,externalOperations:0,continuationRejected:true};}
 finally{await host.close();await installed.NativeSessionHost.shutdownIdleWorkers()}
});
const changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h),status=cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS':'FAIL';
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-persistence-recovery/1',task:'N03-03',status,cases,hashes,changedInputs,artifactHashes:Object.fromEntries(artifacts.map(p=>[p,hashFile(p)])),rust:rust.report,physicalPowerLoss:'NOT_TESTED',solverRecovery:'SEPARATE_RUST_EVIDENCE'},null,2));console.log(JSON.stringify({out,status,cases}));assert.equal(status,'PASS');
