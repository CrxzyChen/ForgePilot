import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const nav='crates/servers/navigation/src/avoidance.rs',map='crates/servers/navigation/src/map2d.rs',port='crates/engine-runtime/src/systems/navigation/physics_port.rs',binding='crates/engine-runtime/src/systems/navigation_binding.rs',save='crates/servers/navigation/src/extensions.rs',regions='crates/servers/navigation/src/residency.rs',planar='crates/servers/physics/src/planar.rs';
export function validateNavigationBoundaries(get=read){
 const code=(p:string)=>clean(get(p));
 assert(code(nav).includes('samples.len()>MAX_AGENTS'),'Unbounded avoidance agent input');
 assert(code(nav).includes('neighbors.truncate(config.neighbors)'),'Unbounded neighbor candidates');
 assert(code(nav).includes('if!saturated&&s.token.is_some()'),'Saturation can move');
 assert(code(nav).includes('Arc::ptr_eq(&context.frame,&batch.frame)')&&code(nav).includes('batch.tick!=tick')&&code(nav).includes('batch.revision!=self.revision'),'Avoidance freshness fence lost');
 assert(code(nav).includes('saved.as_ref()!=Some(token)'),'Request token fence lost');
 assert(code(map).includes('>MAX_MAP2D_VERTICES'),'Map budget lost');
 assert(code(port).includes('p.pending.len()+p.pending_characters.len()+p.pending_removals.len()+p.pending_births.len()>=MAX_COMMANDS'),'Navigation split physical queue budget');
 assert(code(port).includes('self.nav_validate(id,translation)?'),'Navigation bypasses physical admission');
 assert(code(binding).includes('p.may_control(body,key,&writable,namespace.as_deref())'),'Navigation write authority lost');
 assert(code(save).includes('e.map_hash!=map_hash(&map)?')&&code(save).includes('e.avoidance!=avoidance'),'Selected save source fence lost');
 assert(code(regions).includes('!self.resident.contains_key(&region)&&searching'),'Live path query mesh may be evicted');
 assert(code(planar).includes('for_in0..3')&&code(planar).includes('pipeline.cast_shape('),'Physical sweep budget or collision authority lost');
 return {mapPathAvoidance:'Navigation Server',physicalCorrection:'Physics Server',bindingsAndQueue:'World Systems',lifecycleSave:'Runtime',performance:'NOT_QUALIFIED',devices:'INDEPENDENT'};
}
export function navigationControls(){
 const rows:[string,string,(s:string)=>string][]=[
  ['agent-budget',nav,s=>s.replace('samples.len()>MAX_AGENTS','false')],['neighbor-budget',nav,s=>s.replace('neighbors.truncate(config.neighbors)','neighbors.truncate(999)')],['saturation',nav,s=>s.replace('!saturated&&s.token.is_some()','s.token.is_some()')],
  ['instance-frame',nav,s=>s.replace('Arc::ptr_eq(&context.frame,&batch.frame)','true')],['tick',nav,s=>s.replace('batch.tick!=tick','false')],['mesh-generation',nav,s=>s.replace('batch.revision!=self.revision','false')],['request-generation',nav,s=>s.replace('saved.as_ref()!=Some(token)','false')],
  ['map-budget',map,s=>s.replace('>MAX_MAP2D_VERTICES','>usize::MAX')],['queue-budget',port,s=>s.replace('+p.pending_characters.len()','+0')],['physics-admission',port,s=>s.replace('self.nav_validate(id,translation)?','()')],['authority',binding,s=>s.replace('p.may_control(body,key,&writable,namespace.as_deref())','true')],['source-save',save,s=>s.replace('e.map_hash!=map_hash(&map)?','false')],['live-mesh',regions,s=>s.replace('&&searching','&&false')],['sweep-budget',planar,s=>s.replace('for_in0..3','for_in0..1000')],
 ];
 return rows.map(([name,path,mutate])=>{const original=clean(read(path));assert.notEqual(mutate(original),original,name);assert.throws(()=>validateNavigationBoundaries(p=>p===path?mutate(original):read(p)),Error,name);return 'navigation-'+name;});
}
