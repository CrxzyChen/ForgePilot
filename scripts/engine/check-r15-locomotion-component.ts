import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync,mkdtempSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-locomotion-component',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-locomotion-component/run-'));
const files:string[]=[];
const expected=[
  'thirty_two_controller_components_round_trip_without_nested_json_or_pose_fields',
  'active_fade_deferred_parameters_and_completed_sentinel_restore_exactly',
  'missing_unknown_wrong_types_and_noncanonical_transition_fields_reject',
  'alias_mapping_must_be_complete_unique_bounded_and_semantic',
  'codec_output_fits_real_registry_and_engine_ownership_rejects_guest_writes',
];
await runEngineGate('R15','r15-render-animation/1','locomotion-component','INTERNAL_COMPONENT_CODEC_PARTIAL_NOT_ACCEPTED',[
  {id:'strict-scalar-codec-native-registry-ownership-save-fade-alias-and-resource-negatives',run(){
    const args=['test','--locked','-p','ai-game-runtime','--lib','locomotion_component','--','--nocapture'];
    const r=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:8*1024*1024});
    const raw=join(output,'rust.json');writeFileSync(raw,JSON.stringify({command:['cargo',...args],exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2)+'\n');files.push(raw);
    assert(!r.error);assert.equal(r.status,0,r.stdout+r.stderr);
    const cases=[...r.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m=>({id:m[1],status:m[2]}));
    assert.equal(cases.length,5);assert(cases.every(c=>c.status==='ok'));
    assert.deepEqual(cases.map(c=>c.id.split('::').at(-1)).sort(),[...expected].sort());
    assert(r.stdout.includes('5 passed; 0 failed; 0 ignored;'));
    return {raw,cases,scope:'Internal codec and real registry/world authority only. No runtime controller driver/pose/root-motion installation or host qualification.'};
  }},
  {id:'codec-does-not-grant-selected-controller-admission',run(){
    assert.throws(()=>nativeAnimationSelection({version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json'},'game-project/9'),(e:unknown)=>(e as {code:string}).code==='NATIVE_ANIMATION_INVALID');
    return {codec:'IMPLEMENTED_INTERNAL',runtimeController:'NOT_IMPLEMENTED',compiler:'UNAVAILABLE',guest:'UNAVAILABLE',studio:'UNAVAILABLE',player:'UNAVAILABLE',parentP82_02:'NOT_RUN'};
  }},
],['scripts/engine/check-r15-locomotion-component.ts','scripts/engine/evidence.ts','docs/design/R15-LOCOMOTION-COMPONENT-CONTRACT.json','docs/design/R15-LOCOMOTION-CONTROLLER-CONTRACT.json','studio/compiler/native-animation.ts',...nativeRuntimeEvidenceSources()],()=>files);
