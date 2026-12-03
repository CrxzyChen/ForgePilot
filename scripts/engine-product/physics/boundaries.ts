import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
const clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const root='crates/servers/physics/src/lib.rs',queue='crates/engine-runtime/src/systems/physics_joints.rs',wire='crates/servers/physics/src/checkpoint_wire.rs',extended='crates/servers/physics/src/checkpoint_extended.rs',authority='crates/engine-runtime/src/systems/physics/checkpoint.rs',source='crates/engine-runtime/src/admission/physics.rs';
export function validatePhysicsBoundaries(get=read){
 const code=(p:string)=>clean(get(p));
 assert(!/pub(?:backend|joints_by_body|compound_parts):/u.test(code(root)),'Physics backend owner exposed');
 assert(code(queue).includes('request.version!="physics-joints/1"'),'Joint command version bypassed');
 assert(code(queue).includes('foridin[&definition.body1,&definition.body2]')&&code(queue).includes('!self.may_control(id,key,writable,namespace)'),'Joint endpoint authority bypassed');
 assert(code(queue).includes('MAX_COMMANDS-self.pending.len()-self.pending_characters.len()-self.pending_removals.len()-self.pending_births.len()'),'Joint queue budget split');
 assert(code(queue).includes('self.pending.extend(commands)')&&!code(queue).includes('self.world.apply('),'Guest directly mutates solver');
 assert(code(root).includes('ifself.joint_dirty{returnErr(error("PHYSICS_CHECKPOINT_PENDING_JOINTS",None));}'),'Incomplete solver capture allowed');
 assert(code(wire).includes('ifself.policy==3{crate::checkpoint_extended::validate('),'New wire bypasses semantic preflight');
 for(const validator of ['checkpoint_joints','checkpoint_numeric','checkpoint_mass','checkpoint_membership','checkpoint_contact_graph','checkpoint_contact_cache','checkpoint_solver_buckets','checkpoint_broad_phase','checkpoint_state_schema'])assert(code(extended).includes(validator+'::'),'Extended save omitted '+validator);
 assert(code(authority).includes('expected!=candidate.world.joint_definitions()'),'Restore lost immutable joint authority');
 assert(code(authority).includes('self.joint_connections.get(id)!=Some(&connected)')&&code(authority).includes('!systems.iter().any(|s|[&joint.body1,&joint.body2]'),'Restore lost connection authority');
 assert(code(source).includes('if!compound_selected{returnErr(error(')&&code(source).includes('SDK_PHYSICS_COMPOUND_SELECTION'),'Old source admits compound geometry');
 return {solver:'Physics Server',declarations:'authoring IR',bindingsAndIntents:'World Systems',orderingAndFailure:'Runtime',externalPreflight:'version 3; old version 2 retained',performance:'NOT_QUALIFIED',devices:'INDEPENDENT'};
}
export function physicsControls(){
 const rows:[string,string,(s:string)=>string][]=[
  ['backend-public',root,s=>s.replace('pub(super) backend: PhysicsWorld,','pub backend: PhysicsWorld,')],
  ['joint-version',queue,s=>s.replace('request.version != "physics-joints/1"','false')],
  ['second-endpoint',queue,s=>s.replace('[&definition.body1, &definition.body2]','[&definition.body1]')],
  ['endpoint-authority',queue,s=>s.replace('!self.may_control(id, key, writable, namespace)','false')],
  ['shared-budget',queue,s=>s.replace('- self.pending.len()','- 0')],
  ['direct-solver',queue,s=>s+'\nfn bad(){self.world.apply(commands);}'],
  ['pending-save',root,s=>s.replace('if self.joint_dirty','if false')],
  ['joint-graph',extended,s=>s.replace('checkpoint_joints::','removed::')],
  ['compound-cache',extended,s=>s.replace('checkpoint_contact_cache::','removed::')],
  ['source-authority',authority,s=>s.replace('expected!=candidate.world.joint_definitions()','false')],
  ['connection-authority',authority,s=>s.replace('self.joint_connections.get(id)!=Some(&connected)','false')],
  ['old-source',source,s=>s.replace('if !compound_selected','if false')],
 ];
 return rows.map(([name,path,mutate])=>{assert.notEqual(mutate(read(path)),read(path),name);assert.throws(()=>validatePhysicsBoundaries(p=>p===path?mutate(read(p)):read(p)),Error,name);return 'physics-'+name;});
}
