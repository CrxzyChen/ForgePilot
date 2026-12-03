//! JSON-lines process adapter for the resident native SDK. No filesystem access
//! is exposed to guest code; open receives validated compiled source and data.
#[cfg(test)]
#[path = "native-runtime/engine_policy_tests.rs"]
mod engine_policy_tests;
#[cfg(test)]
#[path = "native-runtime/physics_source_tests.rs"]
mod physics_source_tests;
use ai_game_core::{ComponentData, ComponentKey};
#[path = "native-runtime/host_schedule_port.rs"]
mod host_schedule_port;
#[path = "native-runtime/session_schedule.rs"]
mod session_schedule;
#[path = "native-runtime/run_loop.rs"]
mod run_loop;
#[path = "native-runtime/script_debug_port.rs"]
mod script_debug_port;
#[path = "native-runtime/script_debug_progress.rs"]
mod script_debug_progress;
#[path = "native-runtime/script_debug_world.rs"]
mod script_debug_world;
use ai_game_runtime::native_input_schema::{self, InputDeclarations};
use ai_game_runtime::admission::{
    EngineWritePolicy, NativeProgram, PersistenceMode, ProgramSystem as System, SpatialMode, TickWatchdog,
    engine_policy, registry, validate_persistence_model,
};
use ai_game_runtime::admission::{
    PhysicsPrefabSource, PhysicsSource, validate_physics_restore,
};
use ai_game_runtime::{
    admission::ComponentSchemas,
    native_execution::{ExecutionError, NativeCheckpoint, NativeExecution, NativeModule},
    native_session::{AdvanceRequest, NativeSession, PROTOCOL},
};
use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Read, Write},
    time::Duration,
};

#[derive(Deserialize)]
enum PoseDelivery {
    #[serde(rename = "native-animation-pose-deflate-f64/1")]
    DeflateF64,
    #[serde(rename = "native-animation-pose-deflate-f64/2")]
    LayoutDeflateF64,
    #[serde(rename = "native-animation-pose-binary-f64/1")]
    LayoutBinaryF64,
}

#[derive(Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
enum Command {
    #[serde(rename="open_debug_world")]
    OpenDebugWorld {candidate:script_debug_world::WorldOpen},
    #[serde(rename="capture_debug_world")]
    CaptureDebugWorld {session:String,revision:String,stop:u64},
    #[serde(rename = "open_debug_progress")]
    OpenDebugProgress { candidate: script_debug_progress::ProgressOpen },
    #[serde(rename = "checkpoint_physics")]
    CheckpointPhysics {
        session: String,
        revision: String,
        #[serde(default)]
        persistence_inputs: Vec<ai_game_runtime::native_execution::PersistenceInput>,
    },
    #[serde(rename = "restore_physics")]
    RestorePhysics {
        #[serde(default)]
        include_projection: bool,
        #[serde(default)]
        cancel_pending_persistence: bool,
        expected_session: Option<String>,
        expected_revision: Option<String>,
        program: NativeProgram,
        checkpoint: ai_game_runtime::native_execution::NativePhysicsTransfer,
        #[serde(default)]
        component_observation: ai_game_world::native_components::ComponentDeltaSelection,
        #[serde(default)]
        observe_timing: bool,
        #[serde(default)]
        observe_system_cost: bool,
        #[serde(default)]
        observe_sdk_access: bool,
        #[serde(default)]
        observe_sdk_spatial: bool,
    },
    #[serde(rename = "replace_scene")]
    ReplaceScene {
        expected_session: String,
        expected_revision: String,
        request_id: String,
        program: ai_game_runtime::admission::NativeProgram,
        #[serde(default)]
        component_observation: ai_game_world::native_components::ComponentDeltaSelection,
        #[serde(default)]
        observe_timing: bool,
        #[serde(default)]
        observe_system_cost: bool,
        #[serde(default)]
        observe_sdk_access: bool,
        #[serde(default)]
        observe_sdk_spatial: bool,
    },
    #[serde(rename = "open")]
    Open {
        #[serde(default, deserialize_with = "TickWatchdog::present")]
        tick_watchdog: Option<TickWatchdog>,
        #[serde(default, deserialize_with="present_game_pause")]
        game_pause: Option<ai_game_runtime::native_execution::game_pause::Source>,
        game_flow: Option<ai_game_runtime::native_execution::game_flow::Definition>,
        scene_composition: Option<ai_game_runtime::scene::SceneSource>,
        behaviors: Option<ai_game_runtime::behavior::BehaviorSource>,
        persistence_regions: Option<ai_game_runtime::native_execution::PersistenceRegions>,
        physics_residency: Option<ai_game_runtime::native_execution::PhysicsResidencySource>,
        activity: Option<ai_game_runtime::native_execution::ActivitySource>,
        audio: Option<ai_game_runtime::native_execution::AudioSource>,
        animation: Option<ai_game_runtime::native_execution::AnimationClockSource>,
        physics_prefabs: Option<PhysicsPrefabSource>,
        navigation: Option<ai_game_runtime::native_execution::NavigationSource>,
        physics: Option<PhysicsSource>,
        #[serde(default)]
        component_observation: ai_game_world::native_components::ComponentDeltaSelection,
        engine_write_policy: Option<EngineWritePolicy>,
        persistence: Option<PersistenceMode>,
        spatial: Option<SpatialMode>,
        #[serde(default)]
        observe_timing: bool,
        #[serde(default)]
        observe_system_cost: bool,
        #[serde(default)]
        observe_sdk_access: bool,
        #[serde(default)]
        observe_sdk_spatial: bool,
        object_states: Option<
            std::collections::BTreeMap<String, ai_game_world::native_object_graph::ObjectState>,
        >,
        input_actions: InputDeclarations,
        project_revision: String,
        registry: Value,
        objects: Vec<String>,
        components: Vec<(ComponentKey, ComponentData)>,
        modules: Vec<NativeModule>,
        systems: Vec<System>,
        seed: u32,
    },
    #[serde(rename = "restore")]
    Restore {
        #[serde(default, deserialize_with = "TickWatchdog::present")]
        tick_watchdog: Option<TickWatchdog>,
        #[serde(default, deserialize_with="present_game_pause")]
        game_pause: Option<ai_game_runtime::native_execution::game_pause::Source>,
        game_flow: Option<ai_game_runtime::native_execution::game_flow::Definition>,
        scene_composition: Option<ai_game_runtime::scene::SceneSource>,
        behaviors: Option<ai_game_runtime::behavior::BehaviorSource>,
        persistence_regions: Option<ai_game_runtime::native_execution::PersistenceRegions>,
        physics_residency: Option<ai_game_runtime::native_execution::PhysicsResidencySource>,
        activity: Option<ai_game_runtime::native_execution::ActivitySource>,
        audio: Option<ai_game_runtime::native_execution::AudioSource>,
        animation: Option<ai_game_runtime::native_execution::AnimationClockSource>,
        physics: Option<PhysicsSource>,
        #[serde(default)]
        component_observation: ai_game_world::native_components::ComponentDeltaSelection,
        engine_write_policy: Option<EngineWritePolicy>,
        persistence: Option<PersistenceMode>,
        spatial: Option<SpatialMode>,
        #[serde(default)]
        observe_timing: bool,
        #[serde(default)]
        observe_system_cost: bool,
        #[serde(default)]
        observe_sdk_access: bool,
        #[serde(default)]
        observe_sdk_spatial: bool,
        #[serde(default)]
        object_state_model: bool,
        input_actions: InputDeclarations,
        project_revision: String,
        expected_session: Option<String>,
        expected_revision: Option<String>,
        registry: Value,
        checkpoint: NativeCheckpoint,
        modules: Vec<NativeModule>,
        systems: Vec<System>,
    },
    #[serde(rename = "advance")]
    Advance { request: AdvanceRequest, schedule: Option<String> },
    #[serde(rename = "advance_controller")]
    AdvanceController { request: ai_game_runtime::native_session::AdvanceControllerRequest, delivery: Option<PoseDelivery>, schedule: Option<String> },
    #[serde(rename = "host_schedule")]
    HostSchedule { version: String, session: String, revision: String, action: session_schedule::Action },
    #[serde(rename = "checkpoint")]
    Checkpoint { session: String, revision: String },
    #[serde(rename = "observe_components")]
    ObserveComponents {
        request: ai_game_runtime::native_session::ComponentObservationRequest,
    },
    #[serde(rename = "observe_objects")]
    ObserveObjects {
        request: ai_game_runtime::native_session::ObjectObservationRequest,
    },
    #[serde(rename = "observe_animation_poses")]
    ObserveAnimationPoses {
        request: ai_game_runtime::native_session::AnimationPoseObservationRequest,
        delivery: Option<PoseDelivery>,
    },
    #[serde(rename = "close")]
    Close { session: String, revision: String },
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    protocol: String,
    command: Command,
}
#[derive(Debug)]
enum ProcessReply {
    Value(Value),
    Advance(std::rc::Rc<ai_game_runtime::native_session::AdvanceReceipt>),
    AdvanceController(AdvanceControllerReply),
    Pose(ai_game_runtime::native_session::AnimationPoseObservation),
    DeflatePose(ai_game_runtime::native_session::DeflateAnimationPoseObservation),
    LayoutDeflatePose(ai_game_runtime::native_session::LayoutDeflateAnimationPoseObservation),
}
impl Serialize for ProcessReply {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Value(value) => value.serialize(serializer),
            Self::Advance(value) => value.as_ref().serialize(serializer),
            Self::AdvanceController(value) => value.serialize(serializer),
            Self::Pose(value) => value.serialize(serializer),
            Self::DeflatePose(value) => value.serialize(serializer),
            Self::LayoutDeflatePose(value) => value.serialize(serializer),
        }
    }
}
#[derive(Debug, Serialize)]
struct AdvanceControllerReply {
    version: &'static str,
    #[serde(serialize_with = "serialize_advance_receipt")]
    advance: std::rc::Rc<ai_game_runtime::native_session::AdvanceReceipt>,
    actors: Option<Vec<ai_game_core::execution::AnimationPoseRequest>>,
    pose: Option<EncodedPose>,
    presentation_failure: Option<ExecutionError>,
}
#[derive(Debug, Serialize)]
#[serde(untagged)]
enum EncodedPose {
    Full(ai_game_runtime::native_session::DeflateAnimationPoseObservation),
    Layout(ai_game_runtime::native_session::LayoutDeflateAnimationPoseObservation),
    Binary(ai_game_runtime::native_session::LayoutBinaryAnimationPoseObservation),
}
fn serialize_advance_receipt<S: Serializer>(value: &std::rc::Rc<ai_game_runtime::native_session::AdvanceReceipt>, serializer: S) -> Result<S::Ok, S::Error> {
    value.as_ref().serialize(serializer)
}
#[derive(Serialize)]
struct SuccessResponse<'a> {
    ok: bool,
    result: &'a ProcessReply,
}
struct Connection {
    schedule: session_schedule::SessionSchedule,
    input_actions: InputDeclarations,
    session: Option<NativeSession<ComponentSchemas>>,
    identity: Option<(String, String)>,
    pose_trace_remaining: usize,
    compound_trace_remaining: usize,
    compound_trace_after_tick: u64,
}
#[allow(clippy::needless_pass_by_value)] // Accept owned I/O/VM errors and static messages uniformly.
fn error(code: &'static str, detail: impl ToString) -> ExecutionError {
    ExecutionError {
        code,
        detail: detail.to_string(),
        system: None,
        source: None,
    }
}
impl Connection {
    fn advance_controller_result(&mut self, request: ai_game_runtime::native_session::AdvanceControllerRequest, delivery: Option<PoseDelivery>) -> Result<AdvanceControllerReply, ExecutionError> {
        let trace = self.compound_trace_remaining > 0 && request.advance.expected_tick >= self.compound_trace_after_tick;
        if trace { self.compound_trace_remaining -= 1; }
        let handler_started = trace.then(std::time::Instant::now);
        native_input_schema::validate_frames(&self.input_actions, &request.advance.inputs)?;
        let advance_started = trace.then(std::time::Instant::now);
        let receipt = self.session.as_mut().ok_or_else(|| error("SDK_SESSION_CLOSED", "no active session"))?.advance_controller(request)?;
        let advance_pose_wall_ms = advance_started.map(|t| t.elapsed().as_secs_f64()*1000.0);
        let mut result = AdvanceControllerReply {version: "native-advance-controller/1", advance: receipt.advance, actors: receipt.actors, pose: None, presentation_failure: receipt.presentation_failure};
        let mut encode_wall_ms = None;
        if let Some(pose) = receipt.pose {
            let encode_started = trace.then(std::time::Instant::now);
            let encoded = match delivery {
                Some(PoseDelivery::LayoutBinaryF64) => ai_game_runtime::native_session::encode_layout_binary_animation_pose(&pose).map(EncodedPose::Binary),
                Some(PoseDelivery::LayoutDeflateF64) => ai_game_runtime::native_session::encode_layout_deflate_animation_pose(&pose).map(EncodedPose::Layout),
                None | Some(PoseDelivery::DeflateF64) => ai_game_runtime::native_session::encode_deflate_animation_pose(&pose).map(EncodedPose::Full),
            };
            match encoded {
                Ok(encoded) => result.pose = Some(encoded),
                Err(reason) => {result.actors = None; result.presentation_failure = Some(error("SDK_POSE_DELIVERY_INVALID", reason));}
            }
            encode_wall_ms = encode_started.map(|t| t.elapsed().as_secs_f64()*1000.0);
        }
        if let Some(started) = handler_started {
            let handler_wall_ms = started.elapsed().as_secs_f64()*1000.0;
            let step_wall_ms = result.advance.timing.as_ref().map(|t| t.records.iter().map(|r|r.elapsed_ms).sum::<f64>());
            eprintln!("{}",json!({"version":"native-compound-cost-trace/1","phase":"compound","sequence":result.advance.sequence,"tick":result.advance.next_tick,
                "committed_ticks":result.advance.ticks.len(),"handler_wall_ms":handler_wall_ms,"advance_pose_wall_ms":advance_pose_wall_ms,
                "step_wall_ms":step_wall_ms,"encode_wall_ms":encode_wall_ms,"presentation_failed":result.presentation_failure.is_some(),"gameplay_failed":result.advance.failure.is_some()}));
        }
        Ok(result)
    }
    fn advance_result(&mut self, request: AdvanceRequest) -> Result<std::rc::Rc<ai_game_runtime::native_session::AdvanceReceipt>, ExecutionError> {
        native_input_schema::validate_frames(&self.input_actions, &request.inputs)?;
        self.session.as_mut().ok_or_else(|| error("SDK_SESSION_CLOSED", "no active session"))?.advance(request)
    }
    fn pose_result(&mut self, request: ai_game_runtime::native_session::AnimationPoseObservationRequest) -> Result<ai_game_runtime::native_session::AnimationPoseObservation, ExecutionError> {
        let trace = self.pose_trace_remaining > 0;
        if trace { self.pose_trace_remaining -= 1; }
        let session = self.session.as_ref().ok_or_else(|| error("SDK_SESSION_CLOSED", "no active session"))?;
        let started = trace.then(std::time::Instant::now);
        let poses = session.observe_animation_poses(&request)?;
        if let Some(started) = started {
            let sample_ms = started.elapsed().as_secs_f64()*1000.0;
            let started = std::time::Instant::now();
            // Explicit diagnostic oracle; default typed delivery does no Value work.
            serde_json::to_value(&poses).map_err(|e| error("SDK_RESPONSE_INVALID", e))?;
            eprintln!("{}",json!({"version":"native-pose-cost-trace/1","phase":"sample-and-value","tick":request.expected_tick,"sample_wall_ms":sample_ms,"value_wall_ms":started.elapsed().as_secs_f64()*1000.0,"value_materialization":"DIAGNOSTIC_ORACLE_ONLY"}));
        }
        Ok(poses)
    }
    fn execute_typed(&mut self, request: Request) -> Result<ProcessReply, ExecutionError> {
        if request.protocol != PROTOCOL { return Err(error("SDK_PROTOCOL_INVALID", "unsupported protocol")); }
        let timed = match &request.command {
            Command::Advance { request, schedule: Some(version) } => Some((version, request)),
            Command::AdvanceController { request, schedule: Some(version), .. } => Some((version, &request.advance)),
            _ => None,
        };
        if let Some((version, advance)) = timed {
            if version != session_schedule::VERSION { return Err(error("HOST_SCHEDULE_VERSION", "unsupported schedule")); }
            self.session.as_ref().ok_or_else(|| error("SDK_SESSION_CLOSED", "no active session"))?
                .validate_scheduled_advance(advance)?;
            self.schedule.admit().map_err(|code| error(code, self.schedule.debt()))?;
        }
        let scheduled = timed.is_some();
        let result = match request.command {
            Command::Advance { request, .. } => self.advance_result(request).map(ProcessReply::Advance),
            Command::AdvanceController { request, delivery, .. } => self.advance_controller_result(request, delivery).map(ProcessReply::AdvanceController),
            Command::ObserveAnimationPoses { request, delivery } => {
                let pose = self.pose_result(request)?;
                match delivery {
                    Some(PoseDelivery::LayoutBinaryF64) => Err(error("SDK_POSE_DELIVERY_INVALID", "binary delivery requires advance_controller")),
                    None => Ok(ProcessReply::Pose(pose)),
                    Some(PoseDelivery::DeflateF64) => ai_game_runtime::native_session::encode_deflate_animation_pose(&pose)
                        .map(ProcessReply::DeflatePose).map_err(|e| error("SDK_POSE_DELIVERY_INVALID", e)),
                    Some(PoseDelivery::LayoutDeflateF64) => ai_game_runtime::native_session::encode_layout_deflate_animation_pose(&pose)
                        .map(ProcessReply::LayoutDeflatePose).map_err(|e| error("SDK_POSE_DELIVERY_INVALID", e)),
                }
            },
            command => self.execute(Request { protocol: request.protocol, command }).map(ProcessReply::Value),
        };
        if scheduled {
            let (executed, failed) = match &result {
                Ok(ProcessReply::Advance(receipt)) => (!receipt.ticks.is_empty(), receipt.failure.is_some()),
                Ok(ProcessReply::AdvanceController(receipt)) => (!receipt.advance.ticks.is_empty(), receipt.advance.failure.is_some() || receipt.presentation_failure.is_some()),
                _ => (false, true),
            };
            self.schedule.complete(executed, failed).map_err(|code| error(code, code))?;
        }
        result
    }
    fn install(
        &mut self,
        execution: NativeExecution<ComponentSchemas>,
        input_actions: InputDeclarations,
        observe_timing: bool,
        observe_system_cost: bool,
        observe_sdk_access: bool,
        observe_sdk_spatial: bool,
    ) -> Result<Value, ExecutionError> {
        let mut nonce = [0u8; 16];
        getrandom::fill(&mut nonce).map_err(|e| error("SDK_SESSION_ID_ERROR", e))?;
        let id = format!("session:{:032x}", u128::from_be_bytes(nonce));
        let revision = execution.revision().to_owned();
        let mut result = json!({"session":id,"revision":revision,"tick":execution.tick(),"module_compilations":execution.work().module_compilations});
        if let Some(transforms) = execution.transforms2d_snapshot() {
            result["object_metadata"] = serde_json::to_value(execution.object_metadata_snapshot())
                .map_err(|e| error("SDK_RESPONSE_INVALID", e))?;
            result["transforms2d"] =
                serde_json::to_value(transforms).map_err(|e| error("SDK_RESPONSE_INVALID", e))?;
        }
        if let Some(transforms) = execution.transforms3d_snapshot() {
            result["transforms3d"] =
                serde_json::to_value(transforms).map_err(|e| error("SDK_RESPONSE_INVALID", e))?;
        }
        if let Some(mode) = execution.component_delta_selection().marker() {
            result["component_observation"] = json!(mode);
        }
        let session = NativeSession::new(id.clone(), execution)?
            .with_timing(observe_timing)
            .with_system_cost(observe_system_cost)
            .with_sdk_access_work(observe_sdk_access)
            .with_sdk_spatial_work(observe_sdk_spatial);
        self.session = Some(session);
        self.identity = Some((id, revision));
        self.input_actions = input_actions;
        Ok(result)
    }
    fn check(&self, session: &str, revision: &str) -> Result<(), ExecutionError> {
        if self
            .identity
            .as_ref()
            .is_some_and(|(id, rev)| id == session && rev == revision)
        {
            Ok(())
        } else {
            Err(error(
                "SDK_SESSION_IDENTITY_CONFLICT",
                "closed or stale session",
            ))
        }
    }
    fn checkpoint(&self, session: &str, revision: &str) -> Result<Value, ExecutionError> {
        self.check(session, revision)?;
        serde_json::to_value(
            self.session
                .as_ref()
                .expect("checked identity")
                .checkpoint()?,
        )
        .map_err(|e| error("SDK_RESPONSE_INVALID", e))
    }
    fn execute(&mut self, request: Request) -> Result<Value, ExecutionError> {
        if request.protocol != PROTOCOL {
            return Err(error("SDK_PROTOCOL_INVALID", "unsupported protocol"));
        }
        match request.command {
            Command::OpenDebugWorld{..}|Command::CaptureDebugWorld{..}=>Err(error("SCRIPT_DEBUG_UNSELECTED","World debugging requires its explicit process contract.")),
            Command::OpenDebugProgress { .. } => Err(error("SCRIPT_DEBUG_UNSELECTED", "Progress candidates require the explicit source-debug process.")),
            Command::CheckpointPhysics {
                session,
                revision,
                persistence_inputs,
            } => {
                self.check(&session, &revision)?;
                let mut snapshot = self
                    .session
                    .as_ref()
                    .expect("checked identity")
                    .physics_checkpoint()?;
                snapshot.project_persistence_outcomes(persistence_inputs)?;
                let transfer = snapshot.to_transfer()?;
                serde_json::to_value(transfer).map_err(|e| error("SDK_RESPONSE_INVALID", e))
            }
            Command::RestorePhysics {
                expected_session,
                expected_revision,
                program,
                checkpoint,
                component_observation,
                observe_timing,
                observe_system_cost,
                observe_sdk_access,
                observe_sdk_spatial,
                cancel_pending_persistence,
                include_projection,
            } => {
                match (&self.identity, expected_session, expected_revision) {
                    (None, None, None) => {}
                    (Some(_), Some(id), Some(revision)) => self.check(&id, &revision)?,
                    _ => {
                        return Err(error(
                            "SDK_SESSION_IDENTITY_CONFLICT",
                            "Restore target differs",
                        ));
                    }
                }
                let inputs = program.input_actions.clone();
                let checkpoint = checkpoint.read()?;
                let checkpoint = if cancel_pending_persistence {
                    checkpoint.cancel_pending_persistence_on_restore()
                } else {
                    checkpoint
                };
                let candidate =
                    program.restore_untrusted_physics(checkpoint, Duration::from_secs(1))?;
                let projection = include_projection.then(|| candidate.checkpoint());
                let projection = projection
                    .map(serde_json::to_value)
                    .transpose()
                    .map_err(|e| error("SDK_RESPONSE_INVALID", e))?;
                let mut reply = self.install(
                    candidate.with_component_delta_selection(component_observation),
                    inputs,
                    observe_timing,
                    observe_system_cost,
                    observe_sdk_access,
                    observe_sdk_spatial,
                )?;
                if let Some(projection) = projection {
                    reply["checkpoint"] = projection;
                }
                Ok(reply)
            }

            Command::ReplaceScene {
                expected_session,
                expected_revision,
                request_id,
                program,
                component_observation,
                observe_timing,
                observe_system_cost,
                observe_sdk_access,
                observe_sdk_spatial,
            } => {
                self.check(&expected_session, &expected_revision)?;
                let pending = self
                    .session
                    .as_ref()
                    .expect("checked session")
                    .pending_persistence_requests()?;
                if !pending.iter().any(|r| {
                    r.id == request_id
                        && r.operation
                            == ai_game_runtime::native_execution::PersistenceOperation::Scene
                }) {
                    return Err(error(
                        "SDK_SCENE_REQUEST_UNKNOWN",
                        "No committed scene request",
                    ));
                }
                let inputs = program.input_actions.clone();
                // Build and validate the target fully before replacing the old world.
                let mut execution = program.open(Duration::from_secs(1))?;
                if let Some(transfer)=pending.iter().find(|r|r.id==request_id).and_then(|r|r.game_flow.as_ref()) {
                    execution.install_game_flow_transfer(transfer)?;
                }
                self.install(
                    execution.with_component_delta_selection(component_observation),
                    inputs,
                    observe_timing,
                    observe_system_cost,
                    observe_sdk_access,
                    observe_sdk_spatial,
                )
            }
            Command::Open {
                tick_watchdog,
                game_pause,
                game_flow,
                scene_composition,
                behaviors,
                persistence_regions,
                physics_residency,
                activity,
                audio,
                animation,
                physics_prefabs,
                navigation,
                physics,
                component_observation,
                engine_write_policy,
                persistence,
                spatial,
                observe_timing,
                observe_system_cost,
                observe_sdk_access,
                observe_sdk_spatial,
                object_states,
                input_actions,
                project_revision,
                registry: document,
                objects,
                components,
                modules,
                systems,
                seed,
            } => {
                if self.session.is_some() {
                    return Err(error(
                        "SDK_SESSION_EXISTS",
                        "close before opening another session",
                    ));
                }
                let execution = NativeProgram {
                    tick_watchdog,
                    game_pause,
                game_flow,
                    scene_composition,
                behaviors,
                persistence_regions,
                physics_residency,
                activity,
                    op: "open".into(),
                    audio,
                    animation,
                    physics,
                    physics_prefabs,
                    navigation,
                    engine_write_policy,
                    persistence,
                    spatial,
                    object_states,
                    input_actions: input_actions.clone(),
                    project_revision,
                    registry: document,
                    objects,
                    components,
                    modules,
                    systems,
                    seed,
                }
                .open(Duration::from_secs(1))?;
                self.install(
                    execution.with_component_delta_selection(component_observation),
                    input_actions,
                    observe_timing,
                    observe_system_cost,
                    observe_sdk_access,
                    observe_sdk_spatial,
                )
            }
            Command::Restore {
                tick_watchdog,
                game_pause,
                game_flow,
                scene_composition,
                behaviors,
                persistence_regions,
                physics_residency,
                activity,
                audio,
                animation,
                physics,
                component_observation,
                engine_write_policy,
                persistence,
                spatial,
                observe_timing,
                observe_system_cost,
                observe_sdk_access,
                observe_sdk_spatial,
                object_state_model,
                input_actions,
                project_revision,
                expected_session,
                expected_revision,
                registry: document,
                checkpoint,
                modules,
                systems,
            } => {
                match (&self.identity, expected_session, expected_revision) {
                    (None, None, None) => {}
                    (Some(_), Some(id), Some(revision)) => self.check(&id, &revision)?,
                    _ => {
                        return Err(error(
                            "SDK_SESSION_IDENTITY_CONFLICT",
                            "restore target differs",
                        ));
                    }
                }
                validate_physics_restore(physics.as_ref())?;
                native_input_schema::validate_checkpoint(&input_actions, &checkpoint)?;
                validate_persistence_model(persistence, &checkpoint)?;
                if spatial.map_or(matches!(checkpoint.version, 5..=8), |mode| {
                    checkpoint.version != mode.checkpoint_version()
                }) {
                    return Err(error(
                        "SDK_SPATIAL_MODEL_CONFLICT",
                        "Checkpoint spatial model differs from source",
                    ));
                }
                if checkpoint.object_metadata.is_some() != object_state_model {
                    return Err(error(
                        "SDK_OBJECT_MODEL_CONFLICT",
                        "Checkpoint object model differs from source",
                    ));
                }
                if game_flow.as_ref()!=checkpoint.state.persistence.as_ref().and_then(|p|p.game_flow.as_ref()).map(|f|&f.definition){return Err(error("SDK_GAME_FLOW_SOURCE_CONFLICT","Saved game-flow definition differs from source"));}
                if game_pause.as_ref()!=checkpoint.state.game_pause.as_ref().map(|s|&s.source){return Err(error("SDK_GAME_PAUSE_SOURCE_CONFLICT","Saved pause source differs"));}
                let execution = if game_pause.is_some() || game_flow.is_some() || scene_composition.is_some() || behaviors.is_some() || animation.is_some() || audio.is_some() || activity.is_some() || physics_residency.is_some() || persistence_regions.is_some() {
                    NativeProgram {
                        tick_watchdog,
                        game_pause,
                game_flow,
                        scene_composition,
                behaviors,
                persistence_regions,
                physics_residency,
                activity,
                        op: "open".into(),
                        audio,
                        animation,
                        physics: None,
                        physics_prefabs: None,
                        navigation: None,
                        engine_write_policy,
                        persistence,
                        spatial,
                        object_states: object_state_model.then(Default::default),
                        input_actions: input_actions.clone(),
                        project_revision,
                        registry: document,
                        objects: Vec::new(),
                        components: Vec::new(),
                        modules,
                        systems,
                        seed: 0,
                    }
                    .restore(checkpoint, Duration::from_secs(1))?
                } else {
                    let owned = engine_policy(engine_write_policy)?;
                    let execution = NativeExecution::open_checkpoint_with_engine_policy(
                        checkpoint,
                        registry(&document, &project_revision, &input_actions)?,
                        modules,
                        systems.into_iter().map(Into::into).collect(),
                        tick_watchdog.map_or(Duration::from_secs(1), TickWatchdog::duration),
                        owned.components,
                        owned.component_types,
                    )?;
                    execution
                };
                self.install(
                    execution.with_component_delta_selection(component_observation),
                    input_actions,
                    observe_timing,
                    observe_system_cost,
                    observe_sdk_access,
                    observe_sdk_spatial,
                )
            }
            Command::HostSchedule { version, session, revision, action } => {
                if version != session_schedule::VERSION { return Err(error("HOST_SCHEDULE_VERSION", "unsupported schedule")); }
                self.check(&session, &revision)?;
                self.schedule.control(action).map_err(|code| error(code, self.schedule.debt()))?;
                Ok(json!({"version":session_schedule::VERSION,"session":session,"revision":revision,"status":"ack"}))
            }
            Command::Advance { request, schedule } => {
                if schedule.is_some() { return Err(error("HOST_SCHEDULE_TYPED_REQUIRED", "scheduled advance requires typed delivery")); }
                serde_json::to_value(self.advance_result(request)?.as_ref())
                    .map_err(|e| error("SDK_RESPONSE_INVALID", e))
            }
            Command::AdvanceController { request, delivery, schedule } => {
                if schedule.is_some() { return Err(error("HOST_SCHEDULE_TYPED_REQUIRED", "scheduled advance requires typed delivery")); }
                serde_json::to_value(self.advance_controller_result(request, delivery)?).map_err(|e| error("SDK_RESPONSE_INVALID", e))
            },
            Command::Checkpoint { session, revision } => self.checkpoint(&session, &revision),
            Command::ObserveComponents { request } => {
                let session = self
                    .session
                    .as_ref()
                    .ok_or_else(|| error("SDK_SESSION_CLOSED", "no active session"))?;
                serde_json::to_value(session.observe_components(&request)?)
                    .map_err(|e| error("SDK_RESPONSE_INVALID", e))
            }
            Command::ObserveObjects { request } => {
                let session = self
                    .session
                    .as_ref()
                    .ok_or_else(|| error("SDK_SESSION_CLOSED", "no active session"))?;
                serde_json::to_value(session.observe_objects(&request)?)
                    .map_err(|e| error("SDK_RESPONSE_INVALID", e))
            }
            Command::ObserveAnimationPoses { request, delivery } => {
                let pose = self.pose_result(request)?;
                match delivery {
                    Some(PoseDelivery::LayoutBinaryF64) => Err(error("SDK_POSE_DELIVERY_INVALID", "binary delivery requires advance_controller")),
                    None => serde_json::to_value(pose).map_err(|e| error("SDK_RESPONSE_INVALID", e)),
                    Some(PoseDelivery::DeflateF64) => serde_json::to_value(ai_game_runtime::native_session::encode_deflate_animation_pose(&pose)
                        .map_err(|e| error("SDK_POSE_DELIVERY_INVALID", e))?).map_err(|e| error("SDK_RESPONSE_INVALID", e)),
                    Some(PoseDelivery::LayoutDeflateF64) => serde_json::to_value(ai_game_runtime::native_session::encode_layout_deflate_animation_pose(&pose)
                        .map_err(|e| error("SDK_POSE_DELIVERY_INVALID", e))?).map_err(|e| error("SDK_RESPONSE_INVALID", e)),
                }
            }
            Command::Close { session, revision } => {
                self.check(&session, &revision)?;
                self.session = None;
                self.identity = None;
                self.input_actions.clear();
                Ok(json!({"closed":true,"session":session}))
            }
        }
    }
}

fn read_frame(input: &mut impl BufRead, limit: u64) -> io::Result<Vec<u8>> {
    let mut frame = Vec::new();
    input.take(limit + 1).read_until(b'\n', &mut frame)?;
    Ok(frame)
}

const REPLY_BUFFER_BYTES: usize = 64 * 1024;
const MAX_REPLY_BYTES: usize = 256 * 1024 * 1024;
const RETAINED_REPLY_BYTES: usize = 4 * 1024 * 1024;
struct ReplyFrame { bytes: Vec<u8> }
impl ReplyFrame {
    fn encode(&mut self, response: &impl Serialize) -> Result<(), ExecutionError> {
        self.bytes.clear();
        serde_json::to_writer(self, response).map_err(|e| error("SDK_RESPONSE_INVALID", e))
    }
    fn release(&mut self) {
        self.bytes.clear();
        if self.bytes.capacity() > RETAINED_REPLY_BYTES { self.bytes = Vec::new(); }
    }
}
impl Write for ReplyFrame {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let required = self.bytes.len().checked_add(bytes.len()).filter(|n| *n<=MAX_REPLY_BYTES).ok_or_else(|| io::Error::other("Native response exceeds256MiB frame limit"))?;
        if required > self.bytes.capacity() {
            let capacity = required.max(self.bytes.capacity().max(REPLY_BUFFER_BYTES).saturating_mul(2).min(MAX_REPLY_BYTES));
            self.bytes.try_reserve_exact(capacity-self.bytes.len()).map_err(io::Error::other)?;
        }
        self.bytes.extend_from_slice(bytes); Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}
fn write_reply_result(output: &mut io::BufWriter<impl Write>, frame: &mut ReplyFrame, result: Result<ProcessReply,ExecutionError>) -> io::Result<()> {
    write_reply_result_with_cost(output, frame, result, false).map(|_| ())
}
#[derive(Debug, Serialize)]
struct ReplyWriteCost {
    frame_prepare_wall_ms: f64,
    pipe_flush_wall_ms: f64,
    frame_release_wall_ms: f64,
    stdout_bytes: usize,
    response_ok: bool,
}
fn write_reply_result_with_cost(output: &mut io::BufWriter<impl Write>, frame: &mut ReplyFrame, result: Result<ProcessReply,ExecutionError>, observe: bool) -> io::Result<Option<ReplyWriteCost>> {
    write_reply_mode(output, frame, result, observe, false)
}
fn write_reply_mode(output: &mut io::BufWriter<impl Write>, frame: &mut ReplyFrame, mut result: Result<ProcessReply,ExecutionError>, observe: bool, binary: bool) -> io::Result<Option<ReplyWriteCost>> {
    let prepare_started = observe.then(std::time::Instant::now);
    let mut body = match &mut result {
        Ok(ProcessReply::AdvanceController(AdvanceControllerReply {pose:Some(EncodedPose::Binary(pose)), ..})) if binary => pose.take_values(),
        _ => Vec::new(),
    };
    let encoded = result.and_then(|result| {
        frame.encode(&SuccessResponse {ok:true,result:&result})?;
        if binary && (body.len()>963072 || frame.bytes.len()+body.len()+12>MAX_REPLY_BYTES) {
            return Err(error("SDK_RESPONSE_INVALID","binary response exceeds frame budget"));
        }
        Ok(())
    });
    let response_ok = encoded.is_ok();
    if let Err(e) = encoded { body.clear(); frame.encode(&json!({"ok":false,"error":e})).map_err(|e|io::Error::other(e.detail))?; }
    let frame_prepare_wall_ms = prepare_started.map(|t|t.elapsed().as_secs_f64()*1000.0);
    let stdout_bytes = frame.bytes.len() + if binary {12+body.len()} else {1};
    let write_started = observe.then(std::time::Instant::now);
    // Both bounded payloads are complete before the first byte reaches stdout.
    // Partial writes/flush failures terminate the connection; no retry occurs.
    if binary {
        output.write_all(b"NBF1")?;
        output.write_all(&(frame.bytes.len() as u32).to_le_bytes())?;
        output.write_all(&(body.len() as u32).to_le_bytes())?;
    }
    output.write_all(&frame.bytes)?;
    if binary { output.write_all(&body)?; } else { output.write_all(b"\n")?; }
    output.flush()?;
    let pipe_flush_wall_ms = write_started.map(|t|t.elapsed().as_secs_f64()*1000.0);
    let release_started = observe.then(std::time::Instant::now);
    frame.release();
    Ok(release_started.map(|t| ReplyWriteCost {frame_prepare_wall_ms:frame_prepare_wall_ms.expect("observed"),
        pipe_flush_wall_ms:pipe_flush_wall_ms.expect("observed"),frame_release_wall_ms:t.elapsed().as_secs_f64()*1000.0,stdout_bytes,response_ok}))
}

#[cfg(test)]
fn write_response(output: &mut io::BufWriter<impl Write>, response: &Value) -> io::Result<()> {
    serde_json::to_writer(&mut *output, response)?;
    output.write_all(b"\n")?;
    // The client waits for a complete line before submitting the next request.
    output.flush()
}

fn compound_trace_after_tick(args: &[String]) -> io::Result<u64> {
    let enabled = args.iter().any(|arg| arg == "--trace-compound-cost");
    let mut selected = None;
    for arg in args {
        if arg == "--trace-compound-after-tick" {
            return Err(io::Error::other("COMPOUND_TRACE_ARGUMENTS"));
        }
        if let Some(value) = arg.strip_prefix("--trace-compound-after-tick=") {
            let parsed = value.parse::<u64>().ok();
            if !enabled || selected.is_some() || parsed.is_none_or(|n| n > 1_000_000 || n.to_string() != value) {
                return Err(io::Error::other("COMPOUND_TRACE_ARGUMENTS"));
            }
            selected = parsed;
        }
    }
    Ok(selected.unwrap_or(0))
}

fn main() -> io::Result<()> {
    if std::env::args().nth(1).as_deref()==Some("--script-debug") {
        if std::env::args().len()!=2{return Err(io::Error::other("SCRIPT_DEBUG_ARGUMENTS"));}
        return script_debug_port::serve();
    }
    if std::env::args().any(|arg| arg=="--headless-profile") {
        if std::env::args().len()!=2 {return Err(io::Error::other("HEADLESS_ARGUMENTS"));}
        println!("{}",json!({"version":"headless-runtime/1","runtime":"ai-game-runtime","engineVersion":env!("CARGO_PKG_VERSION"),"protocol":PROTOCOL,"os":std::env::consts::OS,"arch":std::env::consts::ARCH,"deviceOwners":[],"qualification":"FUNCTIONAL_EVIDENCE_REQUIRED","determinism":"source + protocol + project + seed + inputs + tick + solver + architecture/floating-point contract"}));
        return Ok(());
    }
    // An explicit ordinary headless entry, using the exact same resident protocol
    // and Runtime below. No renderer, window or audio driver is linked here.
    if std::env::args().any(|arg| arg=="--headless") &&
        (std::env::args().nth(1).as_deref()!=Some("--headless") || std::env::args().len()!=2) {
        return Err(io::Error::other("HEADLESS_ARGUMENTS"));
    }
    if std::env::args().nth(1).as_deref() == Some("--run-loop") {
        if std::env::args().len() != 2 { return Err(io::Error::other("RUN_ARGUMENTS")); }
        return run_loop::serve();
    }
    if std::env::args().nth(1).as_deref() == Some("--host-schedule") {
        if std::env::args().len() != 2 { return Err(io::Error::other("HOST_SCHEDULE_ARGUMENTS")); }
        return host_schedule_port::serve();
    }
    let trace_pose = std::env::args().any(|arg| arg == "--trace-pose-cost");
    let trace_compound = std::env::args().any(|arg| arg == "--trace-compound-cost");
    let compound_after_tick = compound_trace_after_tick(&std::env::args().skip(1).collect::<Vec<_>>())?;
    let mut compound_write_remaining = if trace_compound {64} else {0};
    let mut write_trace_remaining = if trace_pose {64} else {0};
    let mut input = io::stdin().lock();
    let mut output = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES, io::stdout().lock());
    let mut reply_frame = ReplyFrame { bytes: Vec::with_capacity(REPLY_BUFFER_BYTES) };
    let mut connection = Connection {
        schedule: Default::default(),
        input_actions: InputDeclarations::new(),
        session: None,
        identity: None,
        pose_trace_remaining: if trace_pose {64} else {0},
        compound_trace_remaining: if trace_compound {64} else {0},
        compound_trace_after_tick: compound_after_tick,
    };
    loop {
        // Taking a bounded reader prevents unbounded allocation before parsing.
        let frame = read_frame(&mut input, 268_435_456)?;
        let count = frame.len();
        if count == 0 {
            break;
        }
        let mut pose_reply = false;
        let mut binary_reply = false;
        let result = if count > 268_435_456 {
            Err(error(
                "SDK_FRAME_LIMIT",
                "input frame exceeds 256MiB; connection closing",
            ))
        } else {
            serde_json::from_slice::<Request>(&frame)
                .map_err(|e| error("SDK_REQUEST_INVALID", e))
                .and_then(|r| {
                    binary_reply = matches!(&r.command, Command::AdvanceController {delivery:Some(PoseDelivery::LayoutBinaryF64), ..});
                    pose_reply = trace_pose && matches!(&r.command, Command::ObserveAnimationPoses { .. });
                    connection.execute_typed(r)
                })
        };
        let write_started = (pose_reply && write_trace_remaining > 0).then(std::time::Instant::now);
        let compound_identity = if compound_write_remaining > 0 {
            match &result { Ok(ProcessReply::AdvanceController(r)) if r.advance.next_tick > compound_after_tick => Some((r.advance.sequence,r.advance.next_tick)), _ => None }
        } else { None };
        if let Some((sequence,tick)) = compound_identity {
            let cost = write_reply_mode(&mut output, &mut reply_frame, result, true, binary_reply)?.expect("observed");
            compound_write_remaining -= 1;
            eprintln!("{}",json!({"version":"native-compound-cost-trace/1","phase":"frame","sequence":sequence,"tick":tick,"cost":cost}));
        } else if binary_reply {
            write_reply_mode(&mut output, &mut reply_frame, result, false, true)?;
        } else { write_reply_result(&mut output, &mut reply_frame, result)?; }
        if let Some(started) = write_started {
            write_trace_remaining -= 1;
            eprintln!("{}",json!({"version":"native-pose-cost-trace/1","phase":"response-write","write_wall_ms":started.elapsed().as_secs_f64()*1000.0,"encoding":"DIRECT_TYPED_ATOMIC_FRAME"}));
        }
        if count > 268_435_456 {
            break;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn binary_reply_frame_counts_bytes_and_preserves_error_atomicity_and_io_failures() {
        for failure in [false,true] {
            let result = if failure {Err(error("SDK_REQUEST_INVALID","fixture"))}
                else {Ok(ProcessReply::Value(json!({"version":"native-advance-controller/1","pose":null})))};
            let mut output = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES,Counted::default());
            let mut frame = ReplyFrame {bytes:Vec::new()};
            let cost = write_reply_mode(&mut output,&mut frame,result,true,true).unwrap().unwrap();
            let bytes = &output.get_ref().bytes;
            assert_eq!(&bytes[..4],b"NBF1");
            assert_eq!(u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize,bytes.len()-12);
            assert_eq!(&bytes[8..12],&[0,0,0,0]);
            let json: Value = serde_json::from_slice(&bytes[12..]).unwrap();
            assert_eq!(json["ok"],!failure);
            assert_eq!(cost.stdout_bytes,bytes.len());
            assert!(frame.bytes.is_empty());
        }
        for (fail_write,fail_flush) in [(true,false),(false,true)] {
            let mut output = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES,Counted {fail_write,fail_flush,..Default::default()});
            assert!(write_reply_mode(&mut output,&mut ReplyFrame {bytes:Vec::new()},Err(error("FAIL","fixture")),false,true).is_err());
        }
    }
    #[test]
    fn compound_trace_window_arguments_are_canonical_bounded_and_opt_in() {
        let parse = |args: &[&str]| compound_trace_after_tick(&args.iter().map(|s|s.to_string()).collect::<Vec<_>>());
        assert_eq!(parse(&[]).unwrap(),0);
        assert_eq!(parse(&["--trace-compound-cost"]).unwrap(),0);
        for value in ["0","100","1000000"] {
            assert_eq!(parse(&["--trace-compound-cost",&format!("--trace-compound-after-tick={value}")]).unwrap(),value.parse::<u64>().unwrap());
        }
        for value in ["","-1","+1","01","1.5","1000001","18446744073709551616"] {
            assert!(parse(&["--trace-compound-cost",&format!("--trace-compound-after-tick={value}")]).is_err());
        }
        assert!(parse(&["--trace-compound-after-tick=100"]).is_err());
        assert!(parse(&["--trace-compound-cost","--trace-compound-after-tick"]).is_err());
        assert!(parse(&["--trace-compound-cost","--trace-compound-after-tick=0","--trace-compound-after-tick=0"]).is_err());
    }
    #[test]
    fn compound_cost_observation_preserves_atomic_bytes_release_and_io_failure() {
        for failure in [false, true] {
            let response = || if failure { Err(error("SDK_REQUEST_INVALID", "fixture")) }
                else { Ok(ProcessReply::Value(json!({"values":[-0.0,0.125,true,null],"text":"中立\\\"\n🧪"}))) };
            let mut plain = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES, Counted::default());
            let mut observed = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES, Counted::default());
            let mut frame = ReplyFrame {bytes:Vec::with_capacity(RETAINED_REPLY_BYTES+1)};
            write_reply_result(&mut plain, &mut frame, response()).unwrap();
            let cost = write_reply_result_with_cost(&mut observed, &mut frame, response(), true).unwrap().unwrap();
            assert_eq!(plain.get_ref().bytes, observed.get_ref().bytes);
            assert_eq!(plain.get_ref().flushes, observed.get_ref().flushes);
            assert_eq!(cost.stdout_bytes, observed.get_ref().bytes.len());
            assert_eq!(cost.response_ok, !failure);
            assert!([cost.frame_prepare_wall_ms,cost.pipe_flush_wall_ms,cost.frame_release_wall_ms].iter().all(|v|v.is_finite()&&*v>=0.0));
            assert!(frame.bytes.is_empty() && frame.bytes.capacity()<=RETAINED_REPLY_BYTES);
        }
        for (fail_write,fail_flush) in [(true,false),(false,true)] {
            let mut output = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES, Counted {fail_write,fail_flush,..Default::default()});
            assert!(write_reply_result_with_cost(&mut output,&mut ReplyFrame {bytes:Vec::new()},Ok(ProcessReply::Value(json!({"ok":true}))),true).is_err());
        }
    }
    #[test]
    fn typed_advance_shared_validation_retry_and_atomic_wire_metadata_failure() {
        let mut connection = Connection {schedule:Default::default(),input_actions:Default::default(),session:None,identity:None,pose_trace_remaining:0,compound_trace_remaining:0,compound_trace_after_tick:0};
        let opened=connection.execute(serde_json::from_value(json!({"protocol":PROTOCOL,"command":{"op":"open","input_actions":{},"project_revision":"a".repeat(64),"registry":{"schemaVersion":"2.0.0-alpha.1","components":[]},"objects":[],"components":[],"modules":[],"systems":[],"seed":0}})).unwrap()).unwrap();
        let request=json!({"protocol":PROTOCOL,"command":{"op":"advance","request":{"protocol":PROTOCOL,"session":opened["session"],"revision":opened["revision"],"sequence":0,"expected_tick":0,"ticks":1,"inputs":[[]]}}});
        let reply=connection.execute_typed(serde_json::from_value(request.clone()).unwrap()).unwrap();
        let original=connection.execute(serde_json::from_value(request.clone()).unwrap()).unwrap();
        let mut frame=ReplyFrame {bytes:Vec::new()};frame.encode(&SuccessResponse {ok:true,result:&reply}).unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&frame.bytes).unwrap(),json!({"ok":true,"result":original}));
        let mut invalid=reply;
        if let ProcessReply::Advance(receipt)=&mut invalid {
            std::rc::Rc::make_mut(receipt).ticks[0].world.components.push((ComponentKey {object:"fixture:object".into(),component:"instance:state".into()},Some(json!({"n":-0.0}))));
        } else {panic!("Typed advance result missing");}
        let mut writer=io::BufWriter::with_capacity(REPLY_BUFFER_BYTES,Counted::default());
        write_reply_result(&mut writer,&mut frame,Ok(invalid)).unwrap();
        let output:Value=serde_json::from_slice(&writer.get_ref().bytes).unwrap();assert_eq!(output["ok"],false);assert_eq!(output["error"]["code"],"SDK_RESPONSE_INVALID");assert!(output.get("result").is_none());assert!(frame.bytes.is_empty());
        assert_eq!(connection.execute(serde_json::from_value(request).unwrap()).unwrap(),original,"Encoding failure must not mutate session-owned committed receipt");
        for protocol in ["native-session/5","foreign"] {
            let request=json!({"protocol":protocol,"command":{"op":"close","session":"x","revision":"x"}});
            assert_eq!(connection.execute_typed(serde_json::from_value(request.clone()).unwrap()).unwrap_err().code,connection.execute(serde_json::from_value(request).unwrap()).unwrap_err().code);
        }
    }
    #[test]
    fn typed_pose_all_fields_semantic_ids_signed_zero_and_unicode_match_value_oracle() {
        use ai_game_core::execution::{AnimationLocalPose,AnimationPoseSnapshot,AnimationDeformation};
        let mut matrix=[0.0;16];for i in [0,5,10,15] {matrix[i]=1.0;}matrix[12]=-0.0;
        let pose=ai_game_runtime::native_session::AnimationPoseObservation {version:"native-animation-pose-observation/1",session:"session:中立🧪".into(),revision:"a".repeat(64),tick:135,actors:vec![AnimationPoseSnapshot {
            version:"native-animation-pose-snapshot/2".into(),instance:"animation-instance:actor".into(),source_hash:"b".repeat(64),committed_tick:135,
            poses:std::collections::BTreeMap::from([("bone:joint".into(),AnimationLocalPose {translation:[-0.0,0.125,1e-9],rotation:[0.0,0.0,0.0,1.0],scale:[1.0;3]})]),
            bone_worlds:std::collections::BTreeMap::from([("bone:joint".into(),matrix)]),node_worlds:std::collections::BTreeMap::from([("node:mesh".into(),matrix)]),socket_id:"socket:hand".into(),socket_world:matrix,
            deformation:Some(AnimationDeformation {constraint_hash:"c".repeat(64),morph_hash:"d".repeat(64),morph_base_hash:"e".repeat(64),morph_weights:std::collections::BTreeMap::from([("morph:lift".into(),-0.0)])})
        }]};
        let expected=json!({"ok":true,"result":serde_json::to_value(&pose).unwrap()});
        let mut frame=ReplyFrame {bytes:Vec::new()};frame.encode(&SuccessResponse {ok:true,result:&ProcessReply::Pose(pose)}).unwrap();
        let text=std::str::from_utf8(&frame.bytes).unwrap();assert!(text.contains("-0.0"));assert!(text.contains("中立🧪"));
        let actual:Value=serde_json::from_slice(&frame.bytes).unwrap();assert_eq!(actual,expected);assert_eq!(actual["result"]["actors"][0]["socketWorld"][12].as_f64().unwrap().to_bits(),(-0.0_f64).to_bits());
    }
    #[test]
    fn typed_reply_flush_failure_write_failure_and_large_capacity_release() {
        for (fail_write,fail_flush) in [(true,false),(false,true)] {
            let mut writer=io::BufWriter::with_capacity(REPLY_BUFFER_BYTES,Counted {fail_write,fail_flush,..Default::default()});
            let mut frame=ReplyFrame {bytes:Vec::new()};assert!(write_reply_result(&mut writer,&mut frame,Ok(ProcessReply::Value(json!({"value":1})))).is_err());
        }
        let mut frame=ReplyFrame {bytes:Vec::with_capacity(RETAINED_REPLY_BYTES+1)};frame.write_all(b"private").unwrap();frame.release();assert_eq!(frame.bytes.capacity(),0);
        let mut writer=io::BufWriter::with_capacity(REPLY_BUFFER_BYTES,Counted::default());
        for n in 0..3 {write_reply_result(&mut writer,&mut frame,Ok(ProcessReply::Value(json!({"n":n,"text":"中立\\\"\n🧪","values":[-0.0,0.125,true,null]})))).unwrap();assert!(frame.bytes.is_empty());assert!(frame.bytes.capacity()<=RETAINED_REPLY_BYTES);}
        assert_eq!(writer.get_ref().flushes.len(),3);assert_eq!(writer.get_ref().bytes.iter().filter(|b|**b==b'\n').count(),3);
    }
    #[test]
    fn restore_cannot_enable_undeclared_persistence_capability() {
        let mut connection = Connection {
        schedule: Default::default(),
            input_actions: Default::default(),
            session: None,
            identity: None,
            pose_trace_remaining: 0,
            compound_trace_remaining: 0,
            compound_trace_after_tick: 0,
        };
        let schema = json!({"schemaVersion":"2.0.0-alpha.1","components":[]});
        let opened = connection.execute(serde_json::from_value(json!({"protocol":PROTOCOL,"command":{
            "op":"open","input_actions":{},"project_revision":"a".repeat(64),"registry":schema,
            "objects":[],"components":[],"modules":[],"systems":[],"seed":0
        }})).unwrap()).unwrap();
        let session = opened["session"].as_str().unwrap();
        let revision = opened["revision"].as_str().unwrap();
        let before = connection.checkpoint(session, revision).unwrap();
        let mut injected = before.clone();
        injected["state"]["persistence"] =
            serde_json::to_value(ai_game_runtime::native_execution::PersistenceSnapshot::default())
                .unwrap();
        let result = connection.execute(serde_json::from_value(json!({"protocol":PROTOCOL,"command":{
            "op":"restore","input_actions":{},"project_revision":"a".repeat(64),"registry":schema,
            "checkpoint":injected,"modules":[],"systems":[],"expected_session":session,"expected_revision":revision
        }})).unwrap());
        assert_eq!(result.unwrap_err().code, "SDK_PERSISTENCE_UNAVAILABLE");
        assert_eq!(connection.checkpoint(session, revision).unwrap(), before);
    }
    #[test]
    fn source_selected_mailbox_process_round_trip() {
        let source = json!({"op":"open","persistence":"native-persistence-mailbox/1","input_actions":{},
            "project_revision":"a".repeat(64),"registry":{"schemaVersion":"2.0.0-alpha.1","components":[]},
            "objects":[],"components":[],"seed":0,
            "modules":[{"id":"fixture:module","source":"scripts/main.ts","code":"exports.run={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({id:ctx.requestSave('campaign')});else if(ctx.tick===1){const r=ctx.takePersistenceResult(ctx.getState().id);if(r?.outcome.status!=='saved')throw Error('missing result');ctx.setState(r);}else if(ctx.takePersistenceResult('save:0')!==null)throw Error('duplicate result');}};"}],
            "systems":[{"id":"fixture:run","module":"fixture:module","export":"run","writable":[],"object_namespace":null}]
        });
        let mut connection = Connection {
        schedule: Default::default(),
            input_actions: Default::default(),
            session: None,
            identity: None,
            pose_trace_remaining: 0,
            compound_trace_remaining: 0,
            compound_trace_after_tick: 0,
        };
        let execute = |connection: &mut Connection, command: Value| {
            connection.execute(
                serde_json::from_value(json!({"protocol":PROTOCOL,"command":command})).unwrap(),
            )
        };
        let opened = execute(&mut connection, source.clone()).unwrap();
        let mut embedded =
            serde_json::from_value::<ai_game_runtime::admission::NativeProgram>(
                source.clone(),
            )
            .unwrap()
            .open(Duration::from_secs(1))
            .unwrap();
        assert_eq!(opened["revision"], embedded.revision());
        let advance = |sequence: u64, tick: u64, count: u8, outcomes: Value| {
            json!({"op":"advance","request":{
                "protocol":PROTOCOL,"session":opened["session"],"revision":opened["revision"],
                "sequence":sequence,"expected_tick":tick,"ticks":count,"inputs":vec![Vec::<Value>::new();usize::from(count)],"persistence_inputs":outcomes
            }})
        };
        let first = execute(&mut connection, advance(0, 0, 1, json!([]))).unwrap();
        assert_eq!(
            first["ticks"][0]["state"]["persistence"]["requests"][0]["id"],
            "save:0"
        );
        embedded.step(0).unwrap();
        let old_id = opened["session"].as_str().unwrap();
        let revision = opened["revision"].as_str().unwrap();
        let saved = connection.checkpoint(old_id, revision).unwrap();
        assert_eq!(saved, serde_json::to_value(embedded.checkpoint()).unwrap());
        let unknown = advance(
            1,
            1,
            2,
            json!([{"id":"save:99","outcome":{"status":"saved","tick":1}}]),
        );
        assert_eq!(
            execute(&mut connection, unknown).unwrap_err().code,
            "SDK_PERSISTENCE_REQUEST_UNKNOWN"
        );
        assert_eq!(connection.checkpoint(old_id, revision).unwrap(), saved);
        let completed = advance(
            1,
            1,
            2,
            json!([{"id":"save:0","outcome":{"status":"saved","tick":1}}]),
        );
        let receipt = execute(&mut connection, completed.clone()).unwrap();
        assert_eq!(receipt["next_tick"], 3);
        assert_eq!(receipt["failure"], Value::Null);
        assert_eq!(
            receipt["ticks"][0]["state"]["persistence_inputs"][0]["id"],
            "save:0"
        );
        assert!(
            receipt["ticks"][1]["state"]
                .get("persistence_inputs")
                .is_none()
        );
        assert_eq!(
            execute(&mut connection, completed.clone()).unwrap(),
            receipt
        );
        let mut conflict = completed;
        conflict["request"]["persistence_inputs"][0]["outcome"] =
            json!({"status":"failed","code":"SAVE_IO_FAILED"});
        assert_eq!(
            execute(&mut connection, conflict).unwrap_err().code,
            "SDK_REQUEST_CONFLICT"
        );
        let after = connection.checkpoint(old_id, revision).unwrap();
        let restore = json!({"op":"restore","persistence":"native-persistence-mailbox/1","expected_session":old_id,"expected_revision":revision,
            "input_actions":source["input_actions"],"project_revision":source["project_revision"],"registry":source["registry"],
            "modules":source["modules"],"systems":source["systems"],"checkpoint":saved});
        let mut undeclared = restore.clone();
        undeclared.as_object_mut().unwrap().remove("persistence");
        assert_eq!(
            execute(&mut connection, undeclared).unwrap_err().code,
            "SDK_PERSISTENCE_UNAVAILABLE"
        );
        assert_eq!(connection.checkpoint(old_id, revision).unwrap(), after);
        let restored = execute(&mut connection, restore).unwrap();
        assert_ne!(restored["session"], opened["session"]);
        assert_eq!(
            connection
                .checkpoint(restored["session"].as_str().unwrap(), revision)
                .unwrap(),
            saved
        );
        assert_eq!(
            execute(
                &mut connection,
                advance(
                    0,
                    1,
                    1,
                    json!([{"id":"save:0","outcome":{"status":"saved","tick":1}}])
                )
            )
            .unwrap_err()
            .code,
            "SDK_SESSION_IDENTITY_CONFLICT"
        );
        let mut resumed = advance(
            0,
            1,
            2,
            json!([{"id":"save:0","outcome":{"status":"saved","tick":1}}]),
        );
        resumed["request"]["session"] = restored["session"].clone();
        assert_eq!(execute(&mut connection, resumed).unwrap()["next_tick"], 3);
        assert_eq!(
            connection
                .checkpoint(restored["session"].as_str().unwrap(), revision)
                .unwrap(),
            after
        );
    }
    #[derive(Default)]
    struct Counted {
        bytes: Vec<u8>,
        writes: usize,
        flushes: Vec<usize>,
        fail_write: bool,
        fail_flush: bool,
    }
    impl Write for Counted {
        fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
            if self.fail_write {
                return Err(io::Error::other("write rejected"));
            }
            self.writes += 1;
            self.bytes.extend_from_slice(bytes);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> io::Result<()> {
            if self.fail_flush {
                return Err(io::Error::other("flush rejected"));
            }
            self.flushes.push(self.bytes.len());
            Ok(())
        }
    }
    #[test]
    fn reply_buffer_preserves_bytes_and_flushes_each_frame() {
        let response = json!({"ok":true,"result":{"components":(0..512).map(|i|json!([format!("fixture:object-{i}"),{"value":i,"label":"中立\\\"\n🧪","values":[-0.0,0.125,true,null]}])).collect::<Vec<_>>()}});
        let error =
            json!({"ok":false,"error":{"code":"SDK_REQUEST_INVALID","detail":"invalid request"}});
        let mut writer = io::BufWriter::with_capacity(REPLY_BUFFER_BYTES, Counted::default());
        let mut expected = Vec::new();
        for frame in [&response, &error] {
            let bytes = serde_json::to_vec(frame).unwrap();
            expected.extend_from_slice(&bytes);
            expected.push(b'\n');
            write_response(&mut writer, frame).unwrap();
            assert_eq!(writer.get_ref().bytes, expected);
            assert_eq!(writer.get_ref().flushes.last(), Some(&expected.len()));
            assert!(writer.buffer().is_empty());
        }
        assert_eq!(writer.capacity(), REPLY_BUFFER_BYTES);
        assert_eq!(writer.get_ref().flushes.len(), 2);
        assert!(writer.get_ref().writes <= expected.len().div_ceil(REPLY_BUFFER_BYTES) + 1);
    }
    #[test]
    fn reply_buffer_propagates_write_and_flush_errors() {
        for fail_write in [true, false] {
            let mut writer = io::BufWriter::with_capacity(
                REPLY_BUFFER_BYTES,
                Counted {
                    fail_write,
                    fail_flush: !fail_write,
                    ..Default::default()
                },
            );
            let error = write_response(&mut writer, &json!({"ok":true,"result":null})).unwrap_err();
            assert!(error.to_string().contains(if fail_write {
                "write rejected"
            } else {
                "flush rejected"
            }));
        }
    }
    #[test]
    fn frames_are_bounded_and_separated() {
        let mut input = std::io::Cursor::new(b"first\nsecond\n");
        assert_eq!(super::read_frame(&mut input, 8).unwrap(), b"first\n");
        assert_eq!(super::read_frame(&mut input, 3).unwrap(), b"seco");
        assert_eq!(input.position(), 10);
    }
}

fn present_game_pause<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<ai_game_runtime::native_execution::game_pause::Source>,D::Error>{<ai_game_runtime::native_execution::game_pause::Source as serde::Deserialize>::deserialize(d).map(Some)}
