import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const baseline=process.argv.includes('--baseline');
const binding='artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json';
const binary=readJson(binding).executables.find(x=>x.name==='game-runtime');assert.equal(hashFile(binary.path),binary.sha256);
const base=resolve('artifacts/engine-functional/r18-pose-projection-overlap');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'checks-')),files=[],rows=[];
const raw=join(out,'observations.json');files.push(raw);const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-overlap',metafile:true,logLevel:'silent'});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
async function check(mode){
 const directory=join(out,mode);mkdirSync(directory);
 const fixture=createControllerProjectFixture(directory),client=new NativeRuntimeClient({projectRoot:fixture.root,executable:binary.path});
 const read=client.requestDecoded.bind(client);let armed=false,requests=0,accepted=0,latest,host;const events=[];
 const arrived=deferred(),release=deferred();
 client.requestDecoded=async(command,decode,installed)=>{
  if(!armed)return read(command,decode,installed);
  events.push('pose-request');requests++;latest=structuredClone(installed.command.request.actors);
  if(mode==='pose-failure'||mode==='both-fail')throw Error('CONTROLLED_POSE_READ_FAILURE');
  const value=await read(command,decode,installed);events.push('pose-reply');
  if(mode==='close'){arrived.resolve();await release.promise;}
  return value;
 };
 const ports={...sessionProjectionFactories,controllerRender(...args){
  const port=sessionProjectionFactories.controllerRender(...args);
  if(mode==='serial-port')Object.defineProperty(port,'poseRequestsBeforeUpdate',{value:false});
  const update=port.update.bind(port),accept=port.acceptControllerPacket.bind(port);
  port.update=(...args)=>{if(!armed)return update(...args);events.push('projection-start');
   if(mode==='projection-failure'||mode==='both-fail')throw Error('CONTROLLED_PROJECTION_FAILURE');
   update(...args);events.push('projection-end');};
  port.acceptControllerPacket=(...args)=>{if(armed){accepted++;events.push('pose-accept');}return accept(...args);};
  return port;
 }};
 try{
  host=await NativeProjectSession.open(fixture.root,binary.path,{render:true,client,collectCommitLedger:true},ports);armed=true;
  if(mode==='normal'||mode==='serial-port'||mode==='batched'){
   const batches=mode==='batched'?[1,3,8,1,8]:Array(mode==='normal'?260:16).fill(1);let tick=0;
   for(const count of batches){
    tick+=count;const begin=events.length;assert.equal((await host.advance(Array.from({length:count},()=>[]))).failure,null);
    const actual=events.slice(begin),prefix=mode==='serial-port'?['projection-start','projection-end','pose-request']:['pose-request','projection-start','projection-end'];
    assert.deepEqual(actual,[...prefix,'pose-reply','pose-accept']);
    const frame=host.renderSnapshot(1,tick);assert.equal(frame.tick,tick);
    if(mode==='batched'||[1,8,16,121,135,241,260].includes(tick))assert.deepEqual(frame.payload.controller.observation,await host.observeAnimationPosesNative(latest));
   }
   assert.equal(requests,batches.length);assert.equal(accepted,batches.length);assert.equal(host.commitLedger.commits.length,tick);
  }else if(mode==='close'){
   const advancing=host.advance([[]]).then(()=>({success:true}),e=>({error:e.code??e.message}));
   await arrived.promise;const closing=host.close();release.resolve();const result=await advancing;await closing;
   assert.equal(result.error,'NATIVE_LIFECYCLE_CLOSED');assert.equal(accepted,0);
  }else{
   const expected=mode==='pose-failure'?'CONTROLLED_POSE_READ_FAILURE':'CONTROLLED_PROJECTION_FAILURE';
   await assert.rejects(host.advance([[]]),e=>e.message===expected);
   assert.equal(accepted,0);assert.equal(host.renderSnapshot(1,1),undefined);
   assert.equal(host.commitLedger.commits.length,1);assert.equal(host.commitLedger.status,'INVALID');
   await assert.rejects(host.advance([[]]));
  }
  rows.push({mode,requests,accepted,events,ledger:host.commitLedger});save();
 }finally{release.resolve();if(host)await host.close();else await client.dispose();await client.closed;files.push(...walk(fixture.root));}
 assert.equal(client.residency.childProcesses,0);assert.equal(client.residency.activeRequests,0);assert.equal(client.residency.queuedRequests,0);
 return{mode,requests,accepted,closed:true,events:events.length};
}
await runEngineGate('R18','r18-engine-qualification/1',baseline?'pose-projection-overlap-baseline':'pose-projection-overlap','SAME_COMMITTED_TICK_POSE_READ_PROJECTION_ORDER_AND_FAILURES',[
 {id:'installed32actor260tick-request-overlaps-conversion-and-full-pose-parity',run:()=>check('normal')},
 {id:'bounded-batches-keep-one-final-committed-pose-request',run:()=>check('batched')},
 {id:'undeclared-port-retains-original-serial-order-and-values',run:()=>check('serial-port')},
 {id:'projection-failure-does-not-accept-prefetched-pose',run:()=>check('projection-failure')},
 {id:'pose-read-failure-retains-failed-session-and-commit-prefix',run:()=>check('pose-failure')},
 {id:'projection-error-keeps-priority-over-prefetched-read-error',run:()=>check('both-fail')},
 {id:'close-during-pose-read-prevents-publication-and-retires',run:()=>check('close')},
],[process.argv[1],binding,binary.path,'docs/testing/R18-POSE-PROJECTION-OVERLAP-v1.json',...Object.keys(deps.metafile.inputs)],()=>files);
