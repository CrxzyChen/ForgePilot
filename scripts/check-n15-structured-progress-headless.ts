import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {progressState,assertProgress,compositionState as pauseState,assertComposition as assertPauseState} from './n15-structured-progress-source.mjs';
const [binaryArg,rootArg,attempt]=process.argv.slice(2);assert(binaryArg&&rootArg&&attempt);
const binary=resolve(binaryArg),out=resolve('artifacts/engine-product/N15/04-structured-progress','headless-'+attempt),root=resolve(rootArg);mkdirSync(out,{recursive:true});
const rows:unknown[]=[];let host:Awaited<ReturnType<typeof NativeSessionHost.open>>|undefined;
const open=(sceneId?:string)=>NativeSessionHost.open(root,binary,{...(sceneId?{sceneId}:{}),observe:true,persistence:{root:join(out,'saves'),gameId:'fixture:pause'}});

async function capture(){const saved=await host!.savePersistent('inspection');assert.equal(saved.status,'saved');return JSON.parse(readFileSync(join(out,'saves/inspection.json'),'utf8'));}
async function advance(action:number,key='input:pause-menu'){const r=await host!.advancePersistent([[{action:key,phase:'value',value:action}]]);assert.notEqual(r.status,'failed',JSON.stringify(r));assert(r.segments.every(s=>s.failure===null),JSON.stringify(r));assert(r.persistence.every(p=>p.status!=='failed'),JSON.stringify(r.persistence));return r;}
async function settle(){for(let i=0;i<6;i++)await advance(0);}
try{
 host=await open();for(const action of [1,2,3,4,5,6,7,8]){const receipt=await advance(action,'input:progress');await advance(0,'input:progress');await settle();rows.push({action,receipt,progress:progressState(await capture())});}assertProgress(assert,await capture());for(let i=0;i<5;i++)await settle();for(let i=0;i<2;i++){await advance(1,'input:wave-toggle');await advance(0,'input:wave-toggle');await settle();}
 for(const action of [1,2,3,4,1,4,5]){const receipt=await advance(action);await settle();rows.push({action,receipt,state:pauseState(await capture())});}
 assertPauseState(assert,pauseState(await capture()),false);
 // This embedded worker API requires an explicit saved-scene selection. Ordinary
 // Player/Application independently resolves the saved scene from its catalog.
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});host=await open('fixture:recovered');
 assert.equal((await advance(6)).status,'replaced');await settle();await advance(1);await settle();await advance(7);await settle();assertPauseState(assert,pauseState(await capture()),true);
 const checkpoint=await capture();await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,binary,binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),rows,checkpoint,exitLoad:true,residency:host.residency},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:rows.length+1}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:(error as Error).stack,rows},null,2));throw error;}
finally{await host?.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
