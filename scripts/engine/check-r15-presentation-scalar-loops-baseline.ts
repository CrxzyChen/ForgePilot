import assert from 'node:assert/strict';import {existsSync,readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';import {resolve,join} from 'node:path';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-presentation-scalar-before',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-presentation-scalar-before/run-')),original=join(out,'conservative-frustum-original.ts');
await runEngineGate('R15','r15-render-animation/1','presentation-scalar-loops-before','BASELINE',[
 {id:'original-conservative-eight-corner-arrays-and-exact-equality-callback',run(){
  const source=readFileSync('studio/engine-math/conservative-frustum.ts','utf8');assert(source.includes('const p = Array.from({ length: 4 }'));assert(source.includes('for (let i = 0; i < 6; i++) outside[i] &&= distances[i]! < -tolerance;'));
  assert(readFileSync('studio/electron/renderer/studio-presentation-numeric-cache.ts','utf8').includes('a.every((value,index)=>Object.is(value,b[index]))'));
  assert.equal(existsSync('scripts/engine/check-r15-presentation-scalar-loops.ts'),false);writeFileSync(original,source);
  return{original,scope:'Exact original source/arithmetic frozen before mechanical temporary-allocation removal. No performance qualification.'};
 }}
],['scripts/engine/check-r15-presentation-scalar-loops-baseline.ts','docs/design/R15-PRESENTATION-SCALAR-LOOPS-CONTRACT.json','studio/engine-math/conservative-frustum.ts','studio/electron/renderer/studio-presentation-numeric-cache.ts'],()=>[original]);
