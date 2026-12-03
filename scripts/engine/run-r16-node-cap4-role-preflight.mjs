/** Run one frozen pair; all Worker effects remain in the result. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const base=resolve(process.argv[2]),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),read=p=>JSON.parse(readFileSync(p,'utf8'));
const spec=read(join(base,'contract.json'));assert.equal(spec.status,'FROZEN_BEFORE_ACTORS');
assert.deepEqual(spec.order,['default','cap4']);for(const[p,h]of Object.entries(spec.hashes))assert.equal(sha(p),h,p);
assert(!existsSync(join(base,'execution-start.json')),'ONE_SHOT_ALREADY_STARTED');
writeFileSync(join(base,'execution-start.json'),JSON.stringify({status:'STARTED',contractSha256:sha(join(base,'contract.json')),at:new Date().toISOString()}));
const rows=[];
for(const mode of spec.order){
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const args=[...(mode==='cap4'?['--js-flags='+spec.flag]:[]),spec.probe,mode];
 const r=spawnSync(spec.electron,args,{env,windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
 writeFileSync(join(base,mode+'-process.json'),JSON.stringify({pid:r.pid,args,exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2));
 const path=join(base,mode+'.json'),value=existsSync(path)?read(path):{status:'FAIL_RESULT_MISSING'};
 rows.push({mode,pid:r.pid,exit:r.status,status:value.status,mainMaximumBytes:value.main?.maximumNewSpaceBytes,rendererMaximumBytes:value.renderer?.maximumNewSpaceBytes,
  workerRoles:value.workerRoles?.map(row=>({source:row.source,resourceLimits:row.resourceLimits,maximumBytes:row.observation.maximumNewSpaceBytes,threadExitCode:row.observation.threadExitCode})),failure:value.failure});
}
const valid=rows.every(r=>r.exit===0&&r.status==='PASS'&&r.workerRoles?.length===5);
const native=rows.map(r=>r.workerRoles?.[0]?.maximumBytes);
const success=valid&&rows[1].mainMaximumBytes<=spec.primaryScreen.mainMaximumBytes&&rows[0].mainMaximumBytes>rows[1].mainMaximumBytes&&native[0]===native[1]&&native[1]<=spec.primaryScreen.nativeWorkerMaximumBytes&&rows[0].rendererMaximumBytes===rows[1].rendererMaximumBytes;
const differences=valid?rows[0].workerRoles.map((r,i)=>({source:r.source,defaultBytes:r.maximumBytes,candidateBytes:rows[1].workerRoles[i].maximumBytes,unchanged:r.maximumBytes===rows[1].workerRoles[i].maximumBytes})):[];
const result={identity:spec.identity,status:success?'PASS_SYNTHETIC_MAIN_DIFFERENCE_NATIVE_BOUND_AND_RENDERER_ONLY':'FAIL_SYNTHETIC_PRIMARY_ROLE_SCREEN',rows,workerDifferences:differences,
 decision:success?'ACTUAL_WORKLOAD_VALIDATION_REQUIRED_BEFORE_ANY_POLICY_ADOPTION':'NO_FULL_WORKBENCH_AFTER_PRIMARY_SCREEN_FAILURE',mainOnlyClaim:false,actualWorkerWorkloadAdmission:'NOT_RUN',productChanged:false,qualification:'NOT_RUN',formalAdmission:false,gameCycles:0,scope:spec.scope};
writeFileSync(join(base,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));process.exitCode=success?0:1;
