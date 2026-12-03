import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-cancelled-pose-before',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-cancelled-pose-before/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','cancelled-pose-before','BASELINE',[{id:'original32actor-pose-port-cancellation-classification-fails-before-fix',run(){
 const r=spawnSync('cargo',['test','-p','ai-game-runtime','animation_pose_port_cancelled_nonfailed_execution_is_cancelled_and_failed_session_stays_failed','--offline'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});
 const p=join(out,'process.json');writeFileSync(p,JSON.stringify({exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2));files.push(p);
 assert(!r.error);assert.notEqual(r.status,0);assert(r.stdout.includes('SDK_SESSION_FAILED')&&r.stdout.includes('SDK_EXECUTION_CANCELLED'),r.stdout+r.stderr);
 return{process:p,outcome:'FAIL_EXPECTED_CLASSIFICATION_MISMATCH',originalWindowFailure:'artifacts/engine-functional/R15/controller-player-input-pixel/run-h9MRMg/result.json',firstTestConstructionFailure:'Initial new test incorrectly constructed2 actors while asserting32; that failed before cancellation. Fixture corrected to source32/requests32 without changing required32 or any original assertion. Recorded previous tool output 2!=32 is not the cancellation baseline.',qualification:'NOT_RUN'};
}}],['scripts/engine/baseline-r15-cancelled-pose.ts','crates/engine-runtime/src/native_execution/animation_clock/presentation.rs','crates/engine-runtime/src/native_program/animation_pose_port_tests.rs','docs/design/R15-CANCELLED-POSE-ERROR-CONTRACT.json','artifacts/engine-functional/R15/controller-player-input-pixel/run-h9MRMg/result.json'],()=>files);
