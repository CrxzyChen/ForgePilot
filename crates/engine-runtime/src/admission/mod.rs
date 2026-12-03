//! Shared compiled native program contract for process hosts and embedded Players.
use crate::{
    native_components::{
        ComponentData, ComponentKey, ComponentValidator, ResidentComponents, StorageError,
    },
    native_execution::{ExecutionError, NativeExecution, NativeModule, NativeSystem},
    native_input_schema::{self, InputDeclarations},
};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, rc::Rc, time::Duration};
mod engine_policy;
pub use engine_policy::{EnginePolicy, EngineWritePolicy, engine_owned_keys, engine_policy};
pub(crate) mod physics;
pub use physics::{PhysicsPrefabSource, PhysicsSource, validate_physics_restore};
#[cfg(test)]
mod animation_clock_tests;
#[cfg(test)]
mod animation_event_tests;
#[cfg(test)]
mod animation_controller_tests;
#[cfg(test)]
mod animation_root_tests;
#[cfg(test)]
mod animation_action_tests;
#[cfg(test)]
mod animation_pose_port_tests;
#[cfg(test)]
mod animation_deformation_tests;
#[cfg(test)]
mod audio_control_tests;
#[cfg(test)]
mod engine_policy_tests;
#[cfg(test)]
mod engine_type_policy_tests;
#[cfg(test)]
mod physics_source_tests;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProgramSystem {
    pub id: String,
    pub module: String,
    pub export: String,
    pub writable: BTreeSet<ComponentKey>,
    pub object_namespace: Option<String>,
}
impl From<ProgramSystem> for NativeSystem {
    fn from(s: ProgramSystem) -> Self {
        Self {
            id: s.id,
            module: s.module,
            export: s.export,
            writable: Rc::new(s.writable),
            object_namespace: s.object_namespace,
        }
    }
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeProgram {
    #[serde(default, deserialize_with = "TickWatchdog::present")]
    pub tick_watchdog: Option<TickWatchdog>,
    #[serde(default, deserialize_with="crate::native_execution::game_pause::present")]
    pub game_pause: Option<crate::native_execution::game_pause::Source>,
    #[serde(default, deserialize_with="crate::native_execution::game_flow::present")]
    pub game_flow: Option<crate::native_execution::game_flow::Definition>,
    pub scene_composition: Option<crate::scene::SceneSource>,
    pub behaviors: Option<crate::behavior::BehaviorSource>,
    pub persistence_regions: Option<crate::native_execution::PersistenceRegions>,
    pub physics_residency: Option<crate::native_execution::PhysicsResidencySource>,
    pub activity:Option<crate::native_execution::ActivitySource>,
    pub audio: Option<crate::native_execution::AudioSource>,
    pub animation: Option<crate::native_execution::AnimationClockSource>,
    pub navigation: Option<crate::native_execution::NavigationSource>,
    pub physics: Option<PhysicsSource>,
    pub physics_prefabs: Option<PhysicsPrefabSource>,
    pub engine_write_policy: Option<EngineWritePolicy>,
    pub persistence: Option<PersistenceMode>,
    pub spatial: Option<SpatialMode>,
    pub object_states:
        Option<std::collections::BTreeMap<String, crate::native_object_graph::ObjectState>>,
    pub op: String,
    pub input_actions: InputDeclarations,
    pub project_revision: String,
    pub registry: Value,
    pub objects: Vec<String>,
    pub components: Vec<(ComponentKey, ComponentData)>,
    pub modules: Vec<NativeModule>,
    pub systems: Vec<ProgramSystem>,
    pub seed: u32,
}
/// Source-selected wall-clock deadline for one complete, transactional fixed Tick.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(try_from = "WatchdogWire")]
pub struct TickWatchdog(u16);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WatchdogWire {
    version: String,
    max_tick_ms: u16,
}
impl TryFrom<WatchdogWire> for TickWatchdog {
    type Error = &'static str;
    fn try_from(value: WatchdogWire) -> Result<Self, Self::Error> {
        if value.version != "tick-watchdog/1" || !(1..=5_000).contains(&value.max_tick_ms) {
            return Err("NATIVE_TICK_WATCHDOG_INVALID");
        }
        Ok(Self(value.max_tick_ms))
    }
}
impl TickWatchdog {
    pub fn duration(self) -> Duration {
        Duration::from_millis(u64::from(self.0))
    }
    pub fn present<'de, D: serde::Deserializer<'de>>(value: D) -> Result<Option<Self>, D::Error> {
        Self::deserialize(value).map(Some)
    }
}

#[cfg(test)]
mod tick_watchdog_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn selected_deadline_is_finite_on_open_and_restore_and_interrupts_guest_loops() {
        let raw = json!({"op":"open","project_revision":"a".repeat(64),"input_actions":{},"seed":1,
            "registry":{"schemaVersion":"native-registry/2","components":[],"prefabs":{}},
            "objects":[],"components":[],
            "modules":[{"id":"test:module","source":"scripts/test.ts","code":"exports.run={onFixedUpdate(ctx){ctx.setState(1);while(true){}}};"}],
            "systems":[{"id":"test:runner","module":"test:module","export":"run","writable":[]}]});
        let program = |v: &Value| NativeProgram::deserialize(v).unwrap();
        assert!(program(&raw).open(Duration::ZERO).is_err());
        let mut selected = raw;
        selected["tick_watchdog"] = json!({"version":"tick-watchdog/1","maxTickMs":25});
        let mut fresh = program(&selected).open(Duration::ZERO).unwrap();
        let checkpoint = fresh.checkpoint();
        let mut restored = program(&selected).restore(checkpoint.clone(), Duration::ZERO).unwrap();
        for session in [&mut fresh, &mut restored] {
            assert_eq!(session.step(0).unwrap_err().code, "SDK_EXECUTION_TIMEOUT");
            assert_eq!(session.checkpoint(), checkpoint);
        }
        for invalid in [Value::Null, json!({"version":"tick-watchdog/2","maxTickMs":1}),
            json!({"version":"tick-watchdog/1","maxTickMs":1,"extra":true}),
            json!({"version":"tick-watchdog/1","maxTickMs":0}),
            json!({"version":"tick-watchdog/1","maxTickMs":5001})] {
            selected["tick_watchdog"] = invalid;
            assert!(NativeProgram::deserialize(&selected).is_err());
        }
    }
}
#[derive(Debug, Clone, Copy, Deserialize)]
pub enum PersistenceMode {
    #[serde(rename = "native-persistence-mailbox/1")]
    MailboxV1,
    #[serde(rename = "native-persistence-mailbox/2")]
    MailboxV2,
}
impl PersistenceMode {
    /// Install the source-selected deterministic mailbox, without granting I/O.
    /// # Errors
    /// Rejects an already started or failed world.
    pub fn install<V: ComponentValidator + 'static>(
        self,
        execution: &mut NativeExecution<V>,
    ) -> Result<(), ExecutionError> {
        match self {
            Self::MailboxV1 => execution.enable_persistence_mailbox(),
            Self::MailboxV2 => execution.enable_persistence_mailbox_with_scenes(),
        }
    }
}
/// Compare the compiled program capability with the restored state before swap.
/// # Errors
/// Rejects undeclared or missing persistence state.
pub fn validate_persistence_model(
    mode: Option<PersistenceMode>,
    checkpoint: &crate::native_execution::NativeCheckpoint,
) -> Result<(), ExecutionError> {
    if let (Some(mode), Some(mailbox)) = (mode, &checkpoint.state.persistence) {
        let expected = match mode {
            PersistenceMode::MailboxV1 => "native-persistence-mailbox/1",
            PersistenceMode::MailboxV2 => "native-persistence-mailbox/2",
        };
        if mailbox.version != expected {
            return Err(error(
                "SDK_PERSISTENCE_MODEL_CONFLICT",
                "Checkpoint mailbox version differs from source selection".into(),
            ));
        }
    }
    match (mode, checkpoint.state.persistence.is_some()) {
        (None, true) => Err(error(
            "SDK_PERSISTENCE_UNAVAILABLE",
            "Source does not declare persistence".into(),
        )),
        (Some(_), false) => Err(error(
            "SDK_PERSISTENCE_MODEL_CONFLICT",
            "Checkpoint lacks source-selected persistence state".into(),
        )),
        _ => Ok(()),
    }
}
#[derive(Debug, Clone, Copy, Deserialize)]
pub enum SpatialMode {
    #[serde(rename = "shape2d-snapshot/2")]
    Snapshot2d,
    #[serde(rename = "bounds3d-snapshot/1")]
    Snapshot3d,
    #[serde(rename = "mixed-spatial-snapshots/1")]
    Mixed,
}
impl SpatialMode {
    /// Apply the same source-selected model in process and embedded hosts.
    /// # Errors
    /// Rejects incompatible hierarchy, transforms or spatial source data.
    pub fn install<V: ComponentValidator>(
        self,
        world: ResidentComponents<V>,
    ) -> Result<ResidentComponents<V>, StorageError> {
        match self {
            Self::Snapshot2d => world.with_spatial_index2d(),
            Self::Snapshot3d => world.with_transforms3d()?.with_spatial_index3d(),
            Self::Mixed => world.with_mixed_spatial_indexes(),
        }
    }
    pub fn checkpoint_version(self) -> u32 {
        match self {
            Self::Snapshot2d => 5,
            Self::Snapshot3d => 7,
            Self::Mixed => 8,
        }
    }
}
fn error(code: &'static str, detail: String) -> ExecutionError {
    ExecutionError {
        code,
        detail,
        system: None,
        source: None,
    }
}
/// Build exactly the same schema/revision contract for embedded and process hosts.
/// # Errors
/// Rejects invalid input declarations, schema and source revisions.
pub fn registry(
    value: &Value,
    project_revision: &str,
    inputs: &InputDeclarations,
) -> Result<ComponentSchemas, ExecutionError> {
    native_input_schema::validate_declarations(inputs)?;
    let input_revision = format!(
        "{:x}",
        Sha256::digest(
            serde_json::to_vec(&("native-input-declarations-v1", inputs))
                .map_err(|e| error("SDK_INPUT_DECLARATION", e.to_string()))?
        )
    );
    ComponentSchemas::from_json(
        &serde_json::to_vec(value).map_err(|e| error("SDK_REGISTRY_INVALID", e.to_string()))?,
    )
    .and_then(|registry| registry.for_project(project_revision))
    .and_then(|registry| registry.for_project(&input_revision))
    .map_err(|e| error(e.code, e.detail))
}
impl NativeProgram {
    /// Cold audio source/component/schema admission for inactive scene packages.
    /// Does not execute guest modules, initialize solvers, or claim full program
    /// execution admission. All temporary world storage stays inside runtime.
    pub fn validate_audio_admission(&self) -> Result<(), ExecutionError> {
        if self.op != "open" {
            return Err(error("SDK_PROGRAM_INVALID", "Expected compiled open program".into()));
        }
        let source = self.audio.as_ref().ok_or_else(|| error("SDK_AUDIO_SOURCE_INVALID", "Missing audio source".into()))?;
        let mut owned = engine_policy(self.engine_write_policy.clone())?;
        let revision = source.prepare_policy(&mut owned, &self.project_revision)?;
        let registry = registry(&self.registry, &revision, &self.input_actions)?;
        let world = ResidentComponents::open_typed(self.objects.clone(), self.components.clone(), registry)
            .and_then(|world| world.with_engine_owned_types(owned.components, owned.component_types))
            .map_err(|e| error(e.code, e.detail))?;
        source.validate_initial(&world)
    }
    /// Recreate the source-selected host and restore an engine-issued in-memory
    /// physics checkpoint. This does not admit external save bytes.
    /// # Errors
    /// Rejects input/source/policy mismatches and ordinary physics restore errors.
    pub fn restore_physics_checkpoint(
        self,
        checkpoint: &crate::native_execution::NativePhysicsCheckpoint,
        timeout: Duration,
    ) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
        native_input_schema::validate_checkpoint(&self.input_actions, checkpoint.components())?;
        self.open(timeout)?.restore_physics_checkpoint(checkpoint)
    }

    /// Admit an external physical execution against the currently compiled source.
    pub fn restore_untrusted_physics(
        self,
        checkpoint: crate::native_execution::UntrustedNativePhysicsCheckpoint,
        timeout: Duration,
    ) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
        self.restore_untrusted_physics_observed(checkpoint,timeout,|_|{})
    }
    pub fn restore_untrusted_physics_observed(self,checkpoint:crate::native_execution::UntrustedNativePhysicsCheckpoint,timeout:Duration,mut observed:impl FnMut(&'static str))->Result<NativeExecution<ComponentSchemas>,ExecutionError>{
        native_input_schema::validate_checkpoint(&self.input_actions, checkpoint.components())?;
        observed("runtime-checkpoint-inputs");
        let source=self.open_observed(timeout,&mut observed)?;
        let restored=source.restore_untrusted_physics_observed(checkpoint,&mut observed)?;
        observed("runtime-solver-and-world-restore");
        Ok(restored)
    }

    /// Restore the same source-selected world model used by a fresh open.
    /// # Errors
    /// Rejects incompatible inputs, spatial/object models and execution revisions.
    pub fn restore(
        self,
        mut checkpoint: crate::native_execution::NativeCheckpoint,
        timeout: Duration,
    ) -> Result<NativeExecution<ComponentSchemas>, ExecutionError> {
        let timeout = self.tick_watchdog.map_or(timeout, TickWatchdog::duration);
        if self.op != "open" {
            return Err(error(
                "SDK_PROGRAM_INVALID",
                "Expected compiled open program".into(),
            ));
        }
        if self.navigation.is_some() {
            return Err(error(
                "SDK_NAVIGATION_PERSISTENCE_UNSUPPORTED",
                "Navigation program restore requires complete solver persistence".into(),
            ));
        }
        if self.physics_prefabs.is_some() {
            return Err(error(
                "SDK_PHYSICS_PERSISTENCE_UNSUPPORTED",
                "Physical prefab restore is unavailable".into(),
            ));
        }
        validate_physics_restore(self.physics.as_ref())?;
        if self.persistence_regions.is_some() || checkpoint.persistence_regions.is_some() {return Err(error("SDK_PHYSICS_SAVE_UNAVAILABLE", "Partitioned persistence requires complete solver restore".into()));}
        if self.physics_residency.is_some() {return Err(error("SDK_PHYSICS_SAVE_UNAVAILABLE", "Residency requires complete solver persistence".into()));}
        native_input_schema::validate_checkpoint(&self.input_actions, &checkpoint)?;
        validate_persistence_model(self.persistence, &checkpoint)?;
        if self.game_pause.as_ref()!=checkpoint.state.game_pause.as_ref().map(|s|&s.source){return Err(error("SDK_GAME_PAUSE_SOURCE_CONFLICT","Saved pause source differs".into()));}
        if self.behaviors.as_ref().filter(|s|s.version!="native-object-behavior/1")!=checkpoint.state.behavior.as_ref().map(|s|&s.source){return Err(error("SDK_BEHAVIOR_SOURCE_CONFLICT","Saved behavior definition differs from source".into()));}
        if self.game_flow.as_ref()!=checkpoint.state.persistence.as_ref().and_then(|p|p.game_flow.as_ref()).map(|f|&f.definition){return Err(error("SDK_GAME_FLOW_SOURCE_CONFLICT","Saved game-flow definition differs from source".into()));}
        if self
            .spatial
            .map_or(matches!(checkpoint.version, 5..=8), |mode| {
                checkpoint.version != mode.checkpoint_version()
            })
        {
            return Err(error(
                "SDK_SPATIAL_MODEL_CONFLICT",
                "Checkpoint spatial model differs from source".into(),
            ));
        }
        if checkpoint.object_metadata.is_some() != self.object_states.is_some() {
            return Err(error(
                "SDK_OBJECT_MODEL_CONFLICT",
                "Checkpoint object model differs from source".into(),
            ));
        }
        if self.game_flow.as_ref().is_some_and(|f|self.behaviors.as_ref().is_some_and(|b|b.dynamic() && b.systems().any(|id|id==f.system))) {
            return Err(error("SDK_BEHAVIOR_PERMISSION","Scene replacement belongs to an ordinary manager system".into()));
        }
        if self.game_flow.is_some() && !matches!(self.persistence,Some(PersistenceMode::MailboxV2)) {
            return Err(error("SDK_GAME_FLOW_UNAVAILABLE","Game flow requires mailbox/2".into()));
        }
        if let Some(source)=&self.game_pause {
            // Process restore carries definitions and the saved World separately.
            // Validate actual restored component domains before constructing a VM.
            if !self.components.is_empty() { source.validate_program(&self)?; }
            source.validate_program_components(&self,&checkpoint.components)?;
        }
        let mut owned = engine_policy(self.engine_write_policy)?;
        let project_revision = match &self.animation {
            Some(source) => source.prepare_policy_for_pause(&mut owned, &self.project_revision,self.game_pause.as_ref())?,
            None => self.project_revision,
        };
        let project_revision = match &self.audio {
            Some(source) => source.prepare_policy(&mut owned, &project_revision)?,
            None => project_revision,
        };
        let animation_events = self.animation.as_ref().map(|source| source.validates_event_mailbox(&checkpoint)).transpose()?.unwrap_or(false);
        crate::systems::activity::validate_archive(self.activity.as_ref(),checkpoint.dormant_prefabs.as_ref())?;
        let dormant = checkpoint.dormant_prefabs.take();
        let project_revision=crate::systems::activity::revision(self.activity.as_ref(),&project_revision,&self.objects)?;
        crate::systems::activity::validate_behavior_composition(self.activity.as_ref(), self.behaviors.as_ref(),
            self.persistence_regions.is_some() || self.physics_residency.is_some())?;
        let project_revision=crate::scene::revision(self.scene_composition.as_ref(),self.behaviors.as_ref(),&project_revision,self.object_states.is_some(),self.persistence_regions.is_some())?;
        let project_revision=crate::native_execution::game_pause::revision(self.game_pause.as_ref(),&project_revision)?;
        let mut execution = NativeExecution::open_checkpoint_with_engine_policy_events(
            checkpoint,
            registry(&self.registry, &project_revision, &self.input_actions)?,
            self.modules,
            self.systems.into_iter().map(Into::into).collect(),
            timeout,
            owned.components,
            owned.component_types,
            animation_events,
            self.scene_composition.as_ref(),
        )?;
        if let Some(source) = self.behaviors { execution.install_behaviors(source)?; }
        if let Some(source)=self.game_pause {execution.install_game_pause(source)?;}
        if let Some(source) = self.animation {
            execution.install_animation_clocks(std::rc::Rc::new(source))?;
        }
        if let Some(source) = self.audio {
            execution.install_audio_controls(std::rc::Rc::new(source), false)?;
        }
        if let Some(source)=self.activity {execution.install_activity(std::rc::Rc::new(source))?;}
        execution.install_dormant_archive(dormant)?;
        Ok(execution)
    }
    /// # Errors
    /// Rejects invalid program metadata, schemas, data, modules and declarations.
    pub fn open(self,timeout:Duration)->Result<NativeExecution<ComponentSchemas>,ExecutionError>{
        self.open_observed(timeout,|_|{})
    }
    pub fn open_observed(self,timeout:Duration,mut observed:impl FnMut(&'static str))->Result<NativeExecution<ComponentSchemas>,ExecutionError>{
        let timeout = self.tick_watchdog.map_or(timeout, TickWatchdog::duration);
        if self.op != "open" {
            return Err(error(
                "SDK_PROGRAM_INVALID",
                "Expected compiled open program".into(),
            ));
        }
        if self.game_flow.as_ref().is_some_and(|f|self.behaviors.as_ref().is_some_and(|b|b.dynamic() && b.systems().any(|id|id==f.system))) {
            return Err(error("SDK_BEHAVIOR_PERMISSION","Scene replacement belongs to an ordinary manager system".into()));
        }
        if self.game_flow.is_some() && !matches!(self.persistence,Some(PersistenceMode::MailboxV2)) {
            return Err(error("SDK_GAME_FLOW_UNAVAILABLE","Game flow requires mailbox/2".into()));
        }
        if let Some(source)=&self.game_pause {source.validate_program(&self)?;}
        let mut owned = engine_policy(self.engine_write_policy)?;
        let project_revision = match &self.animation {
            Some(source) => source.prepare_policy_for_pause(&mut owned, &self.project_revision,self.game_pause.as_ref())?,
            None => self.project_revision,
        };
        let project_revision = match &self.audio {
            Some(source) => source.prepare_policy(&mut owned, &project_revision)?,
            None => project_revision,
        };
        let project_revision=crate::systems::activity::revision(self.activity.as_ref(),&project_revision,&self.objects)?;
        crate::systems::activity::validate_behavior_composition(self.activity.as_ref(), self.behaviors.as_ref(),
            self.persistence_regions.is_some() || self.physics_residency.is_some())?;
        let project_revision=crate::scene::revision(self.scene_composition.as_ref(),self.behaviors.as_ref(),&project_revision,self.object_states.is_some(),self.persistence_regions.is_some())?;
        let project_revision=crate::native_execution::game_pause::revision(self.game_pause.as_ref(),&project_revision)?;
        if let Some(source) = &self.persistence_regions {
            if self.physics.is_none() || self.persistence.is_none() {
                return Err(error("SDK_PERSISTENCE_REGIONS_INVALID", "Regions require complete physics persistence".into()));
            }
            source.validate(Some(&self.objects))?;
        }
        let project_revision = crate::native_execution::PersistenceRegions::revision(self.persistence_regions.as_ref(), &project_revision)?;
        let registry = registry(&self.registry, &project_revision, &self.input_actions)?;
        observed("runtime-policy-and-registry");
        if self.scene_composition.as_ref().is_some_and(|scene| self.physics_prefabs.as_ref().is_some_and(|physics|
            scene.definitions.iter().any(|id|physics.contains_template(id)))) {
            return Err(error("SDK_SCENE_PHYSICS_TEMPLATE_UNSUPPORTED", "Physical templates require the physics lifecycle interface".into()));
        }
        let prefabs = self
            .physics_prefabs
            .map(|source| {
                let digest: [u8; 32] = Sha256::digest(
                    serde_json::to_vec(&source)
                        .map_err(|e| error("SDK_REVISION_ERROR", e.to_string()))?,
                )
                .into();
                source
                    .compile(&registry, &owned.component_types)
                    .map(|compiled| (compiled, digest))
            })
            .transpose()?;
        observed("runtime-prefab-compile");
        let mut world = ResidentComponents::open_typed(self.objects, self.components, registry)
            .map_err(|e| error(e.code, e.detail))?;
        observed("runtime-source-world");
        if self.physics_residency.is_some() && self.physics.is_none() {return Err(error("SDK_PHYSICS_RESIDENCY_SOURCE_INVALID", "Residency requires physics".into()));}
        let physics = if let Some(source) = self.physics {
            let (source, prepared, contact_stay) = source.prepare(world, &owned.components)?;
            world = prepared;
            Some((source, contact_stay))
        } else {
            None
        };
        observed("runtime-source-world-and-physics");
        if let Some(states) = self.object_states {
            world = world
                .with_object_states(states.into_iter().collect())
                .map_err(|e| error(e.code, e.detail))?;
        }
        observed("runtime-object-hierarchy");
        if let Some(mode) = self.spatial {
            world = mode.install(world).map_err(|e| error(e.code, e.detail))?;
        }
        observed("runtime-spatial-install");
        world = world
            .with_engine_owned_types(owned.components, owned.component_types)
            .map_err(|e| error(e.code, e.detail))?;
        if let Some(source) = &self.scene_composition { world = source.install(world, Default::default())?; }
        observed("runtime-object-and-spatial-state");
        let mut execution = NativeExecution::open_seeded(
            world,
            self.modules,
            self.systems.into_iter().map(Into::into).collect(),
            timeout,
            self.seed,
        )?;
        observed("runtime-vm-and-modules");
        if let Some((physics, contact_stay)) = physics {
            execution = physics
                .install_observed(execution, self.physics_residency, &mut observed)?
                .with_physics_contact_stay(contact_stay)?;
        }
        if let Some((prefabs, digest)) = prefabs {
            execution.install_physics_prefabs(prefabs, digest)?;
        }
        observed("runtime-physics-install");
        if let Some(source) = self.navigation {
            execution.install_navigation(source)?;
        }
        observed("runtime-navigation-install");
        if let Some(source) = self.behaviors { execution.install_behaviors(source)?; }
        if let Some(source)=self.game_pause {execution.install_game_pause(source)?;}
        if let Some(source) = self.animation {
            execution.install_animation_clocks(std::rc::Rc::new(source))?;
        }
        observed("runtime-animation-install");
        if let Some(source) = self.audio {
            execution.install_audio_controls(std::rc::Rc::new(source), true)?;
        }
        observed("runtime-audio-install");
        if let Some(mode) = self.persistence {
            mode.install(&mut execution)?;
        }
        if let Some(source)=self.game_flow {execution.install_game_flow(source)?;}
        if let Some(source)=self.activity {execution.install_activity(std::rc::Rc::new(source))?;}
        execution.install_persistence_regions(self.persistence_regions);
        observed("runtime-animation-audio-activity");
        Ok(execution)
    }
}

/// Allocate a fresh runtime identity for either an embedded or process host.
/// # Errors
/// Reports operating-system entropy failure without reusing an identity.
pub fn session_id() -> Result<String, ExecutionError> {
    let mut nonce = [0u8; 16];
    getrandom::fill(&mut nonce).map_err(|e| error("SDK_SESSION_ID_ERROR", e.to_string()))?;
    Ok(format!("session:{:032x}", u128::from_be_bytes(nonce)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn compiled_persistence_model_rejects_mismatched_checkpoints() {
        let plain = json!({"op":"open","input_actions":{},"project_revision":"b".repeat(64),
            "registry":{"schemaVersion":"2.0.0-alpha.1","components":[]},"objects":[],"components":[],"modules":[],"systems":[],"seed":0});
        let mut selected = plain.clone();
        selected["persistence"] = json!("native-persistence-mailbox/1");
        let open = |value: Value| {
            serde_json::from_value::<NativeProgram>(value)
                .unwrap()
                .open(Duration::from_secs(1))
                .unwrap()
        };
        let a = open(plain.clone()).checkpoint();
        let b = open(selected.clone()).checkpoint();
        assert_ne!(a.execution_revision, b.execution_revision);
        for (source, saved) in [(plain.clone(), a.clone()), (selected.clone(), b.clone())] {
            let restored = serde_json::from_value::<NativeProgram>(source)
                .unwrap()
                .restore(saved.clone(), Duration::from_secs(1))
                .unwrap();
            assert_eq!(restored.checkpoint(), saved);
        }
        for (source, saved, code) in [
            (plain, b, "SDK_PERSISTENCE_UNAVAILABLE"),
            (selected.clone(), a, "SDK_PERSISTENCE_MODEL_CONFLICT"),
        ] {
            assert_eq!(
                serde_json::from_value::<NativeProgram>(source)
                    .unwrap()
                    .restore(saved, Duration::from_secs(1))
                    .unwrap_err()
                    .code,
                code
            );
        }
        selected["persistence"] = json!("unknown/2");
        assert!(serde_json::from_value::<NativeProgram>(selected).is_err());
    }
    #[test]
    fn compiled_spatial_program_uses_shared_world_contract() {
        let value = json!({
            "op":"open","spatial":"shape2d-snapshot/2","object_states":{},
            "input_actions":{},"project_revision":"a".repeat(64),
            "registry":{"schemaVersion":"2.0.0-alpha.1","components":[]},
            "objects":[],"components":[],"seed":0,
            "modules":[{"id":"sys:module","source":"scripts/main.ts","code":"exports.run={onFixedUpdate(ctx){const q=ctx.querySpatialSnapshot({kind:'nearest',point:[0,0,0],radius:1,limit:1});if(q.hits.length||q.snapshotTick!==ctx.tick)throw Error('query');}};"}],
            "systems":[{"id":"sys:run","module":"sys:module","export":"run","writable":[],"object_namespace":null}]
        });
        let program: NativeProgram = serde_json::from_value(value.clone()).unwrap();
        let mut execution = program.open(Duration::from_secs(1)).unwrap();
        execution.step(0).unwrap();
        assert_eq!(execution.checkpoint().version, 5);
        let mut three = value.clone();
        three["spatial"] = json!("bounds3d-snapshot/1");
        let program: NativeProgram = serde_json::from_value(three).unwrap();
        let mut execution = program.open(Duration::from_secs(1)).unwrap();
        execution.step(0).unwrap();
        assert_eq!(execution.checkpoint().version, 7);
        let mut bad = value.clone();
        bad["spatial"] = json!("unknown/1");
        assert!(serde_json::from_value::<NativeProgram>(bad).is_err());
        let mut missing = value;
        missing.as_object_mut().unwrap().remove("object_states");
        let program: NativeProgram = serde_json::from_value(missing).unwrap();
        assert_eq!(
            program.open(Duration::from_secs(1)).unwrap_err().code,
            "SDK_OBJECT_STATE_UNAVAILABLE"
        );
    }
}

/// Admission schema types; no live World or backend handles.
pub use ai_game_world::native_schema::{ComponentSchemas, SchemaError};
