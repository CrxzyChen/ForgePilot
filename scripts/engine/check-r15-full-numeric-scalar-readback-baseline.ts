import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate}from'./evidence.ts';
await runEngineGate('R15','r15-render-animation/1','full-numeric-scalar-readback-before','BASELINE',[{id:'current-complete-original-finite-direction-and-coordinate-loops',run(){
 const s=readFileSync('studio/electron/renderer/skin-output-numeric-kernel.ts','utf8');assert(s.includes('for(let j=0;j<16;j++)'));assert(s.includes('for(let offset=4;offset<16;offset+=4)'));assert(s.includes('for(let axis=0;axis<3;axis++)'));
 return{scope:'Complete original numeric kernel before scalar read reuse/unrolling. No acceptance or budget claim.'};
}}],['scripts/engine/check-r15-full-numeric-scalar-readback-baseline.ts','docs/design/R15-FULL-NUMERIC-SCALAR-READBACK-CONTRACT.json','studio/electron/renderer/skin-output-numeric-kernel.ts']);
