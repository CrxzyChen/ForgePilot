import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {projectClippedBounds,projectClippedBoxEdges} from '../../studio/electron/renderer/project-clipped-bounds.ts';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','clipped-bounds-allocation-before','BASELINE',[
 {id:'ordinary-rectangle-materializes-original-edge-collections',run(){
  const source=readFileSync('studio/electron/renderer/project-clipped-bounds.ts','utf8');assert(source.includes('const points = projectClippedBoxEdges(corners, width, height).flat();'));
  const corners=Array.from({length:8},(_,i)=>[i&1?.5:-.5,i&2?.5:-.5,i&4?.5:-.5,1]);
  const edges=projectClippedBoxEdges(corners,1280,720);assert.equal(edges.length,12);assert.equal(edges.flat().length,24);
  assert.deepEqual(projectClippedBounds(corners,1280,720),{left:320,top:180,right:960,bottom:540});
  return{materializedEdges:12,materializedEndpoints:24,scope:'Current ordinary rectangle computation full functional baseline; no isolated timing qualification.'};
 }}
],['scripts/engine/check-r15-clipped-bounds-allocation-baseline.ts','studio/electron/renderer/project-clipped-bounds.ts','docs/design/R15-CLIPPED-BOUNDS-ALLOCATION-CONTRACT.json'],()=>[]);
