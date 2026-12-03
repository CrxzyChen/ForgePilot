//! Opaque, engine-issued driver candidates. External bytes cannot construct this
//! type. Final execution/permission and external solver admission remain separate.
use super::*;
use sha2::{Digest, Sha256};
pub(crate) mod definitions;
mod wire;
pub(crate) use wire::SystemMetadata;

pub(crate) struct SystemCheckpoint<const N: usize, S = ai_game_physics::Checkpoint> {
    solver: S,
    revision: String,
    source_digest: [u8; 32],
    bindings: Vec<(String, ComponentKey)>,
    born: BTreeSet<String>,
    parked: BTreeSet<String>,
    character_results: BTreeMap<String, ai_game_physics::CharacterMovement>,
}

pub(crate) enum PhysicsCheckpoint {
    Two(SystemCheckpoint<2>),
    Three(SystemCheckpoint<3>),
}

/// Detached backend state after external semantic/canonical admission. Source
/// authority remains with PhysicsDefinition; no VM, live driver or Rc is stored.
pub(crate) enum PreparedPhysics {
    Two { world: ai_game_physics::two::World, saved: SystemCheckpoint<2, ()> },
    Three { world: ai_game_physics::three::World, saved: SystemCheckpoint<3, ()> },
}
pub(crate) enum PhysicsRestore<'a> {
    Checkpoint(&'a PhysicsCheckpoint),
    Prepared(PreparedPhysics),
}

pub(crate) struct SystemDefinition<const N:usize> {
    bindings:BTreeMap<String,ComponentKey>,
    fingerprints:BTreeMap<String,[u8;32]>,
    world_fingerprint:[u8;32],
    joints:BTreeMap<String,ai_game_physics::Joint>,
    joint_connections:BTreeMap<String,bool>,
    compound_joints:bool,
    assemblies:BTreeMap<String,ai_game_physics::Assembly>,
    assembly_modes:BTreeMap<String,ai_game_physics::AssemblyMode>,
    advanced:bool,
    prefabs:Option<BTreeMap<String,super::super::physics_prefab::CompiledPrefab<N>>>,
    digest:[u8;32],contact_stay:bool,
    residency:Option<Rc<residency::ResidencyDefinition<N>>>,
}
pub(crate) enum PhysicsDefinition {Two(SystemDefinition<2>),Three(SystemDefinition<3>)}
impl PhysicsSystem {
    pub(crate) fn restore_definition(&self)->Result<PhysicsDefinition,ExecutionError>{
        match self {Self::Two(d)=>d.restore_definition().map(PhysicsDefinition::Two),Self::Three(d)=>d.restore_definition().map(PhysicsDefinition::Three)}
    }
}
impl PhysicsSystem {
    pub(crate) fn restored_engine_keys(&self) -> Rc<BTreeSet<ComponentKey>> {
        self.keys(true)
    }
    pub(crate) fn capture_full(
        &self,
        revision: &str,
    ) -> Result<PhysicsCheckpoint, ExecutionError> {
        match self {
            Self::Two(d) => d.capture_driver(revision).map(PhysicsCheckpoint::Two),
            Self::Three(d) => d.capture_driver(revision).map(PhysicsCheckpoint::Three),
        }
    }
    pub(crate) fn validate_restored_components<V: ComponentValidator>(
        &mut self,
        store: &mut ResidentComponents<V>,
        tick: u64,
        expected_solver_tick: u64,
    ) -> Result<(), ExecutionError> {
        let solver_tick = match self {
            Self::Two(d) => d.world.tick(),
            Self::Three(d) => d.world.tick(),
        };
        if solver_tick != expected_solver_tick {
            return Err(invalid("Solver and host ticks differ"));
        }
        store.begin_tick(tick).map_err(storage)?;
        let result = store
            .begin_engine_system(self.keys(true))
            .map_err(storage)
            .and_then(|()| self.stage_initial(store));
        store.rollback_tick().map_err(storage)?;
        if result? != 0 {
            return Err(invalid("Components and solver poses differ"));
        }
        Ok(())
    }
}

impl PhysicsDefinition {
    pub(crate) fn retained_counts(&self)->(usize,usize,usize,usize){
        macro_rules! counts {($d:expr)=>{{let d=$d;(d.bindings.len(),d.bindings.iter().map(|(id,k)|id.len()+k.object.len()+k.component.len()).sum(),64+d.assemblies.values().map(|a|a.id.len()+a.bodies.iter().map(String::len).sum::<usize>()+a.joints.iter().map(String::len).sum::<usize>()+32).sum::<usize>()+d.assembly_modes.keys().map(|id|id.len()+1).sum::<usize>()+d.fingerprints.len()*32+d.joints.values().map(|j|j.id.len()+j.body1.len()+j.body2.len()+128).sum::<usize>()+d.joint_connections.keys().map(|id|id.len()+1).sum::<usize>(),d.prefabs.iter().flat_map(|p|p.values()).map(|p|p.bodies.len()).sum())}}}
        match self{Self::Two(d)=>counts!(d),Self::Three(d)=>counts!(d)}
    }

    pub(crate) fn restore_full_observed(
        &self,
        saved: PhysicsRestore<'_>,
        revision: &str,
        systems: &[NativeSystem],
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<PhysicsSystem, ExecutionError> {
        macro_rules! finish {
            ($definition:ident, $candidate:expr, $variant:ident) => {{
                let mut candidate = $candidate;
                candidate.validate_fixed_residency_poses()?;
                candidate.refresh_residency(true)?;
                observed("restore-driver-residency");
                $definition.validate_restore_authority(&candidate, systems)?;
                observed("restore-driver-authority");
                Ok(PhysicsSystem::$variant(candidate))
            }};
        }
        match (self, saved) {
            (Self::Two(d), PhysicsRestore::Checkpoint(PhysicsCheckpoint::Two(s))) =>
                finish!(d, d.restore_driver_observed(s, revision, observed)?, Two),
            (Self::Three(d), PhysicsRestore::Checkpoint(PhysicsCheckpoint::Three(s))) =>
                finish!(d, d.restore_driver_observed(s, revision, observed)?, Three),
            (Self::Two(d), PhysicsRestore::Prepared(PreparedPhysics::Two { world, saved })) => {
                d.validate_driver_identity(&saved, revision)?;
                observed("restore-solver-prepared-transfer");
                finish!(d, d.assemble_driver(&saved, world, observed)?, Two)
            }
            (Self::Three(d), PhysicsRestore::Prepared(PreparedPhysics::Three { world, saved })) => {
                d.validate_driver_identity(&saved, revision)?;
                observed("restore-solver-prepared-transfer");
                finish!(d, d.assemble_driver(&saved, world, observed)?, Three)
            }
            _ => Err(invalid("Dimension mismatch")),
        }
    }

}

fn invalid(detail: &str) -> ExecutionError {
    failure("SDK_PHYSICS_CHECKPOINT_INVALID", detail)
}

macro_rules! checkpoint {
    ($driver:ident, $module:ident, $n:literal) => {
        impl $driver {
            fn restore_definition(&self)->Result<SystemDefinition<$n>,ExecutionError>{
                if self.world.tick()!=0 {return Err(invalid("Source definition requires a cold solver"));}
                Ok(SystemDefinition{bindings:self.bindings.clone(),fingerprints:self.bindings.keys().map(|id|Ok((id.clone(),self.logical_fingerprint(id)?))).collect::<Result<_,ExecutionError>>()?,
                    world_fingerprint:self.world.world_definition_fingerprint().map_err(backend)?,joints:self.world.joint_definitions(),joint_connections:self.world.joint_definitions().keys().map(|id|Ok((id.clone(),self.world.joint(id).map_err(backend)?.1))).collect::<Result<_,ExecutionError>>()?,compound_joints:self.world.has_compound_joints(),assemblies:self.world.assembly_definitions(),assembly_modes:self.world.assembly_definitions().keys().map(|id|Ok((id.clone(),self.world.assembly(id).map_err(backend)?.1))).collect::<Result<_,ExecutionError>>()?,advanced:self.world.has_advanced_physics(),prefabs:self.prefabs.clone(),digest:self.digest,contact_stay:self.contact_stay,
                    residency:self.residency.as_ref().map(|r|r.definition.clone())})
            }
            #[cfg(test)]
            fn validate_restore_authority(&self,candidate:&Self,systems:&[NativeSystem])->Result<(),ExecutionError>{self.restore_definition()?.validate_restore_authority(candidate,systems)}
            #[cfg(test)]
            fn restore_driver_observed(&self,saved:&SystemCheckpoint<$n>,revision:&str,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{self.restore_definition()?.restore_driver_observed(saved,revision,observed)}

            pub(crate) fn capture_driver(
                &self,
                revision: &str,
            ) -> Result<SystemCheckpoint<$n>, ExecutionError> {
                if !self.pending.is_empty()
                    || !self.pending_characters.is_empty()
                    || !self.pending_removals.is_empty()
                    || !self.pending_births.is_empty()
                    || !self.pending_birth_ids.is_empty()
                    || !self.pending_motion_ids.is_empty()
                    || !self.pending_character_ids.is_empty()
                {
                    return Err(failure(
                        "SDK_PHYSICS_CHECKPOINT_IN_FLIGHT",
                        "Requires a committed command boundary",
                    ));
                }
                Ok(SystemCheckpoint {
                    solver: self.world.checkpoint().map_err(backend)?,
                    revision: revision.into(),
                    source_digest: self.digest,
                    bindings: self
                        .bindings
                        .iter()
                        .map(|(id, key)| (id.clone(), key.clone()))
                        .collect(),
                    born: self.born.clone(),
                    parked: self.residency.as_ref().map_or_else(BTreeSet::new,|r|r.parked.clone()),
                    character_results: self.character_results.clone(),
                })
            }

        }
        impl SystemDefinition<$n> {
            fn validate_restore_authority(&self, candidate: &$driver, systems: &[NativeSystem]) -> Result<(), ExecutionError> {
                let namespaces: BTreeSet<_> = systems.iter().filter_map(|s| s.object_namespace.as_deref()).collect();
                let removable: BTreeSet<_> = systems.iter().flat_map(|s| s.writable.iter()).cloned().collect();
                if self.world_fingerprint != candidate.world.world_definition_fingerprint().map_err(backend)? {
                    return Err(invalid("World definition differs from source"));
                }
                for id in candidate.bindings.keys().filter(|id| !candidate.born.contains(*id)) {
                    if *self.fingerprints.get(id).ok_or_else(||invalid("Unknown initial body"))? != candidate.logical_fingerprint(id)? {
                        return Err(invalid("Initial body definition differs from source"));
                    }
                }
                if self.advanced!=candidate.world.has_advanced_physics(){return Err(invalid("Advanced physics selection differs from source"));}
                let mut expected_assemblies=BTreeMap::new();
                for (id,d) in &self.assemblies {
                    let present=d.bodies.iter().filter(|b|candidate.bindings.contains_key(*b)&&!candidate.born.contains(*b)).count();
                    if present!=0 && present!=d.bodies.len(){return Err(invalid("Assembly has partially removed or replaced members"));}
                    let mode=if present==0{None}else{Some(candidate.world.assembly(id).map_err(backend)?.1)};
                    if present==0 || self.assembly_modes.get(id).copied()!=mode {
                        if !systems.iter().any(|s|d.bodies.iter().all(|id|self.bindings.get(id).is_some_and(|key|candidate.may_control(id,key,&s.writable,s.object_namespace.as_deref())))) {
                            return Err(invalid("Assembly mode or deletion is not source-authorized by one System"));
                        }
                    }
                    if present!=0{expected_assemblies.insert(id.clone(),d.clone());}
                }
                if expected_assemblies!=candidate.world.assembly_definitions(){return Err(invalid("Assembly definition differs from source"));}
                let expected:BTreeMap<_,_>=self.joints.iter().filter(|(_,d)|candidate.bindings.contains_key(&d.body1)&&candidate.bindings.contains_key(&d.body2)&&!candidate.born.contains(&d.body1)&&!candidate.born.contains(&d.body2)).map(|(id,d)|(id.clone(),d.clone())).collect();
                if self.compound_joints!=candidate.world.has_compound_joints() || expected!=candidate.world.joint_definitions(){return Err(invalid("Joint definition differs from source"));}
                for (id,joint) in &expected {
                    let connected=candidate.world.joint(id).map_err(backend)?.1;
                    if self.joint_connections.get(id)!=Some(&connected) && !systems.iter().any(|s|[&joint.body1,&joint.body2].into_iter().all(|id|candidate.bindings.get(id).is_some_and(|key|candidate.may_control(id,key,&s.writable,s.object_namespace.as_deref())))) {
                        return Err(invalid("Joint connection change is not source-authorized"));
                    }
                }
                let mut templates: BTreeMap<_, BTreeSet<Option<String>>> = BTreeMap::new();
                for prefab in self.prefabs.iter().flat_map(|catalog| catalog.values()) {
                  for (key, body) in &prefab.bodies {
                    let mut probe = ai_game_physics::$module::World::new([0.; $n], 1).map_err(backend)?;
                    probe.apply(&[ai_game_physics::Command::InsertConfigured(body.clone())]).map_err(backend)?;
                    let suffix = (key.object != prefab.root).then(|| format!("/{:x}", Sha256::digest(key.object.as_bytes())));
                    templates.entry((key.component.as_str(), probe.body_definition_fingerprint(&body.body.id).map_err(backend)?)).or_default().insert(suffix);
                  }
                }
                for id in &candidate.born {
                    let key = candidate.bindings.get(id).ok_or_else(|| invalid("Missing born binding"))?;
                    let namespace = key.object.split_once(':').map(|(ns, _)| ns);
                    if id != &key.object || namespace.is_none()
                        || !namespace.is_some_and(|ns| namespaces.contains(ns))
                    { return Err(invalid("Born body namespace is not source-authorized")); }
                    let definition = candidate.world.body_definition_fingerprint(id).map_err(backend)?;
                    if !templates.get(&(key.component.as_str(), definition)).is_some_and(|suffixes| suffixes.iter().any(|suffix| {
                        let instance = match suffix { None => Some(id.as_str()), Some(suffix) => id.strip_suffix(suffix.as_str()) };
                        instance.is_some_and(crate::native_components::semantic_id)
                    })) {
                        return Err(invalid("Born binding is not supplied by a source physical prefab"));
                    }
                    if let Some(original) = self.bindings.get(id) {
                        if !removable.contains(original) {
                            return Err(invalid("Initial body cannot acquire birth authority without source removal authority"));
                        }
                    }
                }
                Ok(())
            }

            // Source identity is immutable; saved state is separately admitted.
            pub(crate) fn restore_driver_observed(
                &self,
                saved: &SystemCheckpoint<$n>,
                revision: &str,
                observed:&mut dyn FnMut(&'static str),
            ) -> Result<$driver, ExecutionError> {
                self.validate_driver_identity(saved, revision)?;
                let world =
                    ai_game_physics::$module::World::restore(&saved.solver).map_err(backend)?;
                observed("restore-solver-internal-decode");
                self.assemble_driver(saved, world, observed)
            }
            fn validate_driver_identity<S>(
                &self, saved: &SystemCheckpoint<$n, S>, revision: &str,
            ) -> Result<(), ExecutionError> {
                if saved.revision != revision || saved.source_digest != self.digest {
                    return Err(invalid("Source identity or lifecycle mismatch"));
                }
                Ok(())
            }
            fn assemble_driver<S>(
                &self,
                saved: &SystemCheckpoint<$n, S>,
                world: ai_game_physics::$module::World,
                observed: &mut dyn FnMut(&'static str),
            ) -> Result<$driver, ExecutionError> {
                let residency=match &self.residency {Some(r)=>Some(r.restore(&saved.parked,&saved.bindings)?),None if saved.parked.is_empty()=>None,None=>return Err(invalid("Residency not selected"))};
                if world.len()+saved.parked.len() != saved.bindings.len() || saved.bindings.len()>world.capacity() {
                    return Err(invalid("Incomplete bindings"));
                }
                let mut bindings = BTreeMap::new();
                let mut keys = BTreeSet::new();
                let mut moving = BTreeMap::new();
                let mut bodies_by_object: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
                for (id, key) in &saved.bindings {
                    let motion = if saved.parked.contains(id) {
                        if world.motion(id).is_ok() || saved.born.contains(id) {return Err(invalid("Parked body also resident or runtime-born"));}
                        Motion::Fixed
                    } else {world.motion(id).map_err(backend)?};
                    if bindings.insert(id.clone(), key.clone()).is_some()
                        || !keys.insert(key.clone())
                    {
                        return Err(invalid("Duplicate body/component binding"));
                    }
                    if !saved.born.contains(id) && self.bindings.get(id) != Some(key) {
                        return Err(invalid("Initial body binding changed"));
                    }
                    bodies_by_object
                        .entry(key.object.clone())
                        .or_default()
                        .insert(id.clone());
                    if motion != Motion::Fixed {
                        moving.insert(id.clone(), key.clone());
                    }
                }
                if saved.born.iter().any(|id| !bindings.contains_key(id)) {
                    return Err(invalid("Unknown runtime-born body"));
                }
                for (id, movement) in &saved.character_results {
                    if $n != 3
                        || world.motion(id).map_err(backend)? != Motion::Kinematic
                        || !movement.translation.iter().all(|v| v.is_finite())
                        || movement.collisions.len() > ai_game_physics::MAX_BODIES
                    {
                        return Err(invalid("Invalid character result"));
                    }
                }
                observed("restore-driver-bindings");
                Ok($driver {
                    residency,
                    world,
                    bindings,
                    bodies_by_object,
                    born: saved.born.clone(),
                    moving_keys: Rc::new(moving.values().cloned().collect()),
                    moving,
                    keys: Rc::new(keys),
                    prefabs: self.prefabs.clone(),
                    digest: self.digest,
                    character_results: saved.character_results.clone(),
                    pending_removals: BTreeSet::new(),
                    pending_births: Vec::new(),
                    pending_birth_ids: BTreeSet::new(),
                    pending: Vec::new(),
                    pending_characters: Vec::new(),
                    pending_motion_ids: BTreeSet::new(),
                    pending_character_ids: BTreeSet::new(),
                    commands_queued: 0,
                    commands_applied: 0,
                    commands_discarded: 0,
                    pose_reads: 0,
                    transform_writes: 0,
                    contact_stay: self.contact_stay,
                    changed_events_emitted: 0,
                    continued_events_emitted: 0,
                })
            }
        }
    };
}
checkpoint!(PhysicsSystem2, two, 2);
checkpoint!(PhysicsSystem3, three, 3);

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_physics::{Body, Shape};
    #[test]
    fn physics_restore_authority_validates_prefab_object_mapping() {
        macro_rules! run {
            ($driver:ident, $module:ident, $n:literal) => {{
                let mut source = $driver::new(
                    ai_game_physics::$module::World::new([0.; $n], 4).unwrap(),
                    vec![],
                )
                .unwrap();
                let make_init = |id: &str, radius| {
                    let mut body = body(id, Motion::Dynamic);
                    body.shape = Shape::Ball { radius };
                    ai_game_physics::BodyInit {
                        body,
                        orientation: if $n == 2 {
                            ai_game_physics::Orientation::Angle(0.)
                        } else {
                            ai_game_physics::Orientation::Quaternion([0., 0., 0., 1.])
                        },
                        velocity: [0.; $n],
                        collider: None,
                        dynamics: None,
                    }
                };
                source.prefabs = Some(
                    [(
                        "asset:pair".into(),
                        super::super::super::physics_prefab::CompiledPrefab {
                            root: "template:root".into(),
                            bodies: vec![
                                (key("template:root"), make_init("template:root", 0.5)),
                                (key("template:other"), make_init("template:other", 0.75)),
                            ],
                            owned: BTreeSet::new(),
                        },
                    )]
                    .into_iter()
                    .collect(),
                );
                let systems = vec![NativeSystem {
                    id: "fixture:actor".into(),
                    module: "fixture:module".into(),
                    export: "run".into(),
                    writable: Rc::new(BTreeSet::new()),
                    object_namespace: Some("fixture".into()),
                }];
                let suffix = format!("{:x}", Sha256::digest(b"template:other"));
                for (id, radius, valid) in [
                    ("fixture:root".to_owned(), 0.5, true),
                    (format!("fixture:instance/{suffix}"), 0.75, true),
                    (format!("fixture:nested/instance/{suffix}"), 0.75, true),
                    ("fixture:arbitrary".to_owned(), 0.75, false),
                    (format!("fixture:instance/{suffix}0"), 0.75, false),
                    (format!("fixture:/{suffix}"), 0.75, false),
                    (format!("foreign:instance/{suffix}"), 0.75, false),
                ] {
                    // No root survives: independent physical-object removal is legal.
                    let mut candidate = $driver::new(
                        ai_game_physics::$module::World::new([0.; $n], 4).unwrap(),
                        vec![],
                    )
                    .unwrap();
                    candidate
                        .pending_births
                        .push((key(&id), make_init(&id, radius)));
                    candidate.pending_birth_ids.insert(id.clone());
                    candidate.insert_pending().unwrap();
                    assert_eq!(
                        source
                            .validate_restore_authority(&candidate, &systems)
                            .is_ok(),
                        valid,
                        "{id}"
                    );
                    assert!(source.world.is_empty());
                }
            }};
        }
        run!(PhysicsSystem2, two, 2);
        run!(PhysicsSystem3, three, 3);
    }
    #[test]
    fn physics_restore_authority_rejects_changed_world_and_body_definitions() {
        macro_rules! run {
            ($driver:ident, $module:ident, $n:literal) => {{
                let mut world = ai_game_physics::$module::World::new([0.; $n], 2).unwrap();
                world
                    .apply(&[ai_game_physics::Command::Insert(body(
                        "fixture:initial",
                        Motion::Dynamic,
                    ))])
                    .unwrap();
                let mut source = $driver::new(
                    world,
                    vec![("fixture:initial".into(), key("fixture:initial"))],
                )
                .unwrap();
                let init = ai_game_physics::BodyInit {
                    body: body("template:body", Motion::Dynamic),
                    orientation: if $n == 2 {
                        ai_game_physics::Orientation::Angle(0.)
                    } else {
                        ai_game_physics::Orientation::Quaternion([0., 0., 0., 1.])
                    },
                    velocity: [0.; $n],
                    collider: None,
                    dynamics: None,
                };
                source.prefabs = Some(
                    [(
                        "asset:body".into(),
                        super::super::super::physics_prefab::CompiledPrefab {
                            root: "template:body".into(),
                            bodies: vec![(key("template:body"), init)],
                            owned: BTreeSet::new(),
                        },
                    )]
                    .into_iter()
                    .collect(),
                );
                let saved = source.capture_driver("revision").unwrap();
                let systems = vec![NativeSystem {
                    id: "fixture:actor".into(),
                    module: "fixture:module".into(),
                    export: "run".into(),
                    writable: Rc::new([key("fixture:initial")].into_iter().collect()),
                    object_namespace: Some("fixture".into()),
                }];
                for case in 0..4 {
                    let mut candidate = source.restore_driver_observed(&saved, "revision", &mut |_|{}).unwrap();
                    match case {
                        0 => candidate
                            .world
                            .apply(&[ai_game_physics::Command::Dynamics {
                                id: "fixture:initial".into(),
                                gravity_scale: 2.,
                                linear_damping: 0.1,
                            }])
                            .unwrap(),
                        1 => candidate
                            .world
                            .apply(&[ai_game_physics::Command::ColliderConfig {
                                id: "fixture:initial".into(),
                                offset: [0.2; $n],
                                mass: Some(3.),
                            }])
                            .unwrap(),
                        2 => {
                            let mut world =
                                ai_game_physics::$module::World::new([1.; $n], 2).unwrap();
                            world
                                .apply(&[ai_game_physics::Command::Insert(body(
                                    "fixture:initial",
                                    Motion::Dynamic,
                                ))])
                                .unwrap();
                            candidate.world = world;
                        }
                        _ => {
                            candidate.born.insert("fixture:initial".into());
                            candidate
                                .world
                                .apply(&[ai_game_physics::Command::Remove {
                                    id: "fixture:initial".into(),
                                }])
                                .unwrap();
                            let mut changed = body("fixture:initial", Motion::Dynamic);
                            changed.shape = Shape::Box {
                                half_extents: [0.5; $n],
                            };
                            candidate
                                .world
                                .apply(&[ai_game_physics::Command::Insert(changed)])
                                .unwrap();
                        }
                    }
                    assert!(
                        source
                            .validate_restore_authority(&candidate, &systems)
                            .is_err(),
                        "case {case}"
                    );
                }
            }};
        }
        run!(PhysicsSystem2, two, 2);
        run!(PhysicsSystem3, three, 3);
    }
    #[test]
    fn physics_restore_authority_rejects_forged_birth_privileges() {
        macro_rules! run {
            ($driver:ident, $module:ident, $n:literal) => {{
                let mut world = ai_game_physics::$module::World::new([0.; $n], 2).unwrap();
                world
                    .apply(&[ai_game_physics::Command::Insert(body(
                        "fixture:initial",
                        Motion::Dynamic,
                    ))])
                    .unwrap();
                let mut source = $driver::new(
                    world,
                    vec![("fixture:initial".into(), key("fixture:initial"))],
                )
                .unwrap();
                let init = ai_game_physics::BodyInit {
                    body: body("template:body", Motion::Dynamic),
                    orientation: if $n == 2 {
                        ai_game_physics::Orientation::Angle(0.)
                    } else {
                        ai_game_physics::Orientation::Quaternion([0., 0., 0., 1.])
                    },
                    velocity: [0.; $n],
                    collider: None,
                    dynamics: None,
                };
                source.prefabs = Some(
                    [(
                        "asset:body".into(),
                        super::super::super::physics_prefab::CompiledPrefab {
                            root: "template:body".into(),
                            bodies: vec![(key("template:body"), init)],
                            owned: BTreeSet::new(),
                        },
                    )]
                    .into_iter()
                    .collect(),
                );
                let mut saved = source.capture_driver("revision").unwrap();
                saved.born.insert("fixture:initial".into());
                let candidate = source.restore_driver_observed(&saved, "revision", &mut |_|{}).unwrap();
                let mut systems = vec![NativeSystem {
                    id: "fixture:actor".into(),
                    module: "fixture:module".into(),
                    export: "run".into(),
                    writable: Rc::new(BTreeSet::new()),
                    object_namespace: Some("fixture".into()),
                }];
                assert!(
                    source
                        .validate_restore_authority(&candidate, &systems)
                        .is_err(),
                    "namespace cannot relabel a readonly initial body"
                );
                systems[0].writable = Rc::new([key("fixture:initial")].into_iter().collect());
                source
                    .validate_restore_authority(&candidate, &systems)
                    .unwrap();
                systems[0].object_namespace = Some("foreign".into());
                assert!(
                    source
                        .validate_restore_authority(&candidate, &systems)
                        .is_err()
                );
                systems[0].object_namespace = Some("fixture".into());
                saved.bindings[0].1.component = "undeclared:transform".into();
                let changed = source.restore_driver_observed(&saved, "revision", &mut |_|{}).unwrap();
                assert!(
                    source
                        .validate_restore_authority(&changed, &systems)
                        .is_err()
                );
                source.prefabs = None;
                assert!(
                    source
                        .validate_restore_authority(&candidate, &systems)
                        .is_err()
                );
            }};
        }
        run!(PhysicsSystem2, two, 2);
        run!(PhysicsSystem3, three, 3);
    }
    #[test]
    fn physics_driver_checkpoint_rejects_every_pending_queue() {
        for case in 0..7 {
            let mut d = PhysicsSystem2::new(
                ai_game_physics::two::World::new([0.; 2], 2).unwrap(),
                vec![],
            )
            .unwrap();
            match case {
                0 => d.pending.push(ai_game_physics::Command::Remove {
                    id: "pending".into(),
                }),
                1 => d.pending_characters.push(CharacterCommand {
                    body: "pending".into(),
                    translation: [0.; 3],
                    settings: ai_game_physics::CharacterSettings::default(),
                }),
                2 => {
                    d.pending_removals.insert("pending".into());
                }
                3 => d.pending_births.push((
                    key("pending"),
                    ai_game_physics::BodyInit {
                        body: body("pending", Motion::Dynamic),
                        orientation: ai_game_physics::Orientation::Angle(0.),
                        velocity: [0.; 2],
                        collider: None,
                        dynamics: None,
                    },
                )),
                4 => {
                    d.pending_birth_ids.insert("pending".into());
                }
                5 => {
                    d.pending_motion_ids.insert("pending".into());
                }
                _ => {
                    d.pending_character_ids.insert("pending".into());
                }
            }
            assert_eq!(
                d.capture_driver("revision").err().unwrap().code,
                "SDK_PHYSICS_CHECKPOINT_IN_FLIGHT",
                "queue {case}"
            );
            assert_eq!(
                d.world.work().checkpoint_captures,
                1,
                "rejection does not capture solver"
            );
        }
    }

    #[test]
    fn physics_driver_checkpoint_preserves_character_state_and_rejects_bad_metadata() {
        let mut world = ai_game_physics::three::World::new([0.; 3], 2).unwrap();
        world
            .apply(&[
                ai_game_physics::Command::Insert(body("fixture:character", Motion::Kinematic)),
                ai_game_physics::Command::Insert(body("fixture:dynamic", Motion::Dynamic)),
            ])
            .unwrap();
        let mut source = PhysicsSystem3::new(
            world,
            vec![
                ("fixture:character".into(), key("fixture:character")),
                ("fixture:dynamic".into(), key("fixture:dynamic")),
            ],
        )
        .unwrap();
        source.prefabs = Some(BTreeMap::new());
        source.character_results.insert(
            "fixture:character".into(),
            ai_game_physics::CharacterMovement {
                translation: [0.25, 0., -0.5],
                grounded: true,
                sliding_down_slope: false,
                collisions: vec!["removed:wall".into()],
            },
        );
        let saved = source.capture_driver("revision").unwrap();
        let restored = source.restore_driver_observed(&saved, "revision", &mut |_|{}).unwrap();
        assert_eq!(restored.character_results, source.character_results);
        assert!(restored.prefabs.is_some());
        let baseline = source.world.checkpoint().unwrap();
        for case in 0..6 {
            let mut bad = source.capture_driver("revision").unwrap();
            match case {
                0 => {
                    bad.bindings.pop();
                }
                1 => bad.bindings[1].1 = bad.bindings[0].1.clone(),
                2 => {
                    bad.born.insert("unknown".into());
                }
                3 => {
                    let result = bad.character_results.remove("fixture:character").unwrap();
                    bad.character_results
                        .insert("fixture:dynamic".into(), result);
                }
                4 => {
                    bad.character_results
                        .get_mut("fixture:character")
                        .unwrap()
                        .translation[0] = f32::NAN
                }
                _ => bad.source_digest[0] ^= 1,
            }
            assert!(
                source.restore_driver_observed(&bad, "revision", &mut |_|{}).is_err(),
                "case {case}"
            );
            assert_eq!(source.world.checkpoint().unwrap(), baseline);
        }
        let empty2 = PhysicsSystem2::new(
            ai_game_physics::two::World::new([0.; 2], 2).unwrap(),
            vec![],
        )
        .unwrap();
        let mut bad2 = empty2.capture_driver("revision").unwrap();
        bad2.character_results = saved.character_results;
        assert!(empty2.restore_driver_observed(&bad2, "revision", &mut |_|{}).is_err());
    }
    fn key(id: &str) -> ComponentKey {
        ComponentKey {
            object: id.into(),
            component: "transform".into(),
        }
    }
    fn body<const N: usize>(id: &str, motion: Motion) -> Body<N> {
        Body {
            id: id.into(),
            motion,
            position: [0.; N],
            shape: Shape::Ball { radius: 0.5 },
            density: 1.,
            friction: 0.5,
            restitution: 0.,
            sensor: false,
            memberships: u32::MAX,
            filter: u32::MAX,
        }
    }
    #[test]
    fn physics_driver_checkpoint_restores_birth_indexes_and_continuation() {
        macro_rules! run {
            ($driver:ident, $module:ident, $n:literal) => {{
                let source = $driver::new(
                    ai_game_physics::$module::World::new([0.; $n], 4).unwrap(),
                    vec![],
                )
                .unwrap();
                let mut live = $driver::new(
                    ai_game_physics::$module::World::new([0.; $n], 4).unwrap(),
                    vec![],
                )
                .unwrap();
                // Use the actual deferred-birth path, not hand-built derived indexes.
                let init = ai_game_physics::BodyInit {
                    body: body("runtime:body", Motion::Dynamic),
                    orientation: if $n == 2 {
                        ai_game_physics::Orientation::Angle(0.)
                    } else {
                        ai_game_physics::Orientation::Quaternion([0., 0., 0., 1.])
                    },
                    velocity: [0.; $n],
                    collider: None,
                    dynamics: None,
                };
                live.pending_births.push((key("runtime:body"), init));
                live.pending_birth_ids.insert("runtime:body".into());
                assert_eq!(
                    live.capture_driver("revision").err().unwrap().code,
                    "SDK_PHYSICS_CHECKPOINT_IN_FLIGHT"
                );
                live.insert_pending().unwrap();
                live.world.step(0).unwrap();
                let saved = live.capture_driver("revision").unwrap();
                let mut restored = source.restore_driver_observed(&saved, "revision", &mut |_|{}).unwrap();
                assert_eq!(live.bindings, restored.bindings);
                assert_eq!(live.bodies_by_object, restored.bodies_by_object);
                assert_eq!(live.moving, restored.moving);
                assert_eq!(live.keys, restored.keys);
                assert_eq!(live.moving_keys, restored.moving_keys);
                assert_eq!(live.born, restored.born);
                for tick in 1..33 {
                    assert_eq!(
                        live.world.step(tick).unwrap(),
                        restored.world.step(tick).unwrap()
                    );
                    assert_eq!(
                        live.world.read("runtime:body").unwrap(),
                        restored.world.read("runtime:body").unwrap()
                    );
                }
                assert_eq!(
                    live.world.checkpoint().unwrap(),
                    restored.world.checkpoint().unwrap()
                );
                assert!(source.restore_driver_observed(&saved, "different", &mut |_|{}).is_err());
                assert!(source.world.is_empty());
            }};
        }
        run!(PhysicsSystem2, two, 2);
        run!(PhysicsSystem3, three, 3);
    }
}

#[cfg(test)]
#[path="checkpoint/joint_authority_tests.rs"]
mod joint_authority_tests;
#[cfg(test)]
#[path="checkpoint/assembly_authority_tests.rs"]
mod assembly_authority_tests;
