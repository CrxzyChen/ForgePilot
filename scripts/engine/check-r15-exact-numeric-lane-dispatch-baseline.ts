import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate}from'./evidence.ts';
await runEngineGate('R15','r15-render-animation/1','exact-numeric-lane-dispatch-before','BASELINE',[{id:'original-every-length-and-lane-exact-object-is-loop',run(){
 const s=readFileSync('studio/electron/renderer/studio-presentation-numeric-cache.ts','utf8');
 assert(s.includes('for(let i=0;i<a.length;i++)if(!Object.is(a[i],b[i]))return false;'));
 assert(!s.includes('exactPresentationNumericLanes'));
 return{scope:'Original numeric equality before fixed-length expression dispatch. No functional or performance acceptance.'};
}}],['scripts/engine/check-r15-exact-numeric-lane-dispatch-baseline.ts','docs/design/R15-EXACT-NUMERIC-LANE-DISPATCH-CONTRACT.json','studio/electron/renderer/studio-presentation-numeric-cache.ts']);
