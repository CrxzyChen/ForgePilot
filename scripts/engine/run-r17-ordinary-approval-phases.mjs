// Sequential diagnostic sessions; every collector, verifier and analyzer has a durable exit receipt.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,appendFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
const prepared=resolve(process.argv[2]),admissionPath=resolve(process.argv[3]),admission=readJson(admissionPath);
assert.equal(admission.status,'SCOPED_ORDINARY_APPROVAL_PHASE_ALL_PILOTS_VERIFIED');
assert.equal(hashFile(admission.verifier.path),admission.verifier.sha256);assert.equal(hashFile(admission.controls.path),admission.controls.sha256);
const profile=readJson(admission.profile.path);assert.equal(hashFile(admission.profile.path),admission.profile.sha256);
assert.deepEqual(profile.presets,['2d','3d','mixed']);assert.equal(admission.pilots.length,3);
const collector='scripts/engine/measure-r17-ordinary-approval-phases.mjs',verifier='scripts/engine/verify-r17-ordinary-approval-phases.mjs',analyzer='scripts/engine/analyze-r17-ordinary-approval-phases.mjs';
const paths=[process.argv[1],process.execPath,prepared,admissionPath,admission.profile.path,admission.controls.path,collector,verifier,analyzer,
 'scripts/engine/verify-r17-review-tail-session.mjs','scripts/engine/verify-r17-review-tail-phases.mjs'];
for(const ref of admission.pilots){assert.equal(hashFile(ref.path),ref.sha256);paths.push(ref.path,join(dirname(ref.path),'verified.json'),join(dirname(ref.path),'review-verified.json'));}
const base=resolve('artifacts/engine-functional/r17-ordinary-approval-phases'),out=mkdtempSync(join(base,'driver-'));
const state={status:'RUNNING',startedUtc:new Date().toISOString(),pid:process.pid,terminal:false,
 prepared,admission:{path:admissionPath,sha256:hashFile(admissionPath)},steps:[],cells:[],
 inputs:Object.fromEntries(paths.map(p=>[resolve(p),hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false};
const save=()=>writeFileSync(join(out,'record.json'),JSON.stringify(state,null,2)+'\n');
const checkInputs=()=>{for(const[p,h]of Object.entries(state.inputs))assert.equal(hashFile(p),h,p);};
save();console.log(JSON.stringify({driver:join(out,'record.json'),presets:profile.presets}));
async function run(name,args){
 checkInputs();
 const step={name,command:[process.execPath,...args],startedUtc:new Date().toISOString(),terminal:false};state.steps.push(step);
 const child=spawn(process.execPath,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});step.pid=child.pid;save();let stdout='';
 child.stdout.on('data',b=>{stdout+=b;appendFileSync(join(out,name+'-stdout.txt'),b);process.stdout.write(b);});
 child.stderr.on('data',b=>{appendFileSync(join(out,name+'-stderr.txt'),b);process.stderr.write(b);});
 child.once('error',error=>{step.spawnError={code:error.code,message:error.message};save();});
 const result=await new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));
 Object.assign(step,result,{terminal:true,finishedUtc:new Date().toISOString()});save();
 assert.equal(result.code,0,name+' exit');assert.equal(result.signal,null);assert.equal(step.spawnError,undefined);
 const records=stdout.trim().split('\n').map(line=>{try{return JSON.parse(line);}catch{return null;}}).filter(Boolean);assert(records.length);
 return records.at(-1);
}
try{
 for(const [index,preset]of profile.presets.entries()){
  const pilot=join(dirname(admission.pilots[index].path),'verified.json');
  const collected=await run(preset+'-collector',['--experimental-strip-types',collector,'diagnostic',prepared,pilot,preset,admissionPath]);
  assert.equal(collected.status,'COLLECTED_LONG_SESSION_DIAGNOSTIC_REQUIRES_REVIEW');
  const cell={preset,matrix:collected.matrix};state.cells.push(cell);save();
  const verified=await run(preset+'-verification',['--experimental-strip-types',verifier,collected.matrix]);
  assert.equal(verified.status,'SCOPED_ORDINARY_APPROVAL_PHASE_DIAGNOSTIC_VERIFIED');cell.verification=verified.verification;cell.coverage=verified.coverage;save();
  const analyzed=await run(preset+'-analysis',['--experimental-strip-types',analyzer,cell.verification.path]);cell.analysis=analyzed.analysis;save();
 }
 checkInputs();assert.equal(state.cells.length,3);state.status='SCOPED_ORDINARY_APPROVAL_PHASE_DIAGNOSTICS_VERIFIED';
}catch(error){state.status='FAIL';state.error=String(error.stack??error);process.exitCode=1;}
finally{state.terminal=true;state.finishedUtc=new Date().toISOString();save();console.log(JSON.stringify({driver:join(out,'record.json'),status:state.status,error:state.error}));}
