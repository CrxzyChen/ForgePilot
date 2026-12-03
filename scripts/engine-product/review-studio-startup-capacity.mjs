import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p,'utf8'));
const originalPath = resolve('artifacts/engine-functional/N08/studio-startup-capacity/run-1OHE6D/result.json');
const original = read(originalPath), inputs = [process.argv[1],originalPath,
  'docs/development/contracts/N08-STUDIO-STARTUP-SPACE-OBSERVATION.md'];
const snapshot = resolve('artifacts/engine-product/N08/startup-capacity-before-physical-equality.py');
const replacedSource = resolve('scripts/engine-product/check-studio-startup-capacity.py');
for (const [p,h] of Object.entries({...original.hashes,...original.artifactHashes})) {
  if(resolve(p)===replacedSource){assert.equal(hashFile(snapshot),h);inputs.push(snapshot);}
  else{assert.equal(hashFile(p),h,p);inputs.push(p);}
}
assert.equal(original.status,'FAIL'); assert.equal(original.failures.length,1);
assert.deepEqual(original.skips,[]); assert.deepEqual(original.changedInputs,[]);
assert.equal(original.failures[0].id,'distribution-and-source-entry');
assert(original.failures[0].error.includes('10485760')&&original.failures[0].error.includes('9175040'));
const captures = ['baseline','development','installed'].map(mode=>{
  const path=Object.keys(original.artifactHashes).find(p=>p.replaceAll('\\','/').endsWith('/'+mode+'/result.json'));
  assert(path);return {path,result:read(path),row:original.cases.find(c=>c.id===mode+'-installed-vm-capacity')};
});
await runEngineGate('N08','engine-product-development/1','studio-startup-capacity-review','RAW_MECHANISM_SUPPLEMENT_NOT_QUALIFICATION',[
  {id:'three-original-complete-allocation-captures-and-startup-identities',run(){
    for(const {result:r,row} of captures){
      assert.equal(row.status,'PASS');assert.equal(r.status,'PASS');assert.equal(r.forcedGc,false);
      for(const value of [r.main,r.worker,r.rendererWork])assert.equal(value.check,96*32767);
      assert.equal(r.flags,'--stack-trace-limit=12 --max-semi-space-size=4');
      assert.equal(r.startupFlags,r.mode==='baseline'?'--stack-trace-limit=12':'--max-semi-space-size=64 --stack-trace-limit=12 --max-semi-space-size=4');
      assert.equal(r.dump.success,true);assert(!r.trace.dataLossOccurred&&r.trace.stream);
      const processPath=captures.find(c=>c.result===r).path.replace(/result\.json$/u,'process.json');
      const exited=read(processPath);assert.equal(exited.code,0);assert.equal(exited.forced,false);
      if(r.mode==='baseline'){assert.equal(r.pid,exited.launcherPid);assert.equal(r.bootstrapPid,null);}
      else{assert.notEqual(r.pid,exited.launcherPid);assert.equal(r.bootstrapPid,String(exited.launcherPid));}
    }
    return {original:originalPath,captures:captures.map(c=>c.path),workloadRerun:false,originalFailurePreserved:true};
  }},
  {id:'same-configured-policy-with-distinct-observed-page-peaks',run(){
    const [baseline,development,installed]=captures.map(c=>c.row.details);
    for(const arm of [development,installed]){
      assert(arm.main.maxNewSpaceBytes>0&&arm.main.maxNewSpaceBytes<baseline.main.maxNewSpaceBytes/2);
      assert(arm.main.heapLimit>baseline.main.heapLimit*.95);
      assert.equal(arm.rendererNewSpaceBytes,baseline.rendererNewSpaceBytes);
      assert.equal(arm.worker.heapLimit,baseline.worker.heapLimit);
      assert.equal(arm.worker.maxNewSpaceBytes,baseline.worker.maxNewSpaceBytes);
    }
    assert.equal(development.main.heapLimit,installed.main.heapLimit);
    return {baseline,development,installed,physicalSpaceEqualityClaim:false,totalMemoryQualification:'NOT_RUN'};
  }},
],inputs,()=>[]);
