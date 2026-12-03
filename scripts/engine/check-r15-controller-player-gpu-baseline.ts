import assert from 'node:assert/strict';import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';
import {createControllerProjectFixture} from './controller-project-fixture.ts';import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-gpu-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-gpu-baseline/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-player-gpu-baseline','BASELINE',[
 {id:'actual-valid-explicit-player13-rejects-absent-private-gpu-consumer-before-opening-a-window',run(){
  const f=createControllerProjectFixture(out),path=join(f.root,'gpu-baseline.json'),request=join(out,'request.json');writeFileSync(path,JSON.stringify(controllerPlayerFixture(f)));writeFileSync(request,JSON.stringify({ticks:0}));
  const child=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',path,'--observe-controller-gpu',join(out,'gpu.json'),'--request',request],{encoding:'utf8',windowsHide:true,timeout:30000});
  const raw=join(out,'process.json');writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));assert(!child.error);assert.notEqual(child.status,0);assert.match(child.stdout+child.stderr,/NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE/u);
  files.push(request,raw,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{raw,missingGpuConsumer:true,window:'UNAVAILABLE',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-gpu-baseline.ts','scripts/engine/controller-player-fixture.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',...nativeRuntimeEvidenceSources(),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-GPU-CONTRACT.json'],()=>files);
