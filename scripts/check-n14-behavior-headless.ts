import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {behaviorFixture,assertLifecycleState} from './check-n14-behavior-fixture.mjs';
const [binaryArg,attempt]=process.argv.slice(2);assert(binaryArg&&attempt);
const binary=resolve(binaryArg),out=resolve('artifacts/engine-product/N14/09-behavior-lifecycle','headless-'+attempt),root=join(out,'project');mkdirSync(root,{recursive:true});behaviorFixture(root);
const rows:unknown[]=[];let host:Awaited<ReturnType<typeof NativeSessionHost.open>>|undefined;
const open=()=>NativeSessionHost.open(root,binary,{observe:true,persistence:{root:join(out,'saves'),gameId:'fixture:life'}});
function state(value:any):any{if(value?.state?.systems?.['fixture:control'])return value.state.systems['fixture:control'];for(const v of Object.values(value??{}))if(v&&typeof v==='object'){const found=state(v);if(found)return found;}return null;}
async function advance(action:number){const r=await host!.advancePersistent([[{action:'input:life',phase:'value',value:action}]]);assert.notEqual(r.status,'failed');assert(r.segments.every(s=>s.failure===null));assert(r.persistence.every(p=>p.status!=='failed'));return r;}
async function settle(){for(let i=0;i<6;i++)await advance(0);}
try{
 host=await open();await settle();
 for(const action of [1,2,3,4,5,6,7]){const receipt=await advance(action);await settle();rows.push({action,receipt,state:state(await host.checkpoint())});}
 assertLifecycleState(assert,state(await host.checkpoint()),2);
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});host=await open();
 assert.equal((await advance(8)).status,'replaced');await settle();await advance(9);await settle();assertLifecycleState(assert,state(await host.checkpoint()),4);
 const checkpoint=await host.checkpoint();await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,binary,binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),rows,checkpoint,exitLoad:true,residency:host.residency},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:rows.length+1}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:(error as Error).stack,rows},null,2));throw error;}
finally{await host?.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
