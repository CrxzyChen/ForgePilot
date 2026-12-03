import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { copyNativeAnimationPoseRequests, validateNativeAnimationPoseObservation } from '../../studio/resource-validation/native-animation-pose.ts';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import type { NativeObservationIdentity } from '../../studio/resource-validation/native-component-observation.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-deformation-runtime',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-deformation-runtime/run-'));
const files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const expected=[
  'animation_deformation_thirty_two_independent_profiles_targets_masks_sockets_and_root_consumption',
  'animation_deformation_guest_scalar_writes_are_committed_not_engine_owned_and_late_bounds_rollback',
  'animation_deformation_complete_memory_wire_future_outputs_and_profile_revision_match',
  'animation_deformation_cold_profiles_input_sets_versions_keys_and_foreign_bones_reject',
  'animation_deformation_structural_extra_missing_and_disabled_inputs_reject_before_solver',
];
let program:Record<string,any>;
await runEngineGate('R15','r15-render-animation/1','deformation-runtime','INTERNAL_DEFORMATION_RUNTIME_PARTIAL_NOT_ACCEPTED',[
  {id:'five-real-source7-retarget-ik-scalar-morph-atomic-input-and-complete-save-tests',run(){
    const path=join(output,'program.json'),args=['test','--locked','-p','ai-game-runtime','--lib','native_program::animation_deformation_tests::','--','--nocapture'];
    const child=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:8*1024*1024,
      env:{...process.env,R15_DEFORMATION_TRANSPORT_FIXTURE:path}});
    const log=raw('rust',{command:['cargo',...args],fixtureOutput:path,exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr,expected});
    assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);
    const cases=[...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m=>({id:m[1],status:m[2]}));
    assert.equal(cases.length,5);assert(cases.every(c=>c.status==='ok'));
    assert.deepEqual(cases.map(c=>c.id).sort(),expected.map(id=>'native_program::animation_deformation_tests::'+id).sort());
    assert(child.stdout.includes('5 passed; 0 failed; 0 ignored;'));
    program=JSON.parse(readFileSync(path,'utf8'));files.push(path);
    return{log,cases,actors:32,ticks:600,bones:16,morphTargets:2,coldCornerIds:1536,
      scope:'Actual analytic target and retarget/socket output; morph resource and scalar weights only. No fabricated corner/GPU output.'};
  }},
  {id:'actual-process-constrained-dto2-and-strict-scalar-resource-closure-validation',async run(){
    assert(program);const client=new NativeRuntimeClient({executable:runtime,projectRoot:resolve('.')});
    try{
      const identity=await client.request<NativeObservationIdentity>(program);
      const hash=program.components.find(([,c]:any)=>c.component_type==='animation:root-state')[1].value.sourceHash;
      const actors=copyNativeAnimationPoseRequests([0,1].map(i=>({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),sourceHash:hash,
        actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]})));
      const receipt=await client.request({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:identity.session,revision:identity.revision,expected_tick:0,actors}});
      const result=validateNativeAnimationPoseObservation(receipt,actors,identity);assert.equal(result.actors.length,2);
      for(const p of result.actors){assert.equal(p.version,'native-animation-pose-snapshot/2');assert.equal(p.deformation!.morphBaseHash,'a'.repeat(64));
        assert.deepEqual(Object.keys(p.deformation!.morphWeights),['morph:lift','morph:spread']);assert(!Object.hasOwn(p.poses,'bone:joint0'));}
      for(let mode=0;mode<7;mode++){const bad=structuredClone(result),p=bad.actors[1]!;
        switch(mode){case 0:delete p.deformation;break;case 1:p.version='native-animation-pose-snapshot/1';break;
          case 2:p.deformation!.constraintHash='invalid';break;case 3:p.deformation!.morphWeights['morph:lift']=2;break;
          case 4:p.deformation!.morphWeights['morph:extra']=0;break;case 5:(p.deformation as any).vertices=[];break;
          default:p.deformation!.morphBaseHash='future';}
        assert.throws(()=>validateNativeAnimationPoseObservation(bad,actors,identity));
      }
      return{raw:raw('process',{result,responseNegatives:7}),scope:'Actual clock7 process DTO2; no base mesh-byte verification or vertex consumer admission.'};
    }finally{await client.dispose();}
  }},
  {id:'partial-profile-port-does-not-register-unimplemented-full-selected-controller',run(){
    assert.throws(()=>nativeAnimationSelection({version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json'},'game-project/9'),
      (e:any)=>e.code==='NATIVE_ANIMATION_INVALID');
    return{engine:'INTERNAL_CONSTRAINED_POSE_AND_MORPH_SCALAR_METADATA_IMPLEMENTED',compiler:'CONTROLLER3_UNAVAILABLE',
      guest:'ORDINARY_DECLARED_SCALAR_COMPONENT_WRITES_TESTED',studio:'FULL_RENDER_CONSUMER_UNAVAILABLE',player:'FULL_RENDER_CONSUMER_UNAVAILABLE',
      baseMeshVerification:'NOT_IMPLEMENTED_IN_INTERNAL_RUNTIME_SOURCE',morphGeometry:'NOT_INSTALLED',parentP82_02:'NOT_RUN'};
  }},
],['scripts/engine/check-r15-deformation-runtime.ts','scripts/engine/evidence.ts','docs/design/R15-DEFORMATION-RUNTIME-CONTRACT.json',
  'docs/design/R15-CONTROLLER-CONSTRAINTS-CONTRACT.json','docs/design/R15-CONTROLLER-MORPH-CONTRACT.json',runtime,...nativeRuntimeEvidenceSources()],()=>files);
