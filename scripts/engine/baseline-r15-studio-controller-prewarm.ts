import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {runEngineGate,hashFile} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-controller-prewarm-before','BASELINE',[{id:'original-paused-async-component-all-source600-pending-composed-input-context-assertions',run(){
 const child=spawnSync(process.execPath,['scripts/engine/check-r15-controller-async-viewport.ts'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});assert.equal(child.status,0,child.stdout+child.stderr);const directory=child.stdout.match(/D:\\game-creator\\artifacts\\[^\r\n]+/)?.[0]?.trim();assert(directory);const path=join(directory,'result.json'),r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.failures,[]);assert.deepEqual(r.skips,[]);assert.deepEqual(r.changedInputs,[]);for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h);return{path,reports:r.cases[0].details.reports,scope:'Original actual source600 component, both preserved and non-preserved contexts, no default performance qualification'};
}}],['scripts/engine/baseline-r15-studio-controller-prewarm.ts','scripts/engine/check-r15-controller-async-viewport.ts','scripts/fixtures/controller-viewport-capture.ts','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/EngineViewport.tsx','docs/design/R15-STUDIO-CONTROLLER-PREWARM-CONTRACT.json']);
