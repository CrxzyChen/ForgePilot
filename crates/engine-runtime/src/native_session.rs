//! Ordered request layer for a resident native execution. Transport adapters own
//! globally unique session names; restarting a process must allocate a new name.
use crate::{
    native_components::ComponentValidator,
    native_execution::{
        ExecutionError, InputAction, NativeCheckpoint, NativeExecution, PersistenceInput,
        PersistenceRequest, TickReceipt,
    },
};
use serde::{Deserialize, Serialize};
use std::rc::Rc;

pub const PROTOCOL: &str = "native-session/6";
mod timing;
mod wire;
pub use timing::TickTiming;
mod observation;
pub use observation::{ComponentObservation, ComponentObservationRequest};
mod object_observation;
pub use object_observation::{ObjectObservation, ObjectObservationRequest};
mod animation_observation;
pub use animation_observation::{AnimationPoseObservation, AnimationPoseObservationRequest};
mod animation_pose_wire;
pub use animation_pose_wire::{DeflateAnimationPoseObservation, encode_deflate_animation_pose};
mod animation_pose_layout_wire;
pub use animation_pose_layout_wire::{LayoutDeflateAnimationPoseObservation, encode_layout_deflate_animation_pose};
pub use animation_pose_layout_wire::{LayoutBinaryAnimationPoseObservation, encode_layout_binary_animation_pose};
mod advance_controller;
pub use advance_controller::{AdvanceControllerRequest, AdvanceControllerReceipt};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AdvanceRequest {
    /// Explicit host scheduling policy; absent preserves full-batch behavior.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub persistence_boundary: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub persistence_inputs: Vec<PersistenceInput>,
    pub protocol: String,
    pub session: String,
    pub revision: String,
    pub sequence: u64,
    pub expected_tick: u64,
    pub ticks: u8,
    pub inputs: Vec<Vec<InputAction>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PersistenceYield {
    pub version: &'static str,
    pub pending: Vec<PersistenceRequest>,
    /// Original frames not executed; caller retains their order and ownership.
    pub remaining_frames: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdvanceReceipt {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub component_observation: Option<&'static str>,
    pub protocol: &'static str,
    pub session: String,
    pub revision: String,
    pub sequence: u64,
    pub start_tick: u64,
    pub next_tick: u64,
    #[serde(serialize_with = "wire::serialize_ticks")]
    pub ticks: Vec<TickReceipt>,
    pub failure: Option<ExecutionError>,
    /// Cumulative process-local execution work; not authoritative world state.
    pub work: crate::native_execution::ExecutionWork,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sdk_access_work: Option<crate::native_components::SdkAccessWork>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub world_work: Option<crate::native_components::WorldWork>,
    /// Constant-size host diagnostics; never solver, path or authoritative storage.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backend_work: Option<BackendWork>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub contact_work: Option<crate::native_execution::PhysicsContactWork>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sdk_spatial_work: Option<crate::native_components::SdkSpatialWork>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial_work: Option<crate::native_components::SpatialWorkSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timing: Option<TickTiming>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_cost: Option<crate::native_execution::SystemCost>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub persistence_yield: Option<PersistenceYield>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct BackendWork {
    pub version: &'static str,
    pub physics: Option<crate::native_execution::PhysicsTickWork>,
    pub navigation: Option<ai_game_navigation::Work>,
}

#[derive(Debug)]
pub struct NativeSession<V: ComponentValidator> {
    pub(crate) id: String,
    pub(crate) execution: Option<NativeExecution<V>>,
    next_sequence: u64,
    last: Option<(AdvanceRequest, Rc<AdvanceReceipt>)>,
    last_controller_selection: Option<(u64, Vec<ai_game_core::execution::AnimationPoseSelection>)>,
    observe_timing: bool,
    timing_clock: Option<timing::CompletionClock>,
    observe_system_cost: bool,
    observe_sdk_access: bool,
    observe_sdk_spatial: bool,
}

fn error(code: &'static str) -> ExecutionError {
    ExecutionError {
        code,
        system: None,
        source: None,
        detail: code.into(),
    }
}

impl<V: ComponentValidator + 'static> NativeSession<V> {
    /// Explicit source-debug composition on a fresh session, never a Game SDK call.
    pub fn install_script_debug(&mut self, emit:impl Fn(serde_json::Value)+Send+Sync+'static)->Result<crate::script_debug::ScriptDebugger,ExecutionError>{self.install_script_debug_at_open(emit,false)}
    pub(crate) fn install_script_debug_at_open(&mut self, emit:impl Fn(serde_json::Value)+Send+Sync+'static,world_mode:bool)->Result<crate::script_debug::ScriptDebugger,ExecutionError>{
        let execution=self.execution.as_mut().ok_or_else(||error("SDK_SESSION_CLOSED"))?;
        if (!world_mode&&execution.tick()!=0)||self.next_sequence!=0||execution.control.script_debug.is_some(){return Err(error("SCRIPT_DEBUG_LIFECYCLE"));}
        let debug=crate::script_debug::ScriptDebugger::new(self.id.clone(),execution.revision.clone(),&execution.control.modules,execution.cancellation_handle(),emit);
        debug.initialize_world_mode(world_mode,execution.tick());
        debug.publish_progress(execution.tick(),execution.state.borrow().persistence.as_ref().and_then(|p|p.game_flow.as_ref()));
        execution.control.script_debug=Some(debug.clone());Ok(debug)
    }

    /// The host allocates a fresh semantic identity for every open/restore.
    /// # Errors
    /// Rejects an invalid host session identity.
    pub fn new(id: String, execution: NativeExecution<V>) -> Result<Self, ExecutionError> {
        if !id.starts_with("session:") || !crate::native_components::semantic_id(&id) {
            return Err(error("SDK_SESSION_ID_INVALID"));
        }
        Ok(Self {
            id,
            execution: Some(execution),
            next_sequence: 0,
            last: None,
            last_controller_selection: None,
            observe_timing: false,
            timing_clock: None,
            observe_system_cost: false,
            observe_sdk_access: false,
            observe_sdk_spatial: false,
        })
    }

    /// Select host-only timing before issuing requests. Not part of guest state.
    #[must_use]
    pub fn with_timing(mut self, enabled: bool) -> Self {
        self.observe_timing = enabled;
        if enabled { self.timing_clock.get_or_insert_with(timing::CompletionClock::new); }
        self
    }

    /// Host-only, bounded system attribution; not part of a checkpoint or revision.
    #[must_use]
    pub fn with_system_cost(mut self, enabled: bool) -> Self {
        self.observe_system_cost = enabled;
        if !enabled {
            if let Some(execution) = &mut self.execution {
                execution.begin_system_cost(false);
            }
        }
        self
    }

    /// Select versioned, non-authoritative binding-entry diagnostics.
    #[must_use]
    pub fn with_sdk_spatial_work(mut self, enabled: bool) -> Self {
        self.observe_sdk_spatial = enabled;
        self
    }

    pub fn with_sdk_access_work(mut self, enabled: bool) -> Self {
        self.observe_sdk_access = enabled;
        self
    }

    /// Clock-adapter admission. Prevent a timed retry from consuming another
    /// permit; ordinary deterministic advance retains its existing retry contract.
    pub fn validate_scheduled_advance(&self, request: &AdvanceRequest) -> Result<(), ExecutionError> {
        let execution = self.execution.as_ref().ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
        if request.protocol != PROTOCOL || request.session != self.id || request.revision != execution.revision() {
            return Err(error("SDK_SESSION_IDENTITY_CONFLICT"));
        }
        if request.sequence != self.next_sequence || self.next_sequence == u64::MAX {
            return Err(error("SDK_SEQUENCE_CONFLICT"));
        }
        if request.ticks != 1 || request.inputs.len() != 1 { return Err(error("HOST_SCHEDULE_SINGLE_TICK")); }
        if request.expected_tick != execution.tick() { return Err(error("SDK_TICK_CONFLICT")); }
        Ok(())
    }

    /// Commits ordered Ticks, retaining only the most recent request receipt.
    /// Earlier committed Ticks survive a later Tick failure and are reported.
    /// # Errors
    /// Rejects closed sessions, conflicting retries, stale sequence/Tick or identity.
    pub fn advance(
        &mut self,
        request: AdvanceRequest,
    ) -> Result<Rc<AdvanceReceipt>, ExecutionError> {
        let execution = self
            .execution
            .as_mut()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?;
        if request.protocol != PROTOCOL
            || request.session != self.id
            || request.revision != execution.revision()
        {
            return Err(error("SDK_SESSION_IDENTITY_CONFLICT"));
        }
        if let Some((last, receipt)) = &self.last
            && request.sequence == last.sequence
        {
            return if &request == last {
                Ok(Rc::clone(receipt))
            } else {
                Err(error("SDK_REQUEST_CONFLICT"))
            };
        }
        if request.sequence != self.next_sequence || self.next_sequence == u64::MAX {
            return Err(error("SDK_SEQUENCE_CONFLICT"));
        }
        if request.ticks == 0 || request.ticks > 8 {
            return Err(error("SDK_ADVANCE_LIMIT"));
        }
        if request.expected_tick != execution.tick() {
            return Err(error("SDK_TICK_CONFLICT"));
        }
        if request.inputs.len() != usize::from(request.ticks) {
            return Err(error("SDK_INPUT_FRAME_COUNT"));
        }
        execution.validate_inputs(&request.inputs)?;
        execution.validate_persistence_inputs(&request.persistence_inputs)?;
        let boundary = match request.persistence_boundary.as_deref() {
            None => false,
            Some("yield/1") if execution.persistence_enabled() => true,
            Some("yield/1") => return Err(error("SDK_PERSISTENCE_UNAVAILABLE")),
            Some(_) => return Err(error("SDK_PERSISTENCE_BOUNDARY_UNSUPPORTED")),
        };
        execution.begin_system_cost(self.observe_system_cost);
        let mut ticks = Vec::with_capacity(usize::from(request.ticks));
        let mut failure = None;
        let mut persistence_yield = None;
        let mut timing = self.observe_timing.then(|| TickTiming::new(request.ticks,
            self.timing_clock.as_ref().expect("enabled timing clock").report()));
        for (index, inputs) in request.inputs.iter().enumerate() {
            if boundary {
                let pending = execution.persistence_requests();
                // Outcomes enter authority only with a committed Tick. If the
                // batch cannot start, supplied outcomes remain caller-owned too.
                if pending
                    .iter()
                    .any(|p| index != 0 || !request.persistence_inputs.iter().any(|i| i.id == p.id))
                {
                    persistence_yield = Some(PersistenceYield {
                        version: execution.persistence_yield_version(),
                        pending,
                        remaining_frames: request.inputs.len() - ticks.len(),
                    });
                    break;
                }
            }
            let tick = execution.tick();
            let started = self.observe_timing.then(std::time::Instant::now);
            let result = if index == 0 && !request.persistence_inputs.is_empty() {
                execution.step_with_persistence_input(
                    tick,
                    inputs.clone(),
                    request.persistence_inputs.clone(),
                )
            } else {
                execution.step_with_input(tick, inputs.clone())
            };
            if let (Some(timing), Some(started)) = (&mut timing, started) {
                let elapsed = started.elapsed();
                let completed_at_ns = self.timing_clock.as_mut().expect("enabled timing clock").sample();
                timing.push(tick, elapsed, result.is_ok(), completed_at_ns);
            }
            match result {
                Ok(receipt) => ticks.push(receipt),
                Err(e) => {
                    failure = Some(e);
                    break;
                }
            }
            if boundary {
                let pending = execution.persistence_requests();
                if !pending.is_empty() {
                    persistence_yield = Some(PersistenceYield {
                        version: execution.persistence_yield_version(),
                        pending,
                        remaining_frames: request.inputs.len() - ticks.len(),
                    });
                    break;
                }
            }
        }
        if let Some(timing) = &mut timing {
            timing.clock = self.timing_clock.as_ref().expect("enabled timing clock").report();
        }
        let receipt = Rc::new(AdvanceReceipt {
            component_observation: execution.component_delta_selection().marker(),
            protocol: PROTOCOL,
            session: self.id.clone(),
            revision: execution.revision().into(),
            sequence: request.sequence,
            start_tick: request.expected_tick,
            next_tick: execution.tick(),
            ticks,
            failure,
            work: execution.work().clone(),
            sdk_access_work: self.observe_sdk_access.then(|| execution.sdk_access_work()),
            world_work: self.observe_sdk_access.then(|| execution.world_work()),
            backend_work: self.observe_sdk_access.then(|| BackendWork {
                version: "native-backend-work/1",
                physics: execution.physics_work(),
                navigation: execution.navigation_work(),
            }),
            contact_work: self
                .observe_sdk_access
                .then(|| execution.physics_contact_work())
                .flatten(),
            sdk_spatial_work: self
                .observe_sdk_spatial
                .then(|| execution.sdk_spatial_work()),
            spatial_work: self
                .observe_sdk_spatial
                .then(|| execution.spatial_work_snapshot()),
            timing,
            system_cost: execution.take_system_cost(),
            persistence_yield,
        });
        self.next_sequence += 1;
        self.last = Some((request, Rc::clone(&receipt)));
        self.last_controller_selection = None;
        Ok(receipt)
    }

    /// Bounded committed host intents, without exporting the world.
    /// # Errors
    /// Rejects a closed session or incompletely serializable physics execution.
    pub fn pending_persistence_requests(&self) -> Result<Vec<PersistenceRequest>, ExecutionError> {
        Ok(self
            .execution
            .as_ref()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?
            .persistence_requests())
    }

    /// Explicit full snapshot; never used by advance.
    /// # Errors
    /// Rejects a closed session.
    pub fn checkpoint(&self) -> Result<NativeCheckpoint, ExecutionError> {
        self.execution
            .as_ref()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?
            .try_checkpoint()
    }

    /// Explicit cold export, independent of ordinary advance and JSON snapshots.
    pub fn physics_checkpoint(
        &self,
    ) -> Result<crate::native_execution::NativePhysicsCheckpoint, ExecutionError> {
        self.execution
            .as_ref()
            .ok_or_else(|| error("SDK_SESSION_CLOSED"))?
            .capture_physics_checkpoint()
    }

    pub fn close(&mut self) {
        self.last = None;
        self.last_controller_selection = None;
        self.execution = None;
    }
}

#[cfg(test)]
mod tests;
