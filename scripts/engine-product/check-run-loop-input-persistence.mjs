import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeRunLoopSessionClient} from '../../studio/runtime-host/adapters/native-run-loop-session-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const buildPath=resolve(process.argv[2]),built=read(buildPath);
assert.equal(built.status,'PASS');
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const output=mkdtempSync(resolve('artifacts/engine-product/N08/run-loop-input-persistence-'));
const artifacts=[],options={render:true,collectCommitLedger:true,runLoop:{version:'native-run-loop/1'}};
const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(join(dir,entry.name)):[join(dir,entry.name)]);
const save=(name,value)=>{const p=join(output,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);};
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function fixture(name){
  const base=join(output,name),manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(base,'settings'),engineVersion:'test'});
  const project=manager.createProject({parentDirectory:base,directoryName:'project',name,preset:'empty-2d',initializeGit:false});manager.closeProject();
  cpSync(resolve('fixtures/r10/native-render-2d'),project.root,{recursive:true});
  const path=join(project.root,'scripts/runtime.json'),manifest=read(path);
  manifest.persistence='native-persistence-mailbox/1';manifest.input_actions['input:control']='number';writeFileSync(path,JSON.stringify(manifest));
  writeFileSync(join(project.root,'scripts/movement.ts'),`export const movement={onFixedUpdate(ctx){
    const state=ctx.getState()??{};if(state.request)ctx.takePersistenceResult(state.request);
    let request=null;if(ctx.tick===0)request=ctx.requestSave('campaign');
    const command=ctx.readInput('input:control')??0;
    if(command!==state.command){
      if(command===1)request=ctx.requestLoad('campaign');
      if(command===2)request=ctx.requestLoad('missing');
      if(command===3)request=ctx.requestSave('again');
    }
    ctx.setState({command,request});
    ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')??0);
  }};`);
  return{root:project.root,storage:join(base,'saves')};
}
async function open(name,worker=false,configure=()=>{}){
  const paths=fixture(name),store=new PlayerSaveStore(paths.storage,'fixture:autonomous');
  configure(paths.root);
  const client=worker?undefined:new NativeRunLoopSessionClient({projectRoot:paths.root,executable});
  let session;
  try{session=worker?await NativeSessionHost.open(paths.root,executable,{...options,persistence:{root:paths.storage,gameId:'fixture:autonomous'}}):
    await NativeProjectSession.open(paths.root,executable,{...options,client});}
  catch(error){await client?.dispose();throw error;}
  const commits=[],pauses=[],failures=[];if(worker)session.installRunLoopConsumer({commit:c=>commits.push(c),paused:p=>pauses.push(p),failed:e=>failures.push(e)});
  const result={...paths,store,client,session,commits,pauses,failures,worker,pid:session.pid};
  try{await session.prepareRunLoop();return result;}catch(error){await close(result,true);throw error;}
}
const input=(value,action='input:move')=>({action,phase:'value',value});
const service=s=>s.worker?s.session.serviceRunLoopPersistence():s.session.serviceRunLoopPersistence(s.store);
async function close(s,failed=false){
  try{await s.session.close();}catch(error){if(!failed)throw error;}
  if(s.worker)assert.deepEqual(s.session.residency,{worker:0,native:0,requests:0});
  else{assert(Object.values(s.session.transportResidency).every(v=>v===0));assert(Object.values(s.client.streamResidency).every(v=>v===0));}
  assert.throws(()=>process.kill(s.pid,0),/ESRCH/);
}
async function tick(s){const result=await s.session.stepRunLoop();if(result)assert.equal(result.summary.failure,null,JSON.stringify(result.summary.failure));return result;}
const cases=[];
const until=async predicate=>{for(let i=0;i<600;i++){if(predicate())return;await delay(5);}throw Error('Expected native boundary did not arrive.');};
cases.push({id:'continuous-worker-pauses-for-host-io-and-resumes-with-native-input-targets',async run(){
  const s=await open('continuous-persistence',true);try{
    await s.session.resumeRunLoop();await until(()=>s.pauses.length===1||s.failures.length);
    assert.equal(s.failures.length,0);assert.equal(s.pauses[0].status,'persistence');assert.equal(s.session.tick,1);
    await delay(40);assert.equal(s.session.tick,1,'no following Tick before host I/O');
    const pending=await s.session.queueRunLoopInput(input(5),false,5);
    const saved=await service(s);assert.deepEqual(saved.requeued[0].previous,pending);
    await s.session.resumeRunLoop();await until(()=>s.session.tick>=6||s.failures.length);await s.session.pauseRunLoop();
    assert.equal(s.failures.length,0);assert(s.commits.some(c=>c.summary.start_tick===5&&c.inputs.some(i=>i.token===saved.requeued[0].current.token)));
    const load=await s.session.queueRunLoopInput(input(1,'input:control'));
    const old=await s.session.queueRunLoopInput(input(9),false,load.tick+3);
    await s.session.resumeRunLoop();await until(()=>s.pauses.length===2||s.failures.length);
    const loaded=await service(s);assert.equal(loaded.status,'replaced');assert.deepEqual(loaded.cancelled,[old]);assert.equal(s.session.tick,1);
    await s.session.resumeRunLoop();await until(()=>s.session.tick>=3||s.failures.length);await s.session.pauseRunLoop();
    assert.equal(s.failures.length,0);save('continuous',{saved,loaded,pauses:s.pauses});
    return{automaticPauses:2,noTickAwaitingIo:true,oldWorldInputCancelled:true,resumedAfterRestore:true};
  }finally{await close(s);}
}});
function physical(root,dim){
  const put=(p,v)=>writeFileSync(join(root,p),JSON.stringify(v));
  const axes=dim==='2d'?['x','y']:['x','y','z'],vector=(x,other=x)=>Object.fromEntries(axes.map(a=>[a,a==='x'?x:other]));
  const manifest=read(join(root,'scripts/runtime.json'));
  put(manifest.registry,{schemaVersion:'2.0.0-alpha.1',components:[]});
  Object.assign(manifest,{version:dim==='2d'?'game-project/6':'game-project/7',persistence:'native-persistence-mailbox/2',prefabs:[],
    builtin_components:[`core:transform${dim}`,`physics:collider${dim}`,`physics:rigidbody${dim}`],
    physics:{version:'native-scene-physics/1',dimension:dim,gravity:axes.map(()=>0),capacity:8,layers:[{name:'solid',collidesWith:['solid']}]}});
  manifest.systems[0].writable=[{object:'fixture:body',component:'instance:t'}];put('scripts/runtime.json',manifest);
  put('scenes/main.game.json',{schemaVersion:'2.0.0-alpha.1',id:'fixture:scene',name:'Physical save',space:dim,objects:[{
    id:'fixture:body',name:'Body',enabled:true,parentId:null,order:0,components:[
      {id:'instance:t',type:`core:transform${dim}`,enabled:true,data:{position:vector(.1,0),rotation:dim==='2d'?0:vector(0),scale:vector(1)}},
      {id:'instance:c',type:`physics:collider${dim}`,enabled:true,data:{shape:'box',size:vector(1),offset:vector(0),isTrigger:false,layer:'solid'}},
      {id:'instance:r',type:`physics:rigidbody${dim}`,enabled:true,data:{bodyType:'dynamic',velocity:vector(1,0),gravityScale:1,mass:1,linearDamping:0}},
    ]}]});
  const p=join(root,'scripts/movement.ts');writeFileSync(p,readFileSync(p,'utf8').replace("ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')??0);",''));
}
for(const dim of ['2d','3d'])cases.push({id:'physical-'+dim+'-save-restores-solver-state-and-cancels-old-targets',async run(){
  const s=await open('physical-'+dim,false,root=>physical(root,dim));try{
    const keys=[{object:'fixture:body',component:'instance:t'}];
    await tick(s);const saved=s.session.observe(keys).components;await service(s);
    assert.equal(s.store.read('campaign').dataVersion,3);
    await tick(s);const continued=s.session.observe(keys).components;await tick(s);
    const load=await s.session.queueRunLoopInput(input(1,'input:control'));
    const old=await s.session.queueRunLoopInput(input(7),false,load.tick+3);await tick(s);
    const report=await service(s);assert.equal(report.status,'replaced');assert.deepEqual(report.cancelled,[old]);
    assert.deepEqual(s.session.observe(keys).components,saved);
    await tick(s);assert.deepEqual(s.session.observe(keys).components,continued);
    return{dimension:dim,physicalSaveVersion:3,restoredPoseExact:true,nextSolverStepExact:true};
  }finally{await close(s);}
}});
cases.push({id:'worker-scene-replacement-publishes-new-metadata-and-cancels-old-inputs',async run(){
  const s=await open('scene',true,root=>{
    const p=join(root,'scripts/runtime.json'),manifest=read(p);manifest.persistence='native-persistence-mailbox/2';
    writeFileSync(p,JSON.stringify(manifest));
    const next=structuredClone(manifest);next.modules[0].source='scripts/next.ts';
    writeFileSync(join(root,'scripts/next.json'),JSON.stringify(next));
    writeFileSync(join(root,'scripts/movement.ts'),`export const movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.requestScene('fixture:next');}};`);
    writeFileSync(join(root,'scripts/next.ts'),`export const movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',42);}};`);
    writeFileSync(join(root,'scripts/scenes.json'),JSON.stringify({version:'native-scene-catalog/1',scenes:{'fixture:next':{manifest:'scripts/next.json'}}}));
  });try{
    const old=await s.session.queueRunLoopInput(input(5),false,4);await tick(s);
    const report=await service(s);assert.equal(report.status,'replaced');assert.equal(report.persistence[0].status,'switched');
    assert.deepEqual(report.cancelled,[old]);assert.equal(s.session.selectedSceneId,'fixture:next');assert.equal(s.session.tick,0);
    await s.session.prepareRunLoop();const next=await tick(s);assert.equal(next.summary.next_tick,1);assert.equal(next.inputs.length,0);
    return{scene:'fixture:next',newWorldTick:1,oldInputCancelled:true};
  }finally{await close(s);}
}});
for(const worker of [false,true]){
  const label=worker?'worker':'session';
  cases.push({id:label+'-explicit-target-order-save-requeue-and-release-ownership',async run(){
    const s=await open(label+'-targets',worker);try{
      const late=await s.session.queueRunLoopInput(input(7),false,5);
      const release=await s.session.queueRunLoopInput(input(0),true,3);
      const immediate=await s.session.queueRunLoopInput(input(2));assert.equal(immediate.tick,0);
      await assert.rejects(s.session.queueRunLoopInput(input(1),false,64),e=>e.code==='RUN_INPUT_TARGET');
      const first=await tick(s);assert.deepEqual(first.inputs,[immediate]);assert.equal(first.summary.next_tick,1);
      const report=await service(s);assert.equal(report.status,'handled');assert.equal(report.persistence[0].status,'saved');
      assert.deepEqual(report.requeued.map(i=>i.previous),[release,late]);
      for(const row of report.requeued){assert.notEqual(row.current.token,row.previous.token);assert.equal(row.current.tick,row.previous.tick);
        assert.deepEqual(row.current.input,row.previous.input);assert.equal(row.current.release,row.previous.release);}
      assert.equal((await service(s)).persistence.length,0,'handled request must not write twice');
      await assert.rejects(s.session.queueRunLoopInput(input(1),false,0),e=>e.code==='RUN_INPUT_TARGET');
      const observed=[];
      for(let at=1;at<6;at++){const c=await tick(s);assert.equal(c.summary.start_tick,at);observed.push(...c.inputs);}
      assert.deepEqual(observed,report.requeued.map(i=>i.current));
      assert.equal(s.session.tick,6);save(label+'-targets',report);
      return{explicit:[0,3,5],sameTickStable:true,requeued:2,releasePreserved:true,saveOnce:true};
    }finally{await close(s);}
  }});
  cases.push({id:label+'-load-replaces-world-and-cancels-only-old-pending-inputs',async run(){
    const s=await open(label+'-load',worker);try{
      await tick(s);await service(s);await tick(s);
      const load=await s.session.queueRunLoopInput(input(1,'input:control'));
      const future=await s.session.queueRunLoopInput(input(9),false,load.tick+4);
      const c=await tick(s);assert.deepEqual(c.inputs,[load]);
      const report=await service(s);assert.equal(report.status,'replaced');assert.equal(report.persistence[0].status,'loaded');
      assert.notEqual(report.initial.session,report.final.session);assert.equal(report.final.tick,1);assert.equal(s.session.tick,1);
      assert.deepEqual(report.cancelled,[future]);assert.deepEqual(report.requeued,[]);
      await s.session.prepareRunLoop();const fresh=await s.session.queueRunLoopInput(input(0),true);
      const next=await tick(s);assert.equal(next.summary.start_tick,1);assert.deepEqual(next.inputs,[fresh]);
      if(worker){assert.equal(s.session.identity.session,report.final.session);assert(s.session.renderSnapshot(0,0).payload);}
      save(label+'-load',report);return{replaced:true,oldInputCancelled:true,freshReleaseApplied:true};
    }finally{await close(s);}
  }});
}
cases.push({id:'missing-and-known-save-failure-preserve-targets-and-deliver-outcome',async run(){
  const s=await open('io-outcomes');try{
    await tick(s);await service(s);
    for(const [value,expected]of [[2,'missing'],[3,'failed']]){
      const control=await s.session.queueRunLoopInput(input(value,'input:control'));
      const pending=await s.session.queueRunLoopInput(input(8),false,control.tick+2);
      await tick(s);
      const report=await s.session.serviceRunLoopPersistence(value===3?undefined:s.store);
      assert.equal(report.persistence[0].status,expected);assert.deepEqual(report.requeued[0].previous,pending);
      for(let at=s.session.tick;at<=pending.tick;at++)await tick(s);
      assert.equal((await service(s)).persistence.length,0);
    }
    return{missingContinues:true,knownIoFailureContinues:true,targetsUnchanged:true};
  }finally{await close(s);}
}});
cases.push({id:'restore-pending-request-yields-zero-ticks-and-services-installed-schema',async run(){
  const s=await open('zero-tick');try{
    await tick(s);const checkpoint=await s.session.checkpoint();await s.session.restore(checkpoint);
    await s.session.prepareRunLoop();const before=s.session.tick;
    assert.equal(await tick(s),undefined);assert.equal(s.session.tick,before);
    const report=await service(s);assert.equal(report.persistence[0].status,'saved');
    assert.equal((await tick(s)).summary.start_tick,before);
    return{zeroTickPause:true,saved:true,continued:true};
  }finally{await close(s);}
}});
cases.push({id:'partial-re-admission-fails-closed-after-real-save-without-pretending-rollback',async run(){
  const s=await open('partial-requeue');try{
    await s.session.queueRunLoopInput(input(4),false,4);await s.session.queueRunLoopInput(input(5),false,5);await tick(s);
    const original=s.client.input.bind(s.client);let calls=0;
    s.client.input=async(...args)=>{if(++calls===2)throw Error('INJECTED_READMISSION_FAILURE');return original(...args);};
    await assert.rejects(service(s),/INJECTED_READMISSION_FAILURE/);
    assert.equal(s.store.read('campaign').status,'loaded');
    assert.notEqual(s.session.commitLedger.status,'COMPLETE');await assert.rejects(s.session.resumeRunLoop());
    return{oneInputReadmittedBeforeFailure:true,saveRemainsReal:true,sessionRetired:true};
  }finally{await close(s,true);}
}});
cases.push({id:'retirement-during-checkpoint-prevents-a-new-save-write',async run(){
  const s=await open('retire-save');try{
    await tick(s);const original=s.client.request.bind(s.client);let entered,release;
    const reached=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
    s.client.request=async(...args)=>{const result=await original(...args);if(args[0].op==='checkpoint'){entered();await gate;}return result;};
    const saving=service(s);void saving.catch(()=>{});
    await Promise.race([reached,saving.then(()=>{throw Error('Persistence returned without the expected checkpoint.');}),
      delay(5000,undefined,{ref:false}).then(()=>{throw Error('Checkpoint interception timed out.');})]);
    const closing=s.session.close();void closing.catch(()=>{});release();
    await assert.rejects(saving);await Promise.allSettled([closing]);assert.equal(s.store.read('campaign').status,'missing');
    return{writePrevented:true,retirementJoined:true};
  }finally{await close(s,true);}
}});
cases.push({id:'malformed-zero-tick-persistence-pause-retires-before-host-io',async run(){
  for(const pending of [null,[],[{id:'save:0',operation:'scene',scene:'fixture:next',system:'fixture:movement',outcome:null}]]){
    const s=await open('invalid-pause-'+String(artifacts.length));
    try{
      Object.defineProperty(s.session,'runLoopPause',{get:()=>({status:'persistence',pending})});
      await assert.rejects(service(s),e=>e.code==='NATIVE_RUN_LOOP_PERSISTENCE');
      assert.equal(s.store.read('campaign').status,'missing');
      assert.notEqual(s.session.commitLedger.status,'COMPLETE');
      save('invalid-pause-'+artifacts.length,{pending,rejected:true});
    }finally{await close(s,true);}
  }
  return{invalidPauses:3,noIo:true,allRetired:true};
}});
try{
  await runEngineGate('N08','engine-product-development/1','run-loop-input-persistence','BASELINE',cases.map(c=>({...c,async run(){
    console.log('START '+c.id);try{const result=await c.run();console.log('PASS '+c.id);return result;}
    catch(error){console.log('FAIL '+c.id+' '+String(error));throw error;}
  }})),
    [...Object.keys(deps.metafile.inputs).map(p=>resolve(p)),buildPath,executable,
      resolve('studio/workspace/runtime-session-worker.ts'),resolve('docs/development/contracts/N08-RUN-LOOP-CONTROLLER.json')],()=>files(output));
}finally{await NativeSessionHost.shutdownIdleWorkers();}
