import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,cpSync} from 'node:fs';
import {join,resolve,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {assemblyState,assertAssembly} from './n14-scene-gameplay-observation.mjs';
const [binaryArg,attempt,projectArg]=process.argv.slice(2);assert(binaryArg&&attempt&&projectArg);
const binary=resolve(binaryArg),out=resolve('artifacts/engine-product/N14/03-scene-gameplay','headless-'+attempt),root=join(out,'project'),original=resolve(projectArg);mkdirSync(out,{recursive:true});
cpSync(original,root,{recursive:true,filter:p=>!relative(original,p).split(sep).some(x=>['.git','.aigame','node_modules'].includes(x))});
const rows:unknown[]=[];let host:Awaited<ReturnType<typeof NativeSessionHost.open>>|undefined;
async function advance(action='input:play',value=0){const r=await host!.advancePersistent([[{action,phase:'value',value}]]);assert.notEqual(r.status,'failed',JSON.stringify(r));assert(r.segments.every(s=>s.failure===null),JSON.stringify(r));assert(r.persistence.every(p=>p.status!=='failed'));return r;}
async function settle(){for(let i=0;i<6;i++)await advance();}
try{
 host=await NativeSessionHost.open(root,binary,{observe:true,persistence:{root:join(out,'saves'),gameId:'game:assembly'}});await settle();
 for(const [action,value]of [['input:play',1],['input:play',1],['input:play',1],['input:menu',1],['input:menu',2],['input:play',1]] as const){const receipt=await advance(action,value);await advance(action,0);await settle();rows.push({action,value,receipt,state:assemblyState(await host.checkpoint())});}
 const checkpoint=await host.checkpoint();assertAssembly(assert,assemblyState(checkpoint));
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),sourceProject:original,rows,checkpoint,residency:host.residency},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:rows.length}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:(error as Error).stack,rows},null,2));throw error;}
finally{await host?.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
