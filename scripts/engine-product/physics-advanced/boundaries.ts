import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const server='crates/servers/physics/src/',runtime='crates/engine-runtime/src/';
const obligations:[string,string,string][]=[
 ['3d-cold-selection',server+'assemblies.rs','$n!=3||self.tick!=0||self.advanced.is_some()'],
 ['shared-members',server+'assemblies.rs','!owned_bodies.insert(*id)'],
 ['external-edge',server+'assemblies.rs','!edges.contains(&j.id)'],
 ['partial-removal',server+'assemblies.rs','d.bodies.iter().any(|b|!removals.contains(b.as_str()))'],
 ['joint-ownership',server+'assemblies.rs','a.joints.contains_key(id)'],
 ['whole-pose',server+'assemblies.rs','poses.len()!=d.bodies.len()'],
 ['reset-velocity',server+'assemblies.rs','body.set_linvel(Vector::ZERO,true)'],
 ['versioned-sdk',runtime+'systems/physics_assemblies.rs','request.version!="physics-assemblies/1"||request.dimension!="3d"'],
 ['all-member-authority',runtime+'systems/physics_assemblies.rs','!self.may_control(id,key,writable,namespace)'],
 ['shared-budget',runtime+'systems/physics_assemblies.rs','MAX_COMMANDS-self.pending.len()-self.pending_characters.len()-self.pending_removals.len()-self.pending_births.len()'],
 ['deferred-queue',runtime+'systems/physics_assemblies.rs','self.pending.extend(commands)'],
 ['whole-delete-transaction',runtime+'systems/physics_assemblies.rs','store.queue_engine_structure(objects.into_iter().map('],
 ['motion-conflict',runtime+'systems/physics_motion.rs','self.pending_assembly_body(id)'],
 ['selection-restore',runtime+'systems/physics/checkpoint.rs','self.advanced!=candidate.world.has_advanced_physics()'],
 ['definition-restore',runtime+'systems/physics/checkpoint.rs','expected_assemblies!=candidate.world.assembly_definitions()'],
 ['whole-authority-restore',runtime+'systems/physics/checkpoint.rs','!systems.iter().any(|s|d.bodies.iter().all('],
 ['backend-mode',server+'checkpoint_advanced.rs','info.0==ifdriven{Motion::Kinematic}else{Motion::Dynamic}'],
 ['backend-joints',server+'checkpoint_advanced.rs','connected.get(id)==Some(&!driven)'],
 ['prefab-reject',runtime+'systems/physics_prefab.rs','driver.world.has_advanced_physics()'],
 ['web-reject','studio/workspace/web-player-service.ts',"'scene_catalog'innative||p.physics"],
];
export function validateAssemblyBoundaries(get=read){
 for(const [name,path,needle]of obligations){const code=clean(get(path));assert(code.includes(needle),name);if(name==='shared-budget'||name==='prefab-reject')assert.equal(code.split(needle).length-1,2,name+' must guard both paths');}
 for(const validator of ['checkpoint_storage','checkpoint_numeric','checkpoint_body_policy','checkpoint_mass','checkpoint_membership','checkpoint_joints','checkpoint_contact_graph','checkpoint_solver_buckets','checkpoint_contact_cache','checkpoint_broad_phase','checkpoint_state_schema'])assert(clean(get(server+'checkpoint_advanced.rs')).includes(validator+'::'),validator);
 assert(!clean(get(runtime+'systems/physics_assemblies.rs')).includes('self.world.apply('),'Guest mutates solver');
 assert(!/pub\s+(?:advanced|backend)\s*:/u.test(get(server+'lib.rs')),'Public mutable solver');
 assert(!/ai_game_world|ai_game_runtime|ai_game_platform|winit::|std::fs|std::thread/u.test(get(server+'assemblies.rs')),'Server crosses owner');
 return {groupsAndModes:'Physics Server',authorityAndIntents:'World Systems',commitAndFailure:'Runtime',devicePorts:'Platform unchanged',physicsModel:'nodal springs and rigid bones',performance:'NOT_QUALIFIED',devices:'INDEPENDENT'};
}
export function assemblyControls(){
 const rows=obligations.map(([name,path,needle])=>{const original=clean(read(path)),changed=original.replace(needle,'REMOVED_ASSEMBLY_BOUNDARY');assert.notEqual(changed,original,name);assert.throws(()=>validateAssemblyBoundaries(p=>p===path?changed:read(p)),Error,name);return 'assemblies-'+name;});
 for(const name of ['checkpoint_storage','checkpoint_numeric','checkpoint_body_policy','checkpoint_mass','checkpoint_membership','checkpoint_joints','checkpoint_contact_graph','checkpoint_solver_buckets','checkpoint_contact_cache','checkpoint_broad_phase','checkpoint_state_schema']){
  const path=server+'checkpoint_advanced.rs',changed=read(path).replaceAll(name+'::','REMOVED::');assert.throws(()=>validateAssemblyBoundaries(p=>p===path?changed:read(p)),Error,name);rows.push('assemblies-restore-'+name);
 }
 return rows;
}
