import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const inputs=['studio/workspace/native-runtime-publication.ts','studio/workspace/runtime-publication-subscription.ts','studio/electron/main.ts','studio/electron/preload.ts','studio/electron/contracts.ts','scripts/fixtures/controller-live-viewport-capture.ts','scripts/fixtures/controller-live-cost-diagnostic.ts'];
await runEngineGate('R15','r15-render-animation/1','studio-controller-wire-delivery-before','BASELINE',[{id:'unchanged-original-object-main-renderer-and-frozen-complete-prototype-prerequisites',run(){
 for(const path of ['artifacts/engine-functional/R15/studio-controller-number-wire/run-Ii4bRy/result.json','artifacts/engine-functional/R15/studio-controller-number-wire-electron/run-rm1ECK/result.json']){const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.failures,[]);assert.deepEqual(r.skips,[]);}
 assert(readFileSync(inputs[2]!,'utf8').includes("}, 'immutable-transport');"));return{currentObjectWire:true,prototypePassed:true,endpointInputBudgetStillFailing:true};
}}],[...inputs,'docs/design/R15-STUDIO-CONTROLLER-WIRE-DELIVERY-CONTRACT.json']);
