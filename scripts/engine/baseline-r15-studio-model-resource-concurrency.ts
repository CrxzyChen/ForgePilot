import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-model-resource-concurrency-before','BASELINE',[{id:'original-serial-model-load-and-current-cold-failure',run(){
 const source=readFileSync('studio/electron/renderer/model-resource-loader.ts','utf8');assert(source.includes('private active: Entry | null = null'));assert(source.indexOf('decoded = await this.decode')<source.indexOf('entry.usage = usage'));
 return{cold:'artifacts/engine-functional/R15/controller-studio-input-pixel/run-S67vah/result.json',budget:'Unreserved async decode was safe only with original serial admission; reserve before adding concurrency.'};
}}],['studio/electron/renderer/model-resource-loader.ts','studio/electron/renderer/EngineViewport.tsx','docs/design/R15-STUDIO-MODEL-RESOURCE-CONCURRENCY-CONTRACT.json','artifacts/engine-functional/R15/controller-studio-input-pixel/run-S67vah/result.json']);
