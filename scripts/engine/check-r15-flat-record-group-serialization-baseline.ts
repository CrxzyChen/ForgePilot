import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{runEngineGate}from'./evidence.ts';
await runEngineGate('R15','r15-render-animation/1','flat-record-group-serialization-before','BASELINE',[{id:'current-absent-resource-only-fast-branch',run(){
 const s=readFileSync('studio/electron/renderer/primitive-group-serialization.ts','utf8');assert(s.includes('asset === null && texture === null'));assert(s.includes('keys.length !== 6'));assert(s.includes('materialFields.has(key)'));
 return{scope:'Freeze current scalar-only serializer before extending the same proof to flat resource records. No parent acceptance.'};
}}],['scripts/engine/check-r15-flat-record-group-serialization-baseline.ts','docs/design/R15-FLAT-RECORD-GROUP-SERIALIZATION-CONTRACT.json','studio/electron/renderer/primitive-group-serialization.ts']);
