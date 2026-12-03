import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {assertProgress,progressState} from './n15-structured-progress-source.mjs';
const [binaryArg,rootArg,attempt]=process.argv.slice(2);assert(binaryArg&&rootArg&&attempt);
const binary=resolve(binaryArg),root=resolve(rootArg),out=resolve('artifacts/engine-product/N15/04-structured-progress','cost-'+attempt);mkdirSync(out,{recursive:true});
const host=await NativeSessionHost.open(root,binary,{observe:true,observeSystemCost:true,persistence:{root:join(out,'saves'),gameId:'fixture:progress'}}),rows:unknown[]=[];
try{
 for(let tick=0;tick<30;tick++){const r=await host.advance([[{action:'input:progress',phase:'value',value:tick===0?1:0}]]);assert.equal(r.failure,null);rows.push({tick,work:r.work,systemCost:r.system_cost});}
 assert.equal((await host.savePersistent('observation')).status,'saved');const saved=JSON.parse(readFileSync(join(out,'saves/observation.json'),'utf8'));assertProgress(assert,saved);const progress=progressState(saved),c={nodes:0,arrayElements:0,textBytes:0,maxDepth:0};
 function count(v:unknown,d=0){c.nodes++;c.maxDepth=Math.max(c.maxDepth,d);if(typeof v==='string')c.textBytes+=Buffer.byteLength(v);else if(Array.isArray(v)){c.arrayElements+=v.length;for(const x of v)count(x,d+1);}else if(v&&typeof v==='object')for(const[k,x]of Object.entries(v)){c.textBytes+=Buffer.byteLength(k);count(x,d+1);}}
 count(progress.values);assert(c.nodes<=4096&&c.arrayElements<=1024&&c.textBytes<=32768&&c.maxDepth<=8);
 await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,binarySha256:createHash('sha256').update(readFileSync(binary)).digest('hex'),root,rows,progress:{...c,jsonBytes:Buffer.byteLength(JSON.stringify(progress.values)),definitionBytes:Buffer.byteLength(JSON.stringify(progress.definition)),inventory:64,quests:32},scope:'Cold authored workload accounting including observation. No latency, allocation, memory, performance or device qualification.'},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,ticks:rows.length,...c}));
}finally{await host.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
