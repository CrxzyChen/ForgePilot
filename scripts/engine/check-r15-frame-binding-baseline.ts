import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';
const source='artifacts/engine-functional/R15/selected-release-frames/run-7GtxqC/result.json';
const diagnostic='artifacts/engine-functional/R15/selected-draw-profile/run-01Wfrc/result.json';
mkdirSync('artifacts/engine-functional/r15-frame-binding-before',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-frame-binding-before/run-'));
const files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','frame-binding-before','BASELINE',[{
  id:'actual-current-full-release-budget-failures-and-existing-stage-observations-frozen',
  run(){
    const report=JSON.parse(readFileSync(source,'utf8'));
    const profile=JSON.parse(readFileSync(diagnostic,'utf8'));
    for(const receipt of [report,profile]){
      assert.equal(receipt.status,'PASS');assert.equal(receipt.failures.length,0);
      assert.equal(receipt.skips.length,0);assert.equal(receipt.changedInputs.length,0);
      for(const [path,hash] of Object.entries(receipt.hashes))assert.equal(hashFile(path),hash,path);
      for(const [path,hash] of Object.entries(receipt.artifactHashes)){
        assert.equal(hashFile(path),hash,path);files.push(path);
      }
    }
    const rows=report.cases[0].details.measurements;
    assert.equal(rows.length,3);assert(rows.every((r:any)=>r.measuredFrames===600&&r.frameProcessingBudget==='FAIL'));
    assert(profile.cases[0].details.groups[0].stage==='gpu-encode');
    const before=join(output,'observations.json');
    writeFileSync(before,JSON.stringify({source,diagnostic,measurements:rows,
      stages:profile.cases[0].details.groups,bindingCounters:'NOT_INSTRUMENTED'},null,2)+'\n');files.push(before);
    for(const path of [source,diagnostic]){const target=join(output,path===source?'release-receipt.json':'profile-receipt.json');
      copyFileSync(path,target);files.push(target);}
    return {actualReleasePresentations:2160,measuredFrames:1800,frameBudgetFailures:3,
      stageScope:'CPU bind/conservative bounds/compute encoding combined; not GPU timestamp',bindingCounters:'NOT_INSTRUMENTED'};
  }
}], ['scripts/engine/check-r15-frame-binding-baseline.ts',source,diagnostic,
  'docs/design/R15-SELECTED-FRAME-BINDING-CONTRACT.json',
  'crates/player/src/animation_draw.rs','crates/player/src/animation_frame_batch.rs',
  'crates/player/src/animation_mesh.rs','crates/player/src/animation_resource.rs',
  'crates/player/src/animation_frame_skin.rs','target/release/ai-game-player.exe'],()=>files);
