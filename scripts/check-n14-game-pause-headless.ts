import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {pauseFixture,pauseState,assertPauseState} from './check-n14-game-pause-fixture.mjs';
const [binaryArg,attempt]=process.argv.slice(2);assert(binaryArg&&attempt);
const binary=resolve(binaryArg),out=resolve('artifacts/engine-product/N14/10-game-pause','headless-'+attempt),root=join(out,'project');mkdirSync(root,{recursive:true});pauseFixture(root);
const rows:unknown[]=[];let host:Awaited<ReturnType<typeof NativeSessionHost.open>>|undefined;
const open=()=>NativeSessionHost.open(root,binary,{observe:true,persistence:{root:join(out,'saves'),gameId:'fixture:pause'}});

async function advance(action:number){const r=await host!.advancePersistent([[{action:'input:menu',phase:'value',value:action}]]);assert.notEqual(r.status,'failed',JSON.stringify(r));assert(r.segments.every(s=>s.failure===null),JSON.stringify(r));assert(r.persistence.every(p=>p.status!=='failed'),JSON.stringify(r.persistence));return r;}
async function settle(){for(let i=0;i<6;i++)await advance(0);}
try{
 host=await open();await settle();
 for(const action of [1,2,3,4,5]){const receipt=await advance(action);await settle();rows.push({action,receipt,state:pauseState(await host.checkpoint())});}
 assertPauseState(assert,pauseState(await host.checkpoint()),false);
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});host=await open();
 assert.equal((await advance(6)).status,'replaced');await settle();assert.equal((await advance(8)).status,'replaced');await settle();await advance(1);await settle();await advance(7);await settle();assertPauseState(assert,pauseState(await host.checkpoint()),true);
 const checkpoint=await host.checkpoint();await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,binary,binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),rows,checkpoint,exitLoad:true,residency:host.residency},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:rows.length+1}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:(error as Error).stack,rows},null,2));throw error;}
finally{await host?.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
