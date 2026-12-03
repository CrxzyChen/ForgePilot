import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {controllerProjectEvidence} from './controller-project-evidence.ts';
import {animationSkinPalette} from '../../studio/animation/animation-skinning.ts';
import {sampleAnimationInstance} from '../../studio/animation/animation-instance-sampling.ts';
import {runEngineGate} from './evidence.ts';
const parent='artifacts/engine-functional/R15/controller-project-admission/run-4ZU9Rz/result.json',actual=controllerProjectEvidence(parent);
mkdirSync('artifacts/engine-functional/r15-controller-palette-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-palette-baseline/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-palette-baseline','BASELINE',[{
  id:'actual-basic-clock-palette-does-not-consume-committed-controller-retarget-ik-pose',run(){
    const source=actual.source,pose=actual.journey.samples[0].actors[0],skinId=source.skins[0].id;
    const sampled=sampleAnimationInstance(source,{schemaVersion:'1.0.0',id:pose.instance,animationId:source.animationId,clipId:'clip:idle',anchorTick:0,
      positionTick:0,simulationTicksPerSecond:60,speed:{numerator:1,denominator:1},playing:true,loop:true} as any,0);
    const old=animationSkinPalette(source,skinId,new Map(sampled.poses.map(p=>[p.id,p.pose]))),wanted=animationSkinPalette(source,skinId,new Map(Object.entries(pose.poses)) as any);
    let error=0;for(const [id,m] of wanted)for(let i=0;i<16;i++)error=Math.max(error,Math.abs(m[i]-old.get(id)![i]));assert(error>.1);
    const raw=join(out,'mismatch.json');writeFileSync(raw,JSON.stringify({legacy:Object.fromEntries(old),wanted:Object.fromEntries(wanted),maxMatrixError:error,
      actualCommittedTick:pose.committedTick,actualControllerHash:pose.sourceHash,scope:'Actual32actor process fixture first snapshot; basic-clock palette lacks committed constraint input.'},null,2));files.push(raw);
    return{raw,maxMatrixError:error,fullControllerPalette:'UNAVAILABLE',viewport:'UNAVAILABLE',player:'UNAVAILABLE'};
  }
}],['scripts/engine/check-r15-controller-palette-baseline.ts','scripts/engine/controller-project-evidence.ts','scripts/engine/controller-project-resource-fixture.ts',
  'studio/animation/animation-skinning.ts','studio/animation/animation-instance-sampling.ts','studio/engine-math/animation-math.ts',
  'docs/design/R15-CONTROLLER-PALETTE-CONTRACT.json',...actual.files],()=>files);
