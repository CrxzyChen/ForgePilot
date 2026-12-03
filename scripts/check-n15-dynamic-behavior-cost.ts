import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {compositionState} from './n15-dynamic-behavior-source.mjs';

// Cold diagnostic sampling of the authored workload; deliberately not a benchmark.
const [binaryArg,rootArg,attempt]=process.argv.slice(2);assert(binaryArg&&rootArg&&attempt);
const binary=resolve(binaryArg),root=resolve(rootArg),out=resolve('artifacts/engine-product/N15/03-dynamic-behaviors','cost-'+attempt);
mkdirSync(out,{recursive:true});const rows:unknown[]=[];
const host=await NativeSessionHost.open(root,binary,{observe:true,observeSystemCost:true,persistence:{root:join(out,'saves'),gameId:'fixture:pause'}});
try {
 for(let tick=0;tick<30;tick++){
  const result=await host.advance([[]]);assert.equal(result.failure,null);assert.equal(result.ticks.length,1);
  const receipt=result.ticks[0] as {world:{objects:Array<[string,boolean]>;components:unknown[]};state:{behavior:{source:{templates:unknown[]};facts:{live:Record<string,unknown>;targets:Record<string,unknown>;pending:unknown[];next_generation:number}};pending_events:unknown[]}};
  // Ordinary observation deliberately omits internal lifetime ownership. Use
  // the existing cold save boundary, never widen the public Tick projection.
  assert.equal((await host.savePersistent('observation')).status,'saved');
  const behavior=compositionState(JSON.parse(readFileSync(join(out,'saves/observation.json'),'utf8'))).dynamic?.behavior;
  assert(behavior);assert.equal(behavior.source.templates.length,2);
  assert.equal(Object.keys(behavior.facts.targets).length,Object.keys(behavior.facts.live).length);
  const objects=receipt.world.objects.filter(([id])=>id.startsWith('wave:'));
  rows.push({tick,definitions:behavior.source.templates.length,live:Object.keys(behavior.facts.live).length,cumulativeCreated:behavior.facts.next_generation-1,
   committedStructure:{spawned:objects.filter(([,live])=>live).length,destroyed:objects.filter(([,live])=>!live).length},
   lifecycle:{pending:behavior.facts.pending.length,pendingJsonBytes:Buffer.byteLength(JSON.stringify(behavior.facts.pending))},
   events:{pending:receipt.state.pending_events.length,jsonBytes:Buffer.byteLength(JSON.stringify(receipt.state.pending_events))},
   committedComponents:receipt.world.components.length,work:result.work,systemCost:result.system_cost});
 }
 const values=rows as Array<{live:number;cumulativeCreated:number;committedStructure:{spawned:number;destroyed:number};lifecycle:{pending:number;pendingJsonBytes:number};events:{pending:number;jsonBytes:number}}>;
 assert.equal(Math.max(...values.map(r=>r.live)),128);assert.equal(values.at(-1)!.cumulativeCreated,640);
 assert.equal(values.reduce((n,r)=>n+r.committedStructure.spawned,0),640);assert.equal(values.reduce((n,r)=>n+r.committedStructure.destroyed,0),512);
 assert.equal(values.at(-1)!.lifecycle.pending,0);
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
 const peaks={live:128,spawnedPerTick:Math.max(...values.map(r=>r.committedStructure.spawned)),destroyedPerTick:Math.max(...values.map(r=>r.committedStructure.destroyed)),lifecycleRecords:Math.max(...values.map(r=>r.lifecycle.pending)),lifecycleJsonBytes:Math.max(...values.map(r=>r.lifecycle.pendingJsonBytes)),events:Math.max(...values.map(r=>r.events.pending)),eventJsonBytes:Math.max(...values.map(r=>r.events.jsonBytes))};
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),root,rows,peaks,scope:'Separate definition/live/committed structure/lifecycle/event observations for the real authored workload. Cold diagnostics include observation overhead; no frame-time, allocation, memory or device qualification.'},null,2)+'\n');
 console.log(JSON.stringify({status:'PASS',out,ticks:rows.length,peaks}));
}finally{await host.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
