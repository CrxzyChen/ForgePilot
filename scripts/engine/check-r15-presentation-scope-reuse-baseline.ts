import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const current='artifacts/engine-functional/R15/controller-async-short-frames/run-09diKB/result.json';
await runEngineGate('R15','r15-render-animation/1','presentation-scope-reuse-before','BASELINE',[{
 id:'original-current-private-scope-serialization-and-unavailable-reuse',run(){
  const source=readFileSync('studio/electron/renderer/webgl3d-renderer.ts','utf8');
  assert(source.includes('const scope=presentationScope(input);'));
  assert(source.includes('return JSON.stringify([s.sessionId,s.generation,s.payload.activeSceneId'));
  assert(!existsSync('studio/electron/renderer/studio-presentation-scope-cache.ts'));
  const r=JSON.parse(readFileSync(current,'utf8'));assert.equal(r.status,'PASS');
  assert.equal(r.cases.length,1);assert.equal(r.cases[0].details.measuredFrames,132);
  assert(r.cases[0].details.processingP95Ms>16.7);
  return {current,measurement:r.cases[0].details,scope:'Immutable original scope source before bounded exact scalar reuse; short failure measurement only.'};
 }
}],['scripts/engine/check-r15-presentation-scope-reuse-baseline.ts','docs/design/R15-PRESENTATION-SCOPE-REUSE-CONTRACT.json','studio/electron/renderer/webgl3d-renderer.ts',current]);
