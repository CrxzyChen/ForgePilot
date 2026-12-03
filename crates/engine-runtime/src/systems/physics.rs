//! Resident engine phase. Source admission and complete solver persistence are
//! deliberately separate from this host-only transaction integration.
use super::*;
use crate::native_components::{PhysicsTransform, StorageError};
use ai_game_physics::{ContactEvent, Motion};
use sha2::{Digest, Sha256};

pub(crate) mod residency;
const SYSTEM: &str = "engine:physics";
struct ContactTick {
    changes: Vec<ContactEvent>,
    continued: Vec<ai_game_physics::ActiveContact>,
}
pub type PhysicsBindings = Vec<(String, ComponentKey)>;

/// Detached selected-host diagnostics; solver/VM storage never crosses this port.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct PhysicsContactWork {
    pub version: &'static str,
    pub active_contact_scans: u64,
    pub contact_pair_candidates: u64,
    pub intersection_pair_candidates: u64,
    pub active_contacts_returned: u64,
    pub changed_events_returned: u64,
    pub changed_events_emitted: u64,
    pub continued_events_emitted: u64,
}

pub(crate) struct CharacterCommand {
    pub body: String,
    pub translation: [f32; 3],
    pub settings: ai_game_physics::CharacterSettings,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct PhysicsTickWork {
    pub resident_bodies: usize,
    pub parked_bodies: usize,
    pub residency_loads: u64,
    pub residency_unloads: u64,
    pub steps: u64,
    pub insertions: u64,
    pub configured_insertions: u64,
    pub removals: u64,
    pub pose_reads: u64,
    pub transform_writes: u64,
    pub cold_checkpoint_captures: u64,
    pub dynamics_updates: u64,
    pub collider_updates: u64,
    pub mass_recomputations: u64,
    pub query_requests: u64,
    pub query_returned_hits: u64,
    pub query_insertion_leaf_updates: u64,
    pub query_pose_leaf_updates: u64,
    pub commands_queued: u64,
    pub commands_applied: u64,
    pub commands_discarded: u64,
}
fn storage(e: StorageError) -> ExecutionError {
    failure(e.code, e.detail)
}
fn backend(e: ai_game_physics::Error) -> ExecutionError {
    failure(e.code, format!("Physics body: {:?}", e.id))
}

macro_rules! physics_system {
    ($name:ident, $dimension:ident, $variant:ident, $n:literal) => {
        pub(crate) struct $name {
            pub(crate) residency: Option<residency::Residency<$n>>,
            pub(crate) world: ai_game_physics::$dimension::World,
            pub(crate) bindings: BTreeMap<String, ComponentKey>,
            pub(crate) bodies_by_object: BTreeMap<String, BTreeSet<String>>,
            pub(crate) pending_removals: BTreeSet<String>,
            pub(crate) born: BTreeSet<String>,
            pub(crate) pending_births: Vec<(ComponentKey, ai_game_physics::BodyInit<$n>)>,
            pub(crate) pending_birth_ids: BTreeSet<String>,
            pub(crate) prefabs: Option<BTreeMap<String, super::physics_prefab::CompiledPrefab<$n>>>,
            pub(crate) pending: Vec<ai_game_physics::Command<$n>>,
            pub(crate) pending_characters: Vec<CharacterCommand>,
            pub(crate) pending_motion_ids: BTreeSet<String>,
            pub(crate) pending_character_ids: BTreeSet<String>,
            pub(crate) character_results: BTreeMap<String, ai_game_physics::CharacterMovement>,
            pub(crate) commands_queued: u64,
            commands_applied: u64,
            commands_discarded: u64,
            moving: BTreeMap<String, ComponentKey>,
            keys: Rc<BTreeSet<ComponentKey>>,
            moving_keys: Rc<BTreeSet<ComponentKey>>,
            digest: [u8; 32],
            pose_reads: u64,
            transform_writes: u64,
            contact_stay: bool,
            changed_events_emitted: u64,
            continued_events_emitted: u64,
        }
        impl $name {
            #[cfg(test)]
            fn new(
                world: ai_game_physics::$dimension::World,
                bindings: PhysicsBindings,
            ) -> Result<Self, ExecutionError> {
                Self::new_observed(world,bindings,&mut |_|{})
            }
            fn new_observed(world:ai_game_physics::$dimension::World,mut bindings:PhysicsBindings,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
                if world.tick() != 0 || bindings.len() != world.len() {
                    return Err(failure(
                        "SDK_PHYSICS_BINDING_INVALID",
                        "Requires complete cold-world bindings",
                    ));
                }
                bindings.sort_by(|a, b| a.0.cmp(&b.0));
                let keys: BTreeSet<_> = bindings.iter().map(|(_, key)| key.clone()).collect();
                if keys.len() != bindings.len() || bindings.windows(2).any(|p| p[0].0 == p[1].0) {
                    return Err(failure(
                        "SDK_PHYSICS_BINDING_INVALID",
                        "Duplicate body or component binding",
                    ));
                }
                let mut moving = Vec::new();
                for (id, key) in &bindings {
                    if world.motion(id).map_err(backend)? != Motion::Fixed {
                        moving.push((id.clone(), key.clone()));
                    }
                }
                observed("source-physics-binding-index");
                let source_fingerprint=if world.has_compound_joints(){world.cold_source_fingerprint().map_err(backend)?}else{world.checkpoint().map_err(backend)?.fingerprint()};
                observed("source-physics-checkpoint-capture");
                let digest = Sha256::digest(
                    serde_json::to_vec(&(
                        stringify!($dimension),
                        source_fingerprint,
                        &bindings,
                    ))
                    .map_err(|e| failure("SDK_REVISION_ERROR", e))?,
                )
                .into();
                observed("source-physics-identity-digest");
                let mut bodies_by_object: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
                for (id, key) in &bindings {
                    bodies_by_object
                        .entry(key.object.clone())
                        .or_default()
                        .insert(id.clone());
                }
                let result=Self {
                    moving_keys: Rc::new(moving.iter().map(|(_, key)| key.clone()).collect()),
                    residency: None,
                    world,
                    bindings: bindings.into_iter().collect(),
                    bodies_by_object,
                    pending_removals: BTreeSet::new(),
                    born: BTreeSet::new(),
                    pending_births: Vec::new(),
                    pending_birth_ids: BTreeSet::new(),
                    prefabs: None,
                    pending: Vec::new(),
                    pending_characters: Vec::new(),
                    pending_motion_ids: BTreeSet::new(),
                    pending_character_ids: BTreeSet::new(),
                    character_results: BTreeMap::new(),
                    commands_queued: 0,
                    commands_applied: 0,
                    commands_discarded: 0,
                    moving: moving.into_iter().collect(),
                    keys: Rc::new(keys),
                    digest,
                    pose_reads: 0,
                    transform_writes: 0,
                    contact_stay: false,
                    changed_events_emitted: 0,
                    continued_events_emitted: 0,
                };
                observed("source-physics-driver-assembly");
                Ok(result)
            }
            fn stage<V: ComponentValidator>(
                &mut self,
                store: &mut ResidentComponents<V>,
                initial: bool,
            ) -> Result<usize, ExecutionError> {
                let bindings = if initial {
                    &self.bindings
                } else {
                    &self.moving
                };
                let mut changed = 0;
                let mut remaining = bindings.iter().peekable();
                while remaining.peek().is_some() {
                    let mut outputs = Vec::with_capacity(256);
                    for (id, key) in remaining.by_ref().take(256) {
                        outputs.push(PhysicsTransform::$variant(
                            key.clone(),
                            self.logical_state(id)?,
                        ));
                    }
                    if !initial {
                        self.pose_reads += outputs.len() as u64;
                    }
                    changed += store.stage_physics_transforms(outputs).map_err(storage)?;
                }
                if !initial {
                    self.transform_writes += changed as u64;
                }
                Ok(changed)
            }
            fn insert_pending(&mut self) -> Result<(), ExecutionError> {
                if self.pending_births.is_empty() {
                    return Ok(());
                }
                let keys = Rc::get_mut(&mut self.keys).ok_or_else(|| {
                    failure(
                        "SDK_PHYSICS_LIFECYCLE_INVALID",
                        "Active physics write scope",
                    )
                })?;
                let moving_keys = Rc::get_mut(&mut self.moving_keys).ok_or_else(|| {
                    failure("SDK_PHYSICS_LIFECYCLE_INVALID", "Active moving write scope")
                })?;
                let commands: Vec<_> = self
                    .pending_births
                    .iter()
                    .map(|(_, b)| ai_game_physics::Command::InsertConfigured(b.clone()))
                    .collect();
                self.world.apply(&commands).map_err(backend)?;
                self.commands_applied += commands.len() as u64;
                if let Some(r)=&mut self.residency {r.active=None;}
                self.pending_birth_ids.clear();
                for (key, body) in std::mem::take(&mut self.pending_births) {
                    let id = body.body.id;
                    self.born.insert(id.clone());
                    keys.insert(key.clone());
                    if body.body.motion != Motion::Fixed {
                        moving_keys.insert(key.clone());
                        self.moving.insert(id.clone(), key.clone());
                    }
                    self.bodies_by_object
                        .entry(key.object.clone())
                        .or_default()
                        .insert(id.clone());
                    self.bindings.insert(id, key);
                }
                Ok(())
            }
            fn remove_pending(&mut self) -> Result<(), ExecutionError> {
                if self.pending_removals.is_empty() {
                    return Ok(());
                }
                // No engine scope may retain these sets while membership changes.
                let keys = Rc::get_mut(&mut self.keys).ok_or_else(|| {
                    failure(
                        "SDK_PHYSICS_LIFECYCLE_INVALID",
                        "Active physics write scope",
                    )
                })?;
                let moving_keys = Rc::get_mut(&mut self.moving_keys).ok_or_else(|| {
                    failure("SDK_PHYSICS_LIFECYCLE_INVALID", "Active moving write scope")
                })?;
                let commands: Vec<_> = self
                    .pending_removals
                    .iter()
                    .filter(|id| !self.residency.as_ref().is_some_and(|r|r.parked.contains(*id)))
                    .map(|id| ai_game_physics::Command::Remove { id: id.clone() })
                    .collect();
                self.world.apply(&commands).map_err(backend)?;
                self.commands_applied += commands.len() as u64;
                for id in std::mem::take(&mut self.pending_removals) {
                    if let Some(key) = self.bindings.remove(&id) {
                        keys.remove(&key);
                        moving_keys.remove(&key);
                        let ids = self
                            .bodies_by_object
                            .get_mut(&key.object)
                            .expect("resident body index");
                        ids.remove(&id);
                        if ids.is_empty() {
                            self.bodies_by_object.remove(&key.object);
                        }
                    }
                    if let Some(r) = &mut self.residency { r.parked.remove(&id); r.active=None; }
                    self.born.remove(&id);
                    self.moving.remove(&id);
                    self.character_results.remove(&id);
                }
                Ok(())
            }
            fn step<V: ComponentValidator>(
                &mut self,
                store: &mut ResidentComponents<V>,
                tick: u64,
                observed: &mut dyn FnMut(&'static str),
            ) -> Result<ContactTick, ExecutionError> {
                self.world.apply(&self.pending).map_err(backend)?;
                self.commands_applied += self.pending.len() as u64;
                self.pending.clear();
                self.refresh_residency(false)?;
                observed("physicsResidency");
                observed("physicsCommandApply");
                self.apply_characters(observed)?;
                observed("physicsCharacterMoves");
                let events = self.world.step(tick).map_err(backend)?;
                observed("physicsSolver");
                let mut continued = if self.contact_stay {
                    self.world.active_contacts().map_err(backend)?
                } else {
                    Vec::new()
                };
                if self.contact_stay {
                    let changed: BTreeSet<_> = events
                        .iter()
                        .map(|e| (e.a.as_str(), e.b.as_str()))
                        .collect();
                    continued.retain(|pair| !changed.contains(&(pair.a.as_str(), pair.b.as_str())));
                    if events.len() + continued.len() > ai_game_physics::MAX_EVENTS {
                        return Err(failure(
                            "PHYSICS_EVENT_LIMIT",
                            "Combined changed and continued contact collection exceeded its bound",
                        ));
                    }
                }
                observed("physicsContacts");
                self.stage(store, false)?;
                observed("physicsWriteback");
                Ok(ContactTick {
                    changes: events,
                    continued,
                })
            }
            fn work(&self) -> PhysicsTickWork {
                let work = self.world.work();
                let query = self.world.query_work();
                PhysicsTickWork {
                    resident_bodies: self.world.len(),
                    parked_bodies: self.residency.as_ref().map_or(0, |r|r.parked.len()),
                    residency_loads: self.residency.as_ref().map_or(0, |r|r.loads),
                    residency_unloads: self.residency.as_ref().map_or(0, |r|r.unloads),
                    steps: work.steps,
                    insertions: work.insertions,
                    configured_insertions: work.configured_insertions,
                    removals: work.removals,
                    pose_reads: self.pose_reads,
                    transform_writes: self.transform_writes,
                    cold_checkpoint_captures: work.checkpoint_captures,
                    dynamics_updates: work.dynamics_updates,
                    collider_updates: work.collider_updates,
                    mass_recomputations: work.mass_recomputations,
                    query_requests: query.requests,
                    query_returned_hits: query.returned_hits,
                    query_insertion_leaf_updates: query.insertion_leaf_updates,
                    query_pose_leaf_updates: query.pose_leaf_updates,
                    commands_queued: self.commands_queued,
                    commands_applied: self.commands_applied,
                    commands_discarded: self.commands_discarded,
                }
            }
            fn discard_commands(&mut self) {
                self.commands_discarded += (self.pending.len()
                    + self.pending_characters.len()
                    + self.pending_removals.len()
                    + self.pending_births.len()) as u64;
                self.pending.clear();
                self.pending_characters.clear();
                self.pending_motion_ids.clear();
                self.pending_character_ids.clear();
                self.pending_removals.clear();
                self.pending_births.clear();
                self.pending_birth_ids.clear();
            }
        }
    };
}
physics_system!(PhysicsSystem2, two, Two, 2);
physics_system!(PhysicsSystem3, three, Three, 3);
impl PhysicsSystem2 {
    fn apply_characters(&mut self, observed: &mut dyn FnMut(&'static str)) -> Result<(), ExecutionError> {
        observed("+planarCharacterCommit");
        let mut commands=std::mem::take(&mut self.pending_characters).into_iter();
        while let Some(command)=commands.next(){
            if let Err(error)=self.world.move_planar_body(&command.body,[command.translation[0],command.translation[2]]){
                self.commands_discarded+=1+commands.len() as u64;return Err(backend(error));
            }
            self.commands_applied+=1;
        }
        observed("-planarCharacterCommit");
        debug_assert!(self.pending_characters.is_empty());
        self.character_results.clear();
        Ok(())
    }
}
impl PhysicsSystem3 {
    fn apply_characters(&mut self, observed: &mut dyn FnMut(&'static str)) -> Result<(), ExecutionError> {
        self.character_results.clear();
        let mut commands = std::mem::take(&mut self.pending_characters).into_iter();
        while let Some(command) = commands.next() {
            let movement = match self.world.move_character_body_observed(
                &command.body,
                command.translation,
                command.settings,
                observed,
            ) {
                Ok(movement) => movement,
                Err(error) => {
                    self.commands_discarded += 1 + commands.len() as u64;
                    return Err(backend(error));
                }
            };
            observed("+characterPublication");
            self.character_results.insert(command.body, movement);
            observed("-characterPublication");
            self.commands_applied += 1;
        }
        Ok(())
    }
}
pub(crate) enum PhysicsSystem {
    Two(PhysicsSystem2),
    Three(PhysicsSystem3),
}
impl PhysicsSystem {
    pub(crate) fn validate_pending_contact_stay(
        &self,
        snapshot: &StateSnapshot,
    ) -> Result<(), ExecutionError> {
        if !self.contact_stay()
            || !snapshot.pending_events.iter().any(|event| {
                event.source_system == SYSTEM && event.kind == "core:physics-contact-stay"
            })
        {
            return Ok(());
        }
        // Explicit cold restore only. Admit pending stay identities against the
        // restored resident graph, never a caller-authored secondary pair table.
        let active = match self {
            Self::Two(d) => d.world.active_contacts().map_err(backend)?,
            Self::Three(d) => d.world.active_contacts().map_err(backend)?,
        };
        let mut previous = None;
        for event in snapshot.pending_events.iter().filter(|event| {
            event.source_system == SYSTEM && event.kind == "core:physics-contact-stay"
        }) {
            let key = event
                .payload
                .get("a")
                .and_then(Value::as_str)
                .zip(event.payload.get("b").and_then(Value::as_str))
                .zip(event.payload.get("sensor").and_then(Value::as_bool))
                .map(|((a, b), sensor)| (a, b, sensor))
                .ok_or_else(|| {
                    failure(
                        "SDK_PHYSICS_CHECKPOINT_INVALID",
                        "Invalid pending stay identity",
                    )
                })?;
            if previous.is_some_and(|prior| prior >= key)
                || active
                    .binary_search_by(|pair| {
                        (pair.a.as_str(), pair.b.as_str(), pair.sensor).cmp(&key)
                    })
                    .is_err()
            {
                return Err(failure(
                    "SDK_PHYSICS_CHECKPOINT_INVALID",
                    "Pending stay is duplicate, unordered or absent from the restored solver",
                ));
            }
            previous = Some(key);
        }
        Ok(())
    }
    fn contact_work(&self) -> Option<PhysicsContactWork> {
        macro_rules! sample {
            ($driver:expr) => {{
                let d = $driver;
                if !d.contact_stay {
                    return None;
                }
                let work = d.world.contact_work();
                Some(PhysicsContactWork {
                    version: "native-contact-work/1",
                    active_contact_scans: work.active_contact_scans,
                    contact_pair_candidates: work.contact_pair_candidates,
                    intersection_pair_candidates: work.intersection_pair_candidates,
                    active_contacts_returned: work.active_contacts_returned,
                    changed_events_returned: work.changed_events_returned,
                    changed_events_emitted: d.changed_events_emitted,
                    continued_events_emitted: d.continued_events_emitted,
                })
            }};
        }
        match self {
            Self::Two(d) => sample!(d),
            Self::Three(d) => sample!(d),
        }
    }
    fn emitted_contact(&mut self, continued: bool) {
        macro_rules! count {
            ($driver:expr) => {
                if continued {
                    $driver.continued_events_emitted += 1;
                } else {
                    $driver.changed_events_emitted += 1;
                }
            };
        }
        match self {
            Self::Two(d) => count!(d),
            Self::Three(d) => count!(d),
        }
    }
    pub(crate) fn contact_stay(&self) -> bool {
        match self {
            Self::Two(driver) => driver.contact_stay,
            Self::Three(driver) => driver.contact_stay,
        }
    }
    fn insert_pending(&mut self) -> Result<(), ExecutionError> {
        match self {
            Self::Two(d) => d.insert_pending(),
            Self::Three(d) => d.insert_pending(),
        }
    }
    fn remove_pending(&mut self) -> Result<(), ExecutionError> {
        match self {
            Self::Two(d) => d.remove_pending(),
            Self::Three(d) => d.remove_pending(),
        }
    }
    pub(crate) fn discard_commands(&mut self) {
        match self {
            Self::Two(d) => d.discard_commands(),
            Self::Three(d) => d.discard_commands(),
        }
    }
    fn keys(&self, initial: bool) -> Rc<BTreeSet<ComponentKey>> {
        match self {
            Self::Two(d) => Rc::clone(if initial { &d.keys } else { &d.moving_keys }),
            Self::Three(d) => Rc::clone(if initial { &d.keys } else { &d.moving_keys }),
        }
    }
    fn digest(&self) -> [u8; 32] {
        match self {
            Self::Two(d) => d.digest,
            Self::Three(d) => d.digest,
        }
    }
    fn stage_initial<V: ComponentValidator>(
        &mut self,
        store: &mut ResidentComponents<V>,
    ) -> Result<usize, ExecutionError> {
        match self {
            Self::Two(d) => d.stage(store, true),
            Self::Three(d) => d.stage(store, true),
        }
    }
    fn step<V: ComponentValidator>(
        &mut self,
        store: &mut ResidentComponents<V>,
        tick: u64,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<ContactTick, ExecutionError> {
        match self {
            Self::Two(d) => d.step(store, tick, observed),
            Self::Three(d) => d.step(store, tick, observed),
        }
    }
    pub(crate) fn work(&self) -> PhysicsTickWork {
        match self {
            Self::Two(d) => d.work(),
            Self::Three(d) => d.work(),
        }
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Private source-selected contact semantics; never a guest toggle.
    pub(crate) fn with_physics_contact_stay(
        mut self,
        enabled: bool,
    ) -> Result<Self, ExecutionError> {
        if !enabled {
            return Ok(self);
        }
        if self.tick() != 0 || self.failed || self.cancellation.is_cancelled() {
            return Err(failure(
                "SDK_PHYSICS_LIFECYCLE_INVALID",
                "Contact selection requires a fresh execution",
            ));
        }
        let physics = self.systems.physics.as_ref().ok_or_else(|| {
            failure(
                "SDK_PHYSICS_UNAVAILABLE",
                "Contact selection requires an admitted solver",
            )
        })?;
        match &mut *physics.borrow_mut() {
            PhysicsSystem::Two(driver) => driver.contact_stay = true,
            PhysicsSystem::Three(driver) => driver.contact_stay = true,
        }
        self.revision = format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&("native-physics-contact-stay/1", &self.revision))
                    .map_err(|e| failure("SDK_REVISION_ERROR", e))?
            )
        );
        Ok(self)
    }
    /// Attach a resident 2D solver to a cold host and enable scoped read-only queries.
    /// # Errors
    /// Rejects stale lifecycle, incomplete bindings, missing ownership or mismatched poses.
    pub fn with_physics2d(
        self,
        world: ai_game_physics::two::World,
        bindings: PhysicsBindings,
    ) -> Result<Self, ExecutionError> {
        self.with_physics2d_observed(world,bindings,&mut |_|{})
    }
    pub(crate) fn with_physics2d_observed(self,world:ai_game_physics::two::World,bindings:PhysicsBindings,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
        self.install_physics_observed(PhysicsSystem::Two(PhysicsSystem2::new_observed(world,bindings,observed)?),observed)
    }
    /// Attach a resident 3D solver under the same cold-source constraints.
    /// # Errors
    /// Same admission errors as `with_physics2d`.
    pub fn with_physics3d(
        self,
        world: ai_game_physics::three::World,
        bindings: PhysicsBindings,
    ) -> Result<Self, ExecutionError> {
        self.with_physics3d_observed(world,bindings,&mut |_|{})
    }
    pub(crate) fn with_physics3d_observed(self,world:ai_game_physics::three::World,bindings:PhysicsBindings,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
        self.install_physics_observed(PhysicsSystem::Three(PhysicsSystem3::new_observed(world,bindings,observed)?),observed)
    }
    fn install_physics_observed(mut self,mut physics:PhysicsSystem,observed:&mut dyn FnMut(&'static str))->Result<Self,ExecutionError>{
        if self.tick() != 0
            || self.failed
            || self.cancellation.is_cancelled()
            || self.systems.physics.is_some()
            || self.state.borrow().persistence.is_some()
            || self.control.definitions.iter().any(|s| s.id == SYSTEM)
        {
            return Err(failure(
                "SDK_PHYSICS_LIFECYCLE_INVALID",
                "Physics requires a fresh host without persistence mailbox or reserved system identity",
            ));
        }
        let mut world = self.world.borrow_mut();
        world.begin_tick(0).map_err(storage)?;
        let check = world
            .begin_engine_system(physics.keys(true))
            .map_err(storage)
            .and_then(|()| physics.stage_initial(&mut world));
        observed("source-physics-pose-validation");
        world.rollback_tick().map_err(storage)?;
        observed("source-physics-pose-rollback");
        if check? != 0 {
            return Err(failure(
                "SDK_PHYSICS_SOURCE_CONFLICT",
                "Initial solver poses differ from authoritative transforms",
            ));
        }
        drop(world);
        self.revision = format!(
            "{:x}",
            Sha256::digest(
                serde_json::to_vec(&(
                    "native-physics-tick/1",
                    "native-physics-query/1",
                    "native-physics-motion/1",
                    "native-physics-character/1",
                    "native-physics-destroy/1",
                    "native-physics-configured-insert/1",
                    &self.revision,
                    physics.digest()
                ))
                .map_err(|e| failure("SDK_REVISION_ERROR", e))?
            )
        );
        self.systems.physics = Some(Rc::new(RefCell::new(physics)));
        Ok(self)
    }
    #[must_use]
    pub fn physics_work(&self) -> Option<PhysicsTickWork> {
        self.systems.physics.as_ref().map(|physics| physics.borrow().work())
    }
    #[must_use]
    pub fn physics_contact_work(&self) -> Option<PhysicsContactWork> {
        self.systems.physics
            .as_ref()
            .and_then(|physics| physics.borrow().contact_work())
    }

}

pub(crate) mod checkpoint;
#[cfg(test)]
mod tests;

impl super::SimulationSystems {
    pub(crate) fn step_physics<V: ComponentValidator + 'static>(&mut self, frame: &super::WorldStage<'_, V>, tick: u64, observed: &mut dyn FnMut(&'static str)) -> Result<(), ExecutionError> {
        let Some(physics) = &mut self.physics else {
            return Ok(());
        };
        let mut physics = physics.borrow_mut();
        let mut world = frame.world.borrow_mut();
        physics.remove_pending()?;
        physics.insert_pending()?;
        world
            .begin_engine_system(physics.keys(false))
            .map_err(storage)?;
        observed("physicsLifecycle");
        let solver_tick = frame.state.borrow().gameplay_tick(tick);
        let events = physics.step(&mut world, solver_tick, observed)?;
        for event in events.changes {
            frame.state.borrow_mut().emit(SYSTEM, "core:physics-contact".into(), serde_json::json!({
                "a":event.a,"b":event.b,"started":event.started,"sensor":event.sensor,"removed":event.removed
            })).map_err(storage)?;
            physics.emitted_contact(false);
        }
        for event in events.continued {
            frame.state
                .borrow_mut()
                .emit(
                    SYSTEM,
                    "core:physics-contact-stay".into(),
                    serde_json::json!({
                        "a":event.a,"b":event.b,"sensor":event.sensor
                    }),
                )
                .map_err(storage)?;
            physics.emitted_contact(true);
        }
        observed("physicsEvents");
        let result=world.end_system().map_err(storage);
        observed("physicsEndSystem");
        result
    }
}
