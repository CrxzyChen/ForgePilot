import assert from 'node:assert/strict';
import {SelectedAnimationCadence} from '../../studio/engine-math/selected-animation-cadence.ts';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','selected-cadence-settle-before','BASELINE',[{
  id:'one-authoritative-tick-followed-by-unchanged-presentation-never-settles-current-pose',
  run(){
    const policy=new SelectedAnimationCadence(),rows=[];
    for(let frame=0;frame<9;frame++){
      const decision=policy.begin(frame,[{actor:'animation-instance:neutral',revision:'same-control',
        distance:40,playing:true,tick:frame===0?0:1}]).get('animation-instance:neutral')!;
      rows.push({frame,...decision});policy.commit();
    }
    assert.equal(rows[0]!.sampledTick,0);
    assert.equal(rows[4]!.sampledTick,0);
    assert.equal(rows[8]!.sampledTick,0);
    return {observed:rows,desiredLatestPoseAtCadenceFrame4:1,missing:true,
      scope:'Actual pure presenter policy failure witness; not GPU or authoritative clock failure'};
  }
}],['studio/engine-math/selected-animation-cadence.ts','scripts/engine/check-r15-selected-cadence-settle-baseline.ts',
  'docs/design/R15-SELECTED-ANIMATION-RESIDENCY-CONTRACT.json']);
