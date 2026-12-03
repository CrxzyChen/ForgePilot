import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N03', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N03/world-sdk-'));
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out,'manager'), engineVersion:'0.4.0-preview.1' });
const project = manager.createProject({parentDirectory:out,name:'Neutral World',directoryName:'project',preset:'empty-2d',initializeGit:false});
const root = project.root;
const put = (path:string, value:unknown) => writeFileSync(join(root,path),typeof value==='string'?value:JSON.stringify(value,null,2));
const manifest = JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));
assert.equal(manifest.version,'game-project/6');
assert.equal(readFileSync(join(root,'scripts/game-sdk.d.ts'),'utf8'),readInstalledSdkContract().content);
const registry = JSON.parse(readFileSync(join(root,'capabilities/components.json'),'utf8'));
registry.components.push({type:'fixture:counter',label:'Counter',fields:[{name:'n',type:'number',default:0}]});
put('capabilities/components.json',registry);
const scene = JSON.parse(readFileSync(join(root,manifest.scene),'utf8'));
scene.objects.push({id:'fixture:anchor',name:'Anchor',enabled:true,parentId:null,order:scene.objects.length,components:[{id:'instance:n',type:'fixture:counter',enabled:true,data:{n:0}}]});
put(manifest.scene,scene);
mkdirSync(join(root,'prefabs'),{recursive:true});
put('prefabs/pair.prefab.json',{schemaVersion:'2.0.0-alpha.1',id:'fixture:prefab/pair',name:'Pair',rootObjectIds:['source:root'],objects:[
  {id:'source:root',name:'Root',parentId:null,enabled:true,visible:true,locked:false,order:0,components:[{id:'instance:n',type:'fixture:counter',enabled:true,data:{n:10}}]},
  {id:'source:child',name:'Child',parentId:'source:root',enabled:true,visible:true,locked:false,order:1,components:[{id:'instance:n',type:'fixture:counter',enabled:true,data:{n:20}}]},
]});
manifest.prefabs=['prefabs/pair.prefab.json'];manifest.seed=301;
manifest.modules=[{id:'fixture:world',source:'scripts/world.ts'}];
manifest.systems=['produce','inspect'].map(name=>({id:'fixture:'+name,module:'fixture:world',export:name,writable:[{object:'fixture:anchor',component:'instance:n'}],object_namespace:'spawn'}));
put('scripts/runtime.json',manifest);
const source = `import {defineSystem} from '@aigame/sdk';
const field={object:'fixture:anchor',component:'instance:n',pointer:'/n'};
const check=(ok,message)=>{if(!ok)throw Error(message)};
export const produce=defineSystem({onFixedUpdate(ctx){
 const s=ctx.getState()||{random:[]};s.random.push(ctx.randomU32());ctx.setState(s);
 ctx.writeBatch([{...field,value:ctx.tick+1}]);check(ctx.readBatch([field])[0]===ctx.tick+1,'write-after-read');
 if(ctx.tick===0){ctx.spawnTyped('spawn:one',{'instance:n':{component_type:'fixture:counter',value:{n:1}}});const ids=ctx.instantiatePrefab('fixture:prefab/pair','spawn:pair');check(Object.keys(ids).length===2,'prefab mapping');check(!ctx.queryObjects().includes('spawn:one'),'structure before callback exit');ctx.emit('fixture:event',{order:1});ctx.emit('fixture:event',{order:2});}
 if(ctx.tick===1){check(ctx.queryComponents('fixture:counter',null,256).keys.length===4,'indexed membership');const f={object:'spawn:one',component:'instance:n',pointer:'/n'};ctx.writeBatch([{...f,value:2},{...f,value:3}]);check(ctx.readField('spawn:one','instance:n','/n')===3,'batch order');ctx.addTypedComponent('spawn:one','instance:extra','fixture:counter',{n:4});check(ctx.queryComponents('fixture:counter',null,256).keys.length===4,'component before callback exit');}
 if(ctx.tick===2){ctx.removeComponent('spawn:one','instance:extra');ctx.destroy('spawn:pair');check(ctx.queryObjects().includes('spawn:pair'),'destroy before callback exit');}
}});
export const inspect=defineSystem({onEvent(event,ctx){if(event.type==='fixture:event'){const s=ctx.getState()||{events:[]};s.events.push(event.payload.order);ctx.setState(s);}},onFixedUpdate(ctx){
 check(ctx.readField('fixture:anchor','instance:n','/n')===ctx.tick+1,'system order');
 const list=ctx.queryComponents('fixture:counter',null,256);check(list.keys.length===[4,5,2][ctx.tick],'index after structure commit');list.keys.length=0;check(ctx.queryComponents('fixture:counter',null,256).keys.length===[4,5,2][ctx.tick],'detached query');if(ctx.tick===2)ctx.destroy('spawn:one');
 const s=ctx.getState()||{events:[]};check(JSON.stringify(s.events)===(ctx.tick===0?'[]':'[1,2]'),'next Tick ordered events');s.lastTick=ctx.tick;ctx.setState(s);
}});`;
put('scripts/world.ts',source);
const compiled = prepareNativeProjectDefinition(root);
assert.equal(compiled.command.systems.length,2);
const control = await build({stdin:{contents:"export {NativeProjectSession} from './studio/workspace/project-session-service.ts';export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';export {prepareNativePlayerPackage} from './studio/workspace/player-build-service.ts';",resolveDir:process.cwd(),sourcefile:'world-sdk-control.ts'},outfile:join(out,'control/main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const worker = await build({entryPoints:['studio/workspace/runtime-session-worker.ts'],outfile:join(out,'native-session-worker/worker.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const preparation = await build({entryPoints:[import.meta.filename],write:false,outfile:join(out,'preparation.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const installed = await import(pathToFileURL(join(out,'control/main.mjs')).href);
const exe=resolve('target/debug/game-runtime.exe'), player=resolve('target/debug/ai-game-player.exe');
const files = readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const inputs=[...new Set([import.meta.filename,'docs/development/contracts/N03-WORLD-SDK.md','sdk/game-sdk/game-sdk.d.ts',...Object.keys(preparation.metafile!.inputs),...Object.keys(control.metafile!.inputs),...Object.keys(worker.metafile!.inputs),...files,rust.report,...Object.keys(rust.binaries)])].filter(p=>p!=='world-sdk-control.ts');
const hashes=Object.fromEntries(inputs.map(p=>[p,hashFile(p)]));
const cases:Array<{id:string;status:string;details?:unknown;error?:string}>=[];
const artifacts:string[]=[];
const record=(name:string,value:unknown)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(value,null,2));artifacts.push(path);return path};
async function check(id:string,run:()=>Promise<unknown>){try{cases.push({id,status:'PASS',details:await run()})}catch(error){cases.push({id,status:'FAIL',error:String(error instanceof Error?error.stack:error)})}}
let reference:unknown, checkpointAtOne:unknown;
await check('installed-sdk-structure-batches-events-rng-independent-replay',async()=>{
 const checkpoints=[];
 for(let repeat=0;repeat<2;repeat++){
  const session=await installed.NativeProjectSession.open(root,exe,{observe:true});
  try{const first=await session.advance([[]]);assert.equal(first.failure,null,JSON.stringify(first.failure));const atOne=await session.checkpoint();if(repeat===0)checkpointAtOne=atOne;const result=await session.advance([[],[]]);assert.equal(result.failure,null,JSON.stringify(result.failure));assert.equal(result.next_tick,3);const checkpoint=await session.checkpoint();assert(!checkpoint.objects.some((id:string)=>id.startsWith('spawn:')));checkpoints.push(checkpoint);record('replay-'+repeat,{first,atOne,result,checkpoint});}
  finally{await session.close()}
 }
 assert.deepEqual(checkpoints[0],checkpoints[1]);reference=checkpoints[0];return {replays:2,ticks:3,manifest:manifest.version,sdk:'game-sdk/2'};
});
await check('fresh-process-checkpoint-replays-pending-events-and-rng',async()=>{
 assert(checkpointAtOne);assert(reference);const session=await installed.NativeProjectSession.open(root,exe,{observe:true});
 try{await session.restore(checkpointAtOne);const result=await session.advance([[],[]]);assert.equal(result.failure,null);const checkpoint=await session.checkpoint();assert.deepEqual(checkpoint,reference);return {artifact:record('restored',{result,checkpoint}),tick:3};}
 finally{await session.close()}
});
await check('ordinary-studio-worker-commits-the-same-world',async()=>{
 const commands=new installed.StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:exe,playerExecutablePath:player});
 try{const started=await commands.executeAsync('runtime.start',{ticks:3,continuous:false});assert.equal(started.runtime!.status,'paused');assert.equal(started.runtime!.tick,3);const trace=(await commands.executeAsync('runtime.read_trace',{components:[{object:'fixture:anchor',component:'instance:n'}]})).data;assert.equal(trace.observation.failed,false);return {trace:record('studio-trace',trace)};}
 finally{await commands.executeAsync('runtime.stop',{});commands.dispose();await installed.NativeSessionHost.shutdownIdleWorkers()}
});
await check('ordinary-player-package-actually-executes-sdk-three-ticks',async()=>{
 const prepared=installed.prepareNativePlayerPackage(root,{id:project.manifest.id,name:'Neutral World',version:'1'},project.manifest.entry.scene,'0.4.0-preview.1');const path=record('player-package',prepared.payload);
 const run=spawnSync(player,['--package',path,'--verify'],{encoding:'utf8',timeout:30000,windowsHide:true});record('player-process',{status:run.status,stdout:run.stdout,stderr:run.stderr});assert.equal(run.status,0,run.stderr);const report=JSON.parse(run.stdout);assert.equal(report.ok,true);assert.equal(report.ticksExecuted,3);return report;
});
for(const [id,ending,code] of [
 ['exception',"throw Error('N03_EXPLICIT_FAILURE')",'SDK_SYSTEM_FAILED'],
 ['timeout','while(true){}','SDK_EXECUTION_TIMEOUT'],
 ['async-leftover','(async()=>{await 0})()','SDK_ASYNC_UNSUPPORTED'],
] as const)await check('ordinary-failed-tick-'+id,async()=>{
 const failSource=`import {defineSystem} from '@aigame/sdk';export const produce=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:anchor','instance:n','/n',99);ctx.spawnTyped('spawn:temporary',{});ctx.setState({changed:true});ctx.randomU32();ctx.emit('fixture:pending',{n:1});}});export const inspect=defineSystem({onFixedUpdate(ctx){${ending};}});`;
 put('scripts/world.ts',failSource);record('failure-source-'+id,{source:failSource,code});
 const session=await installed.NativeProjectSession.open(root,exe,{observe:true});
 try{const before=await session.checkpoint(),result=await session.advance([[],[]]);record('failed-'+id,{before,result,after:await session.checkpoint()});assert(result.failure);assert.equal(result.failure.code,code);assert.equal(result.failure.source,'scripts/world.ts');assert.equal(result.failure.system,'fixture:inspect');assert.equal(result.next_tick,0);assert.deepEqual(await session.checkpoint(),before);await assert.rejects(session.advance([[]]),{code:'NATIVE_LIFECYCLE_FAILED'});
 const prepared=installed.prepareNativePlayerPackage(root,{id:project.manifest.id,name:'Neutral World',version:'1'},project.manifest.entry.scene,'0.4.0-preview.1');const packagePath=record('failed-player-package-'+id,prepared.payload);const run=spawnSync(player,['--package',packagePath,'--verify'],{encoding:'utf8',timeout:30000,windowsHide:true});record('failed-player-'+id,{exit:run.status,stdout:run.stdout,stderr:run.stderr});assert.equal(run.status,1);assert(run.stderr.includes(code));assert(run.stderr.includes('fixture:inspect'));return {code,rollback:'components/structure/system state/events/RNG',failedContinuationRejected:true,playerRejected:true};}
 finally{await session.close();put('scripts/world.ts',source)}
});
const changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h);
const status=cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS':'FAIL';
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-world-sdk-ordinary/1',task:'N03-01',status,cases,hashes,changedInputs,artifactHashes:Object.fromEntries(artifacts.map(p=>[p,hashFile(p)])),rust:rust.report,referenceProduced:!!reference,performanceQualification:'NOT_RUN',physicalPresentation:'NOT_RUN'},null,2));
console.log(JSON.stringify({out,status,cases}));assert.equal(status,'PASS');
