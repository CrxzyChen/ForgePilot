import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,appendFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
const prepared=resolve(process.argv[2]),pilot=resolve(process.argv[3]);
assert.equal(readJson(pilot).status,'SCOPED_LONG_SESSION_PILOT_VERIFIED');
const reviewPilotPath=join(dirname(pilot),'review-verified.json'),reviewPilot=readJson(reviewPilotPath);
assert.equal(reviewPilot.status,'SCOPED_REVIEW_FULL_PILOT_VERIFIED');
assert.equal(reviewPilot.coverage.workerRecords,24);assert.equal(reviewPilot.coverage.detailSpans,192);assert(reviewPilot.coverage.completeReplies>=168);
assert.equal(resolve(reviewPilot.originalVerification.path),pilot);
for(const ref of [reviewPilot.matrix,reviewPilot.originalVerification,reviewPilot.verifier])assert.equal(hashFile(ref.path),ref.sha256);
const base=resolve('artifacts/engine-functional/r17-review-full-lifecycle');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'driver-'));
const state={status:'RUNNING',startedAt:new Date().toISOString(),pid:process.pid,terminal:false,steps:[],inputs:Object.fromEntries([process.argv[1],prepared,pilot,reviewPilotPath,'scripts/engine/measure-r17-review-full-lifecycle.mjs','scripts/engine/verify-r17-review-full-lifecycle.mjs','scripts/engine/verify-r17-review-full-session.mjs','scripts/engine/analyze-r17-review-full-lifecycle.mjs'].map(p=>[p,hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false};
const save=()=>writeFileSync(join(out,'record.json'),JSON.stringify(state,null,2)+'\n');save();console.log(JSON.stringify({driver:join(out,'record.json')}));
async function run(name,args){
 const step={name,command:[process.execPath,...args],startedAt:new Date().toISOString(),terminal:false};state.steps.push(step);
 const child=spawn(process.execPath,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});step.pid=child.pid;save();let stdout='';
 child.stdout.on('data',b=>{stdout+=b;appendFileSync(join(out,name+'-stdout.txt'),b);process.stdout.write(b);});child.stderr.on('data',b=>{appendFileSync(join(out,name+'-stderr.txt'),b);process.stderr.write(b);});
 const result=await new Promise((r,j)=>{child.once('error',j);child.once('close',(code,signal)=>r({code,signal}));});Object.assign(step,result,{terminal:true,finishedAt:new Date().toISOString()});save();assert.equal(result.code,0,name+' exit');assert.equal(result.signal,null);return stdout;
}
try{
 const stdout=await run('collector',['--experimental-strip-types','scripts/engine/measure-r17-review-full-lifecycle.mjs','diagnostic',prepared,pilot]);
 const final=stdout.trim().split('\n').map(line=>{try{return JSON.parse(line);}catch{return null;}}).filter(Boolean).at(-1);assert.equal(final.status,'COLLECTED_LONG_SESSION_DIAGNOSTIC_REQUIRES_REVIEW');state.matrix=final.matrix;save();
 await run('verification',['--experimental-strip-types','scripts/engine/verify-r17-review-full-lifecycle.mjs',state.matrix]);
 const report=join(resolve(state.matrix,'..'),'review-verified.json');
 await run('analysis',['--experimental-strip-types','scripts/engine/analyze-r17-review-full-lifecycle.mjs',report]);
 for(const[p,h]of Object.entries(state.inputs))assert.equal(hashFile(p),h,p);
 state.status='SCOPED_REVIEW_FULL_DIAGNOSTIC_VERIFIED';
}catch(error){state.status='FAIL';state.error=String(error.stack??error);process.exitCode=1;}
finally{state.terminal=true;state.finishedAt=new Date().toISOString();save();console.log(JSON.stringify({driver:join(out,'record.json'),status:state.status,error:state.error}));}
