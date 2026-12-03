import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-palette-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-palette-baseline/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-player-palette-baseline','BASELINE',[
 {id:'actual-valid-full-player13-cold-verified-core-pose-has-no-owned-numeric-palette-consumer',run(){
  const f=createControllerProjectFixture(out),pkg=controllerPlayerFixture(f),p=join(f.root,'palette-baseline.json'),request=join(out,'request.json'),output=join(out,'observed.json');
  writeFileSync(p,JSON.stringify(pkg));writeFileSync(request,JSON.stringify({ticks:121}));
  const child=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',p,'--observe-runtime',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
  const raw=join(out,'process.json');writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);
  const r=JSON.parse(readFileSync(output,'utf8'));assert.equal(r.tick,121);assert.equal(r.controller_resources.actualMeshDecodes,4);assert.equal(r.renderSnapshot.payload.controller.observation.actors.length,32);assert.equal(r.controller_palette,undefined);
  files.push(request,output,raw,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,output,missingNumericConsumer:true,actualTick:121,actualActors:32,window:'UNAVAILABLE',gpu:'NOT_INSTALLED',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-palette-baseline.ts','scripts/engine/controller-player-fixture.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',...nativeRuntimeEvidenceSources(),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-PALETTE-CONTRACT.json'],()=>files);
