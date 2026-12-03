import assert from 'node:assert/strict';import {readFileSync,existsSync} from 'node:fs';import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','primitive-group-serialization-before','BASELINE',[{id:'original-main-and-shadow-negative-zero-replacers',run(){
 for(const p of ['studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/model-shadow-pass.ts'])assert(readFileSync(p,'utf8').includes('(_,v)=>Object.is(v,-0)?{negativeZero:true}:v'));
 assert(!existsSync('studio/electron/renderer/primitive-group-serialization.ts'));
 return{scope:'Original exact main/shadow key sources before scalar-only serializer dispatch; no performance qualification.'};
}}],['scripts/engine/check-r15-primitive-group-serialization-baseline.ts','docs/design/R15-PRIMITIVE-GROUP-SERIALIZATION-CONTRACT.json','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/model-shadow-pass.ts']);
