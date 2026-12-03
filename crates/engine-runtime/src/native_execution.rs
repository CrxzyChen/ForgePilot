//! Resident compiled factories with fresh module locals on every fixed Tick.
use crate::native_components::{ComponentKey, ComponentValidator, ResidentComponents, WorldDelta};
use ai_game_core::execution::execution_failure as failure;
pub use ai_game_core::execution::{ExecutionError, NativeModule, NativeSystem};
use serde::{Deserialize, Serialize};
use crate::systems;
use crate::systems::{activity, physics, navigation, animation, audio, physics_checkpoint};
pub use activity::ActivitySource;
pub use physics::residency::PhysicsResidencySource;
use crate::behavior as control;
use crate::execution::plan;
pub use crate::behavior::system_cost::SystemCost;
pub(crate) mod partitions;
pub use partitions::PersistenceRegions;
pub(crate) mod checkpoint;
pub use checkpoint::NativeCheckpoint;
pub(crate) mod restore_source;
pub use restore_source::RestoreSourceWork;
pub use physics_checkpoint::{
    NativePhysicsCheckpoint, NativePhysicsTransfer, UntrustedNativePhysicsCheckpoint,
};
pub(crate) mod input;
pub(crate) mod persistence;
pub mod game_flow;
pub mod game_pause;
pub use animation::{AnimationClockSource, CapturedAnimationPoses, PosePreparationPhase};
pub use audio::AudioSource;
pub use navigation::{NavigationAgent, NavigationSource};
pub use physics::{PhysicsBindings, PhysicsContactWork, PhysicsTickWork};
pub(crate) mod state;
pub use persistence::{
    PersistenceInput, PersistenceOperation, PersistenceOutcome, PersistenceRequest,
    PersistenceSnapshot,
};
mod spatial;
pub use input::{InputAction, InputPhase};
use serde_json::Value;
pub use state::{NativeEvent, StateDelta, StateSnapshot};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TickReceipt {
    pub world: WorldDelta,
    pub state: StateDelta,
}
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet},
    rc::Rc,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
pub struct ExecutionWork {
    pub module_compilations: usize,
    pub module_instantiations: usize,
    pub system_calls: usize,
    pub activity_fixed_skips: u64,
}

/// Engine-owned one-way cancellation. This handle never enters the guest SDK or
/// persistent world state; a cancelled execution must be rebuilt before reuse.
#[derive(Clone, Debug, Default)]
pub struct ExecutionCancellation(Arc<AtomicBool>);
impl ExecutionCancellation {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }
    #[must_use]
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

// Persistent handles must be dropped before their VM (field declaration order).
pub struct NativeExecution<V: ComponentValidator> {
    pub(crate) persistence_regions: Option<PersistenceRegions>,
    pub(crate) restore_policies: restore_source::Policies,
    pub(crate) control: control::RuleExecutor,
    pub(crate) systems: systems::SimulationSystems,
    pub(crate) plan: plan::Plan,
    pub(crate) component_delta_selection: crate::native_components::ComponentDeltaSelection,
    pub(crate) world: Rc<RefCell<ResidentComponents<V>>>,
    pub(crate) state: Rc<RefCell<state::TickState>>,
    pub(crate) timeout: Duration,
    pub(crate) failed: bool,
    pub(crate) revision: String,
    pub(crate) cancellation: ExecutionCancellation,
}

impl<V: ComponentValidator> std::fmt::Debug for NativeExecution<V> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NativeExecution")
            .field("work", &self.control.work)
            .field("failed", &self.failed)
            .finish_non_exhaustive()
    }
}

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    /// Host-only immutable assembly choice; checkpoints remain complete.
    #[must_use]
    pub fn with_component_delta_selection(
        mut self,
        selection: crate::native_components::ComponentDeltaSelection,
    ) -> Self {
        self.component_delta_selection = selection;
        self
    }
    #[must_use]
    pub fn component_delta_selection(&self) -> crate::native_components::ComponentDeltaSelection {
        self.component_delta_selection
    }
    /// Read committed object metadata and existing affine cache entries only.
    /// # Errors
    /// Rejects invalid selection or storage lifecycle state.
    pub fn observe_objects(
        &self,
        ids: &[String],
    ) -> Result<crate::native_components::object_observation::ObjectObservationData, ExecutionError>
    {
        self.world
            .borrow()
            .observe_objects(ids)
            .map_err(|e| failure(e.code, e.detail))
    }
    /// Host-only bounded observation of the last committed component state.
    /// # Errors
    /// Rejects invalid keys, active transactions and observation budget overflow.
    pub fn observe_components(
        &self,
        keys: &[ComponentKey],
    ) -> Result<Vec<crate::native_components::observation::ObservedComponent>, ExecutionError> {
        self.world
            .borrow()
            .observe_components(keys)
            .map_err(|e| failure(e.code, e.detail))
    }

    #[must_use]
    pub fn cancellation_handle(&self) -> ExecutionCancellation {
        self.cancellation.clone()
    }
    /// Explicit initial/recovery observation, never called during ordinary Ticks.
    #[must_use]
    pub fn object_metadata_snapshot(
        &self,
    ) -> Option<BTreeMap<String, crate::native_object_graph::ObjectRecord>> {
        self.world.borrow().object_metadata()
    }
    /// Full derived observation for opening a presentation consumer or restoring.
    #[must_use]
    pub fn transforms2d_snapshot(
        &self,
    ) -> Option<BTreeMap<String, crate::native_components::Affine2D>> {
        self.world.borrow().transforms2d_snapshot()
    }
    /// Full derived 3D observation, only for explicit 3D worlds.
    #[must_use]
    pub fn transforms3d_snapshot(
        &self,
    ) -> Option<BTreeMap<String, crate::native_components::Affine3D>> {
        self.world.borrow().transforms3d_snapshot()
    }
    #[must_use]
    pub fn revision(&self) -> &str {
        &self.revision
    }
    /// # Errors
    /// Rejects invalid schedules, excessive source size or compile/sandbox errors.
    pub fn open(
        world: ResidentComponents<V>,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
    ) -> Result<Self, ExecutionError> {
        Self::open_seeded(world, modules, systems, timeout, 0)
    }

    /// Opens a session with an explicit deterministic random seed.
    /// # Errors
    /// Same validation and sandbox failures as `open`.
    pub fn open_seeded(
        world: ResidentComponents<V>,
        modules: Vec<NativeModule>,
        systems: Vec<NativeSystem>,
        timeout: Duration,
        seed: u32,
    ) -> Result<Self, ExecutionError> {
        let plan = plan::Plan::installed()?;
        let (control, revision) =
            control::RuleExecutor::open(world.schema_revision(), modules, systems, timeout)?;
        Ok(Self {
            persistence_regions: None,
            restore_policies: Default::default(),
            control,
            systems: Default::default(),
            plan,
            component_delta_selection: crate::native_components::ComponentDeltaSelection::All,
            world: Rc::new(RefCell::new(world)),
            state: Rc::new(RefCell::new(state::TickState::new(seed))),
            timeout,
            cancellation: ExecutionCancellation::default(),
            failed: false,
            revision,
        })
    }

    #[must_use]
    pub fn work(&self) -> &ExecutionWork {
        &self.control.work
    }

    pub(crate) fn begin_system_cost(&mut self, enabled: bool) {
        self.control.system_cost = enabled.then(SystemCost::default);
    }

    pub(crate) fn take_system_cost(&mut self) -> Option<SystemCost> {
        self.control.system_cost.take()
    }
    /// Host diagnostics remain separate from authoritative checkpoints.
    #[must_use]
    pub fn sdk_access_work(&self) -> crate::native_components::SdkAccessWork {
        self.world.borrow().sdk_access_work()
    }
    #[must_use]
    pub fn world_work(&self) -> crate::native_components::WorldWork {
        self.world.borrow().world_work()
    }

    #[must_use]
    pub fn sdk_spatial_work(&self) -> crate::native_components::SdkSpatialWork {
        self.world.borrow().sdk_spatial_work()
    }
    /// Scalar derived-work observation; never part of checkpoint authority.
    #[must_use]
    pub fn spatial_work_snapshot(&self) -> crate::native_components::SpatialWorkSnapshot {
        self.world.borrow().spatial_work_snapshot()
    }
    #[must_use]
    pub fn tick(&self) -> u64 {
        self.world.borrow().tick()
    }
    #[must_use]
    pub fn snapshot(&self) -> Vec<(ComponentKey, Value)> {
        self.world.borrow().snapshot()
    }

    /// Owned O(world data) snapshot for cold host projection initialization.
    /// Ordinary Ticks continue to use selected deltas; this is not a guest SDK API.
    #[must_use]
    pub fn typed_snapshot(&self) -> Vec<(ComponentKey, crate::native_components::ComponentData)> {
        self.world.borrow().typed_snapshot()
    }

    /// Owned full cold output snapshot, already grouped for output consumers.
    /// Same data and accounting as typed_snapshot; never a live storage borrow.
    #[must_use]
    pub(crate) fn grouped_typed_snapshot(
        &self,
    ) -> BTreeMap<String, BTreeMap<String, crate::native_components::ComponentData>> {
        self.world.borrow().grouped_typed_snapshot()
    }

    #[must_use]
    pub fn objects_snapshot(&self) -> Vec<String> {
        self.world.borrow().objects()
    }

    #[must_use]
    pub fn state_snapshot(&self) -> StateSnapshot {
        self.state.borrow().snapshot()
    }

    /// # Errors
    /// Failed executions roll back component writes and require a fresh host.
    /// Structural changes commit at callback safe points within the Tick transaction.
    pub fn step(&mut self, expected_tick: u64) -> Result<TickReceipt, ExecutionError> {
        self.step_with_input(expected_tick, vec![])
    }

    /// Validate a whole request before committing any of its Ticks.
    /// # Errors
    /// Rejects malformed or over-capacity input.
    pub fn validate_inputs(&self, frames: &[Vec<InputAction>]) -> Result<(), ExecutionError> {
        input::validate(
            &self.state.borrow().inputs,
            frames.iter().map(Vec::as_slice),
        )
    }

    /// # Errors
    /// Rejects invalid inputs or lifecycle; execution errors roll back this Tick.
    pub fn step_with_input(
        &mut self,
        expected_tick: u64,
        inputs: Vec<InputAction>,
    ) -> Result<TickReceipt, ExecutionError> {
        self.step_with_persistence_input(expected_tick, inputs, vec![])
    }

    /// Explicit external outcomes are validated before a Tick and participate in
    /// its rollback. Hosts must record these inputs for deterministic replay.
    /// # Errors
    /// Rejects invalid outcomes and input or rolls back a failed guest Tick.
    pub fn step_with_persistence_input(
        &mut self,
        expected_tick: u64,
        inputs: Vec<InputAction>,
        persistence_inputs: Vec<PersistenceInput>,
    ) -> Result<TickReceipt, ExecutionError> {
        self.step_with_persistence_input_observed(expected_tick, inputs, persistence_inputs, |_| {})
    }

    /// Diagnostic checkpoints only; no measured time enters world state or receipts.
    pub fn step_with_persistence_input_observed(
        &mut self,
        expected_tick: u64,
        inputs: Vec<InputAction>,
        persistence_inputs: Vec<PersistenceInput>,
        mut observed: impl FnMut(&'static str),
    ) -> Result<TickReceipt, ExecutionError> {
        observed("runtimeBegin");
        input::validate(&self.state.borrow().inputs, [inputs.as_slice()])?;
        self.validate_persistence_inputs(&persistence_inputs)?;
        if self.failed {
            return Err(failure("SDK_SESSION_FAILED", "rebuild before retry"));
        }
        if self.cancellation.is_cancelled() {
            self.failed = true;
            return Err(failure("SDK_EXECUTION_CANCELLED", "execution cancelled"));
        }
        if expected_tick > 9_007_199_254_740_991 {
            return Err(failure(
                "SDK_EXECUTION_LIMIT",
                "Tick exceeds JS exact integer range",
            ));
        }
        if let Err(error)=self.refresh_activity(){self.failed=true;return Err(error);}
        if self.systems.activity.is_some() {
            observed("runtimeActivity");
        }
        let mut stages = self.plan.cursor();
        stages
            .enter(plan::Phase::Input)?
            .require(plan::Phase::Input)?;
        self.world
            .borrow_mut()
            .begin_tick(expected_tick)
            .map_err(|e| failure(e.code, e.detail))?;
        self.state.borrow_mut().begin(inputs);
        if !persistence_inputs.is_empty() {
            self.state
                .borrow_mut()
                .apply_persistence_inputs(persistence_inputs);
        }
        observed("runtimeAdmission");
        if let Some(debug)=&self.control.script_debug {debug.begin_tick(expected_tick);}
        let deadline = Instant::now() + self.timeout;
        let result = (|| {
            self.control.run(
                stages.enter(plan::Phase::Control)?,
                &self.world,
                &self.state,
                self.systems.bindings(),
                expected_tick,
                deadline,
                &self.cancellation,
                &mut observed,
            )?;
            observed("runtimeControl");
            for phase in [
                plan::Phase::Audio,
                plan::Phase::Animation,
                plan::Phase::Terrain,
                plan::Phase::Navigation,
                plan::Phase::Physics,
                plan::Phase::Validation,
            ] {
                let permit = stages.enter(phase)?;
                let active = self.systems.active(phase);
                let result =
                    if self.state.borrow().gameplay_paused() && !(self.state.borrow().game_pause.as_ref().is_some_and(|p|p.source.version==game_pause::Version::V2) && matches!(phase,plan::Phase::Audio|plan::Phase::Animation|plan::Phase::Validation)){Ok(())}else{self.systems
                        .advance(phase, permit, &self.world, &self.state, expected_tick, &mut observed)};
                let result = if active && self.cancellation.is_cancelled() {
                    Err(failure(
                        "SDK_EXECUTION_CANCELLED",
                        format!("execution cancelled during {}", phase.label()),
                    ))
                } else if active && Instant::now() >= deadline + self.control.script_debug.as_ref().map_or(Duration::ZERO, |d|d.paused_duration()) {
                    Err(failure(
                        "SDK_EXECUTION_TIMEOUT",
                        format!("fixed Tick deadline including {}", phase.label()),
                    ))
                } else {
                    result
                };
                observed(match phase {
                    plan::Phase::Audio => "runtimeAudio",
                    plan::Phase::Animation => "runtimeAnimation",
                    plan::Phase::Terrain => "runtimeTerrain",
                    plan::Phase::Navigation => "runtimeNavigation",
                    plan::Phase::Physics => "runtimePhysics",
                    _ => "runtimeValidation",
                });
                result.map_err(|mut error| {
                    error.system = Some(phase.origin().into());
                    error.source = None;
                    error
                })?;
            }
            stages
                .enter(plan::Phase::Commit)?
                .require(plan::Phase::Commit)
        })();
        let result = result.and_then(|()|crate::behavior::lifecycle::sync(&self.world.borrow(), &mut self.state.borrow_mut()));
        let result = result.and_then(|()|self.state.borrow_mut().finish_game_pause().map_err(|e|failure(e.code,e.detail)));
        let result = self.finish_tick(result, &mut observed);
        if let Some(activity) = &mut self.systems.activity {
            activity.finish_residency(result.is_ok());
        }
        observed("runtimeCommit");
        if let Some(debug)=&self.control.script_debug {
            if result.is_ok(){debug.publish_progress(expected_tick+1,self.state.borrow().persistence.as_ref().and_then(|p|p.game_flow.as_ref()));}
            debug.end_tick(if result.is_ok(){expected_tick+1}else{expected_tick},result.is_ok());
        }
        result
    }

    fn finish_tick(
        &mut self,
        result: Result<(), ExecutionError>,
        observed: &mut dyn FnMut(&'static str),
    ) -> Result<TickReceipt, ExecutionError> {
        self.systems.discard_commands();
        observed("commitDiscard");
        if let Err(error) = result {
            self.failed = true;
            self.state.borrow_mut().rollback();
            self.world
                .borrow_mut()
                .rollback_tick()
                .map_err(|e| failure(e.code, e.detail))?;
            return Err(error);
        }
        let committed = self
            .world
            .borrow_mut()
            .commit_selected_delta_observed(self.component_delta_selection, &mut *observed);
        let changed = match committed {
            Ok(delta) => delta,
            Err(e) => {
                self.failed = true;
                self.state.borrow_mut().rollback();
                self.world
                    .borrow_mut()
                    .rollback_tick()
                    .map_err(|e| failure(e.code, e.detail))?;
                return Err(failure(e.code, e.detail));
            }
        };
        let state = self.state.borrow_mut().commit();
        observed("commitState");
        Ok(TickReceipt {
            world: changed,
            state,
        })
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod work_tests;

impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_behaviors(&mut self, source: crate::behavior::BehaviorSource) -> Result<(), ExecutionError> {
        crate::behavior::lifecycle::install(self,source)
    }
}
