import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8'),clean=(s:string)=>s.replace(/\/\*[\s\S]*?\*\//gu,'').replace(/\/\/[^\n]*/gu,'').replace(/\s+/gu,'');
const server='crates/servers/navigation/src/',runtime='crates/engine-runtime/src/';
const obligations:[string,string,string][]=[
 ['explicit-version',server+'residency.rs','source.version!=ifdynamic{"native-navigation-regions/2"}else{"native-navigation-regions/1"}'],
 ['cold-region-budget',server+'residency.rs','source.regions.len()>ifdynamic{MAX_GRAPH_REGIONS}else{MAX_REGIONS}'],
 ['cold-link-budget',server+'residency.rs','source.portals.len()>ifdynamic{MAX_GRAPH_PORTALS}else{256}'],
 ['resident-budget',server+'residency.rs','!(1..=8).contains(&source.max_resident)'],
 ['live-revision',server+'residency/topology.rs','revision!=self.revision||revision>=MAX_REVISION'],
 ['atomic-preflight',server+'residency/topology.rs','self.validate_topology(&state)?;'],
 ['duplicate-targets',server+'residency/topology.rs','!seen.insert((region,id))'],
 ['immutable-link-ends',server+'residency/topology.rs','p.regions!=original.regions'],
 ['exact-anchors',server+'residency/topology.rs','positions.len()!=active.len()||active.iter().any(|id|!positions.contains_key(id))'],
 ['noop-stable',server+'residency/topology.rs','m.topology.as_ref()==Some(&state)'],
 ['query-release',server+'residency/topology.rs','t.query=None;t.route=None;'],
 ['cancel-stays-terminal',server+'residency/topology.rs','if!matches!(t.state,State::Cancelled)'],
 ['disabled-mesh-retire',server+'residency/topology.rs','self.resident.retain(|i,_|!state.disabled.contains(&self.source.regions[*i].id))'],
 ['old-save-strict',server+'residency/checkpoint.rs','!dynamic&&value.get("payload").and_then(|v|v.get("graph")).is_some()'],
 ['cold-source-bound',server+'residency/checkpoint.rs','saved.source_hash!=world.source_hash'],
 ['exact-live-fifo',server+'residency/checkpoint.rs','world.pending=saved.pending.into()'],
 ['restore-lru',server+'residency/checkpoint.rs','meshes.acquire(index,&mutworld.work,&mutfalse)?'],
 ['install-whole-authority',runtime+'systems/navigation.rs','self.control.definitions.iter().any(|s|source.agents.iter().all('],
 ['call-whole-authority',runtime+'systems/navigation_regions.rs','nav.definition.agents.values().all(|a|{solver.borrow().nav_authorized('],
 ['raw-coordinate-bounds',runtime+'systems/navigation_regions.rs','n.abs()>100000.'],
 ['shared-queued-validation',runtime+'systems/navigation_regions.rs','nav.world.validate_region_changes(combined.expected_revision,&combined.changes)'],
 ['deferred-intent',runtime+'systems/navigation_regions.rs','nav.pending_regions=Some(combined)'],
 ['failed-intent-clear',runtime+'systems/mod.rs','n.pending_regions=None'],
 ['pending-save-reject',runtime+'systems/navigation/checkpoint.rs','self.pending_regions.is_some()'],
 ['graph-restore-owner',runtime+'systems/navigation/checkpoint.rs','nav::World::restore_region_graph('],
 ['explicit-compiler','studio/compiler/native-navigation.ts','selection==="native-scene-navigation/3"'],
 ['web-reject','studio/workspace/web-player-service.ts',"'scene_catalog'innative||p.physics"],
];
export function validateRegionalBoundaries(get=read){
 for(const [name,path,needle]of obligations)assert(clean(get(path)).includes(needle),name);
 const topology=clean(get(server+'residency/topology.rs'));assert(topology.indexOf('t.query=None;t.route=None;')<topology.indexOf('m.install_topology(state)'),'Native query must die before mesh eviction');
 assert(!/ai_game_world|ai_game_runtime|ai_game_platform|winit::|std::fs|std::thread/u.test(get(server+'residency/topology.rs')),'Navigation crosses owner');
 assert(!clean(get(runtime+'systems/navigation_regions.rs')).includes('.update_regions('),'Guest mutates graph before commit');
 const schema=JSON.parse(get('schemas/native-navigation-regional-source.schema.json'));assert.equal(schema.properties.version.const,'native-navigation/4');assert.equal(schema.properties.regions.properties.regions.maxItems,256);assert.equal(schema.properties.regions.properties.portals.maxItems,1024);
 return {topologyAndMeshes:'Navigation Server',authorityAndIntents:'World Systems',commitAndRestore:'Runtime',motion:'Physics Server',platform:'unchanged',fullWorldPaging:'OUT_OF_SCOPE',performance:'NOT_QUALIFIED'};
}
export function regionalControls(){return obligations.map(([name,path,needle])=>{const original=clean(read(path)),changed=original.replace(needle,'REMOVED_REGION_BOUNDARY');assert.notEqual(changed,original,name);assert.throws(()=>validateRegionalBoundaries(p=>p===path?changed:read(p)),Error,name);return 'region-graph-'+name;});}
