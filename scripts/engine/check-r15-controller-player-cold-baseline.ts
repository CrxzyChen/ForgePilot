import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {nativeAnimationDeliveryClosure} from '../../studio/compiler/native-animation-delivery.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-cold-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-cold-baseline/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-player-cold-baseline','BASELINE',[
  {id:'actual-independent-metadata-only-player13-does-not-check-seven-resource-file-drifts',run(){
    const f=createControllerProjectFixture(out),pkg=controllerPlayerFixture(f),packagePath=join(f.root,'metadata-only13.json');writeFileSync(packagePath,JSON.stringify(pkg));
    const request=join(out,'request.json');writeFileSync(request,JSON.stringify({ticks:0}));files.push(packagePath,request);
    const closure=nativeAnimationDeliveryClosure(f.root,[f.definition]);assert.equal(closure.files.length,7);const rows=[];
    for(const [i,file]of closure.files.entries()){
      const path=join(f.root,file.path),before=readFileSync(path),observation=join(out,'observed-'+i+'.json');
      try{writeFileSync(path,Buffer.concat([before,Buffer.from(' ')]));
        const child=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',packagePath,'--observe-runtime',observation,'--request',request],
          {encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
        const raw=join(out,'process-'+i+'.json');writeFileSync(raw,JSON.stringify({file:file.path,exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(raw);
        assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);files.push(observation);
        const observed=JSON.parse(readFileSync(observation,'utf8'));assert.equal(observed.renderSnapshot.payload.controller.observation.actors.length,32);
        rows.push({path:file.path,raw,guard:'NOT_INSTALLED',actualResourceDriftAccepted:true});
      }finally{writeFileSync(path,before);}
    }
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{rows,scope:'Actual missing cold byte guard in the internal Core pose process. Compiler/window guards stay unavailable; no claim of full Player resource support.',normalWindow:'UNAVAILABLE'};
  }}
],['scripts/engine/check-r15-controller-player-cold-baseline.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/controller-player-fixture.ts',...nativeRuntimeEvidenceSources(),'target/debug/ai-game-player.exe','target/debug/game-runtime.exe',
  'docs/design/R15-CONTROLLER-PLAYER-COLD-CONTRACT.json'],()=>files);
