import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {gameFlowFixture} from './check-n14-game-flow-fixture.mjs';
const [binaryArg,attempt]=process.argv.slice(2);assert(binaryArg&&attempt);
const binary=resolve(binaryArg),out=resolve('artifacts/engine-product/N14/08-scene-state-handoff','headless-'+attempt),root=join(out,'project');mkdirSync(root,{recursive:true});gameFlowFixture(root);
const rows:unknown[]=[];let host:Awaited<ReturnType<typeof NativeSessionHost.open>>|undefined;
const open=()=>NativeSessionHost.open(root,binary,{observe:true,persistence:{root:join(out,'saves'),gameId:'fixture:flow'}});
const flow=(checkpoint:any)=>checkpoint.state?.persistence?.game_flow ?? checkpoint.checkpoint?.state?.persistence?.game_flow;
try{
 host=await open();
 for(const [action,expected]of [[1,{coins:7,health:3,stage:1}],[2,{coins:7,health:20,stage:2}],[3,{coins:0,health:10,stage:0}],[4,{coins:19,health:8,stage:4}],[5,{coins:19,health:8,stage:4}],[6,{coins:19,health:8,stage:4}]] as const){
  const receipt=await host.advancePersistent([[{action:'input:flow',phase:'value',value:action}]]);assert.notEqual(receipt.status,'failed');assert(receipt.segments.every(s=>s.failure===null));assert(receipt.persistence.every(r=>r.status!=='failed'));
  const checkpoint=await host.checkpoint();assert.deepEqual(flow(checkpoint).values,expected);rows.push({action,status:receipt.status,receipt,flow:flow(checkpoint)});
  const released=await host.advancePersistent([[{action:'input:flow',phase:'value',value:0}]]);assert.notEqual(released.status,'failed');
 }
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});host=await open();
 // Mailbox saves use their scene-aware v2 container. Re-enter through the same
 // game requestLoad path; the explicit host v1 snapshot API is a different contract.
 const loaded=await host.advancePersistent([[{action:'input:flow',phase:'value',value:7}]]);assert.equal(loaded.status,'replaced');assert(loaded.persistence.every(r=>r.status!=='failed'));assert.deepEqual(flow(await host.checkpoint()).values,{coins:19,health:8,stage:4});
 const step=await host.advancePersistent([[{action:'input:flow',phase:'value',value:8}]]);assert.notEqual(step.status,'failed');assert(step.segments.every(s=>s.failure===null));
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,binary,binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),rows,exitLoad:true,residency:host.residency},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:rows.length+1}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:(error as Error).stack,rows},null,2));throw error;}
finally{await host?.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
