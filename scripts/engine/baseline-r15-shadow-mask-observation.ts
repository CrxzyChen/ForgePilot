import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const color='artifacts/engine-functional/R15/software-backend-images/run-ofZL78/result.json';
await runEngineGate('R15','r15-render-animation/1','shadow-mask-observation-before','BASELINE',[{
 id:'ten-independent-full-parent-default-color-passes-with-backend-shadow-mask-unmeasured',run(){
  const r=JSON.parse(readFileSync(color,'utf8'));assert.equal(r.status,'PASS');assert.equal(r.cases.length,10);assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);
  for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h);
  const comparisons=r.cases.flatMap((c:any)=>c.details.results);assert(comparisons.every((r:any)=>r.status==='PASS'));
  return {color,comparisons:comparisons.length,maxRmse:Math.max(...comparisons.map((r:any)=>r.channelRmse)),minSilhouette:Math.min(...comparisons.map((r:any)=>r.silhouetteIou)),shadowMaskComparison:'NOT_RUN'};
 }
}],['scripts/engine/baseline-r15-shadow-mask-observation.ts','docs/design/R15-INDEPENDENT-SHADOW-MASK-OBSERVATION-ADDENDUM.json','studio/electron/renderer/webgl3d-renderer.ts','crates/player/src/main.rs','crates/player/src/player-mesh3d.wgsl','crates/player/src/shadow-receiver.wgsl','crates/player/Cargo.toml','Cargo.toml','Cargo.lock','scripts/fixtures/controller-viewport-capture.ts',color]);
