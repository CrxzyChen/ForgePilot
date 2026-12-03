//! Source-owned fixed definitions and bounded region dependencies. Components stay authoritative.
use super::*;
use crate::native_components::semantic_id;
use ai_game_physics::{BodyInit, BodyState, Command, Shape};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PhysicsResidencySource {
    pub version: String,
    pub focus: String,
    pub radius: f32,
    pub max_resident_bodies: usize,
    pub cells: Vec<PhysicsCell>,
    pub pinned: Vec<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PhysicsCell {
    pub id: String,
    pub bodies: Vec<String>,
    pub requires: Vec<String>,
}
type Bounds<const N: usize> = ([f32; N], [f32; N]);
#[derive(Clone)]
pub(crate) struct ResidencyDefinition<const N: usize> {
    source: PhysicsResidencySource,
    definitions: BTreeMap<String, BodyInit<N>>,
    fingerprints: BTreeMap<String, [u8; 32]>,
    bounds: Vec<Bounds<N>>,
    edges: Vec<Vec<usize>>,
}
#[derive(Clone)]
pub(crate) struct Residency<const N:usize> {
    pub(crate) definition:Rc<ResidencyDefinition<N>>,
    pub(crate) active:Option<BTreeSet<usize>>,
    pub(crate) parked: BTreeSet<String>,
    pub(crate) loads: u64,
    pub(crate) unloads: u64,
}
impl<const N:usize> std::ops::Deref for Residency<N> {
    type Target=ResidencyDefinition<N>;
    fn deref(&self)->&Self::Target{&self.definition}
}
impl<const N:usize> ResidencyDefinition<N> {
    pub(crate) fn restore(self:&Rc<Self>,parked:&BTreeSet<String>,bindings:&[(String,ComponentKey)])->Result<Residency<N>,ExecutionError>{
        if parked.iter().any(|id|!self.definitions.contains_key(id)||!bindings.iter().any(|(b,_)|b==id)){return Err(failure("SDK_PHYSICS_CHECKPOINT_INVALID","Unknown parked binding"));}
        Ok(Residency{definition:self.clone(),parked:parked.clone(),active:None,loads:0,unloads:0})
    }
}
fn invalid(detail: impl std::fmt::Display) -> ExecutionError {
    failure("SDK_PHYSICS_RESIDENCY_SOURCE_INVALID", detail)
}
fn touches<const N: usize>(a: Bounds<N>, b: Bounds<N>) -> bool {
    (0..N).all(|i| a.0[i] <= b.1[i] && a.1[i] >= b.0[i])
}
fn around<const N: usize>(p: [f32; N], radius: f32) -> Bounds<N> {
    (p.map(|v| v - radius), p.map(|v| v + radius))
}

macro_rules! residency {
    ($driver:ident, $variant:ident, $install:ident, $n:literal) => {
        impl $driver {
            pub(crate) fn is_parked(&self, id:&str)->bool {self.residency.as_ref().is_some_and(|r|r.parked.contains(id))}
            pub(crate) fn logical_state(&self,id:&str)->Result<BodyState<$n>,ExecutionError>{
                if self.is_parked(id) {
                    let b=&self.residency.as_ref().unwrap().definitions[id];
                    Ok(BodyState{position:b.body.position,velocity:b.velocity,orientation:b.orientation})
                } else {self.world.read(id).map_err(backend)}
            }
            pub(crate) fn validate_fixed_residency_poses(&self)->Result<(),ExecutionError>{
                if let Some(r)=&self.residency { for (id,b) in &r.definitions {
                    if !self.bindings.contains_key(id)||self.born.contains(id){continue;}
                    let state=self.logical_state(id)?;
                    if state.position!=b.body.position||state.orientation!=b.orientation||state.velocity!=b.velocity {return Err(failure("SDK_PHYSICS_CHECKPOINT_INVALID","Paged fixed pose differs from admitted source"));}
                }}
                Ok(())
            }
            pub(crate) fn logical_fingerprint(&self,id:&str)->Result<[u8;32],ExecutionError>{
                if self.is_parked(id) {Ok(self.residency.as_ref().unwrap().fingerprints[id])}
                else {self.world.body_definition_fingerprint(id).map_err(backend)}
            }
            pub(crate) fn protects_reference(&self,id:&str)->bool {self.residency.as_ref().is_some_and(|r|r.source.focus==id)}
            fn select_residency(&mut self,source:PhysicsResidencySource,definitions:Vec<BodyInit<$n>>,observed:&mut dyn FnMut(&'static str))->Result<(),ExecutionError>{
                if $n!=3 || source.version!="native-physics-residency/1" || !semantic_id(&source.focus)
                    || !self.bindings.contains_key(&source.focus) || !source.radius.is_finite() || !(1. ..=10000.).contains(&source.radius)
                    || source.max_resident_bodies==0 || source.max_resident_bodies>self.world.capacity()
                    || source.cells.is_empty() || source.cells.len()>256 || source.pinned.len()>256 {return Err(invalid("Invalid selection, focus or bounds"));}
                let all:BTreeMap<_,_>=definitions.into_iter().map(|b|(b.body.id.clone(),b)).collect();
                let ids:BTreeMap<_,_>=source.cells.iter().enumerate().map(|(i,c)|(c.id.as_str(),i)).collect();
                if ids.len()!=source.cells.len() || source.pinned.iter().collect::<BTreeSet<_>>().len()!=source.pinned.len()
                    || source.pinned.iter().any(|id|!ids.contains_key(id.as_str())) {return Err(invalid("Unknown/duplicate cell reference"));}
                observed("source-residency-source-admission");
                let mut selected=BTreeMap::new();let mut fingerprints=BTreeMap::new();let mut bounds=Vec::new();let mut edges=Vec::new();
                for c in &source.cells {
                    if !semantic_id(&c.id) || c.bodies.is_empty() || c.bodies.len()>256 || c.requires.len()>32
                        || c.requires.iter().collect::<BTreeSet<_>>().len()!=c.requires.len()
                        || c.requires.iter().any(|id|!ids.contains_key(id.as_str())) {return Err(invalid("Invalid cell or cross-region dependency"));}
                    let mut a=([f32::INFINITY;$n],[f32::NEG_INFINITY;$n]);
                    for id in &c.bodies {
                        let b=all.get(id).ok_or_else(||invalid("Unknown physics binding"))?;
                        if b.body.motion!=Motion::Fixed || b.body.sensor || matches!(b.body.shape,Shape::TriMesh{..}) || selected.contains_key(id) {
                            return Err(invalid("Only unique initial fixed primitive non-sensor bodies can be paged"));
                        }
                        let bound=self.world.body_bounds(id).map_err(backend)?;
                        for i in 0..$n {a.0[i]=a.0[i].min(bound.0[i]);a.1[i]=a.1[i].max(bound.1[i]);}
                        fingerprints.insert(id.clone(),self.world.body_definition_fingerprint(id).map_err(backend)?);
                        let mut definition=b.clone();let admitted=self.world.read(id).map_err(backend)?;
                        definition.orientation=admitted.orientation;definition.velocity=admitted.velocity;definition.body.position=admitted.position;
                        selected.insert(id.clone(),definition);
                    }
                    bounds.push(a);edges.push(c.requires.iter().map(|id|ids[id.as_str()]).collect());
                }
                observed("source-residency-definition-identity");
                self.residency=Some(Residency{definition:Rc::new(ResidencyDefinition{source,definitions:selected,fingerprints,bounds,edges}),active:None,parked:BTreeSet::new(),loads:0,unloads:0});
                observed("source-residency-definition-install");
                self.refresh_residency(false)?;
                observed("source-residency-first-refresh");
                Ok(())
            }
            // Called after commands and before any character/simulation collision work.
            // Dynamic islands are deliberately not split in version 1.
            pub(crate) fn refresh_residency(&mut self, validate_only:bool)->Result<(),ExecutionError>{
                let Some(r)=&self.residency else{return Ok(())};
                let focus=self.logical_state(&r.source.focus)?;
                let mut volumes=vec![around(focus.position,if validate_only {0.} else {r.source.radius})];
                let mut all=false;
                for id in self.moving.keys() {
                    if self.world.motion(id).map_err(backend)?==Motion::Dynamic {all=true;break;}
                    let body=self.world.read(id).map_err(backend)?;
                    let bound=self.world.body_bounds(id).map_err(backend)?;
                    // Bounding sphere covers arbitrary orientation about the body origin.
                    let shape_radius=(0..$n).map(|i|(bound.0[i]-body.position[i]).abs().max((bound.1[i]-body.position[i]).abs()).powi(2)).sum::<f32>().sqrt();
                    let speed=if validate_only {0.} else {body.velocity.iter().map(|v|v*v).sum::<f32>().sqrt()/60.};
                    let character=self.pending_characters.iter().filter(|c|&c.body==id).map(|c|c.translation.iter().map(|v|v*v).sum::<f32>().sqrt()+c.settings.offset+c.settings.snap_to_ground).fold(0.,f32::max);
                    volumes.push(around(body.position,shape_radius+speed+character+if validate_only {0.} else {1.}));
                }
                let mut active:BTreeSet<usize>=r.source.cells.iter().enumerate().filter(|(i,c)|all||(validate_only && c.bodies.iter().any(|id|self.bindings.contains_key(id)&&!r.parked.contains(id)))||r.source.pinned.contains(&c.id)||c.bodies.contains(&r.source.focus)||volumes.iter().any(|v|touches(*v,r.bounds[*i]))).map(|(i,_)|i).collect();
                let mut pending:Vec<_>=active.iter().copied().collect();
                while let Some(i)=pending.pop(){for &j in &r.edges[i]{if active.insert(j){pending.push(j);}}}
                if !validate_only && r.active.as_ref()==Some(&active) && self.world.len()<=r.source.max_resident_bodies {return Ok(());}
                let desired:BTreeSet<String>=r.source.cells.iter().enumerate().filter(|(i,_)|!active.contains(i)).flat_map(|(_,c)|c.bodies.iter()).filter(|id|self.bindings.contains_key(*id)&&!self.born.contains(*id)).cloned().collect();
                if self.bindings.len()-desired.len()>r.source.max_resident_bodies {return Err(failure("SDK_PHYSICS_RESIDENCY_BUDGET","Required collision closure exceeds resident-body budget"));}
                if validate_only {
                    if self.world.len()>r.source.max_resident_bodies || r.parked.iter().any(|id|!desired.contains(id)){return Err(failure("SDK_PHYSICS_CHECKPOINT_INVALID","Required collision body was parked"));}
                    return Ok(());
                }
                let unload:Vec<_>=desired.difference(&r.parked).cloned().collect();
                let load:Vec<_>=r.parked.difference(&desired).cloned().collect();
                let removals:Vec<_>=unload.iter().map(|id|Command::Remove{id:id.clone()}).collect();
                let insertions:Vec<_>=load.iter().map(|id|Command::InsertConfigured(r.definitions[id].clone())).collect();
                // Source capacity and the complete required closure are checked before mutation.
                for chunk in removals.chunks(ai_game_physics::MAX_COMMANDS){self.world.apply(chunk).map_err(backend)?;}
                for chunk in insertions.chunks(ai_game_physics::MAX_COMMANDS){self.world.apply(chunk).map_err(backend)?;}
                let r=self.residency.as_mut().unwrap();r.parked=desired;r.active=Some(active);r.loads+=load.len() as u64;r.unloads+=unload.len() as u64;
                Ok(())
            }
            pub(crate) fn require_query_region(&self,bounds:Bounds<$n>)->Result<(),StorageError>{
                if let Some(r)=&self.residency {
                    let missing:Vec<_>=r.source.cells.iter().enumerate().filter(|(i,c)|touches(bounds,r.bounds[*i])&&c.bodies.iter().any(|id|r.parked.contains(id))).map(|(_,c)|c.id.as_str()).collect();
                    if !missing.is_empty(){return Err(StorageError{code:"SDK_PHYSICS_QUERY_UNAVAILABLE",operation:None,key:None,detail:serde_json::json!({"version":"physics-query-availability/1","unavailableCells":missing}).to_string()});}
                }
                Ok(())
            }

        }
        impl<V:ComponentValidator+'static> NativeExecution<V>{
            pub(crate) fn $install(&mut self,source:PhysicsResidencySource,definitions:Vec<BodyInit<$n>>,observed:&mut dyn FnMut(&'static str))->Result<(),ExecutionError>{
                let physics=self.systems.physics.as_ref().ok_or_else(||invalid("Physics is required"))?;
                let mut physics=physics.borrow_mut();
                let PhysicsSystem::$variant(driver)=&mut *physics else{return Err(invalid("Dimension mismatch"))};
                let revision=format!("{:x}",Sha256::digest(serde_json::to_vec(&(&self.revision,&source)).map_err(|e|invalid(e))?));
                observed("source-residency-source-revision");driver.select_residency(source,definitions,observed)?;self.revision=revision;Ok(())
            }
        }
    }
}
residency!(PhysicsSystem2, Two, install_residency2d, 2);
residency!(PhysicsSystem3, Three, install_residency3d, 3);
