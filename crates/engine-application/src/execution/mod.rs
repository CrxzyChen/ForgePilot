//! Session/application composition. Visual state and preparation belong to visual.

use crate::execution_error::diagnostic;
use ai_game_runtime::{execution::{AdvancePhase, WorldRuntime}, persistence::RestorePoint};
use serde_json::{Value, json};
mod network;


pub struct ExecutionOwner<C: ai_game_storage::Context> {
    network_definition: Option<ai_game_core::network::Definition>,
    network: Option<crate::network::Owner>,
    context: std::marker::PhantomData<fn() -> C>,
    pub visual: ai_game_presentation::projection::Projection,
    #[cfg(not(any(test, feature = "inspection")))]
    source: ai_game_presentation::read_model::ReadModel,
    #[cfg(any(test, feature = "inspection"))]
    pub source: ai_game_presentation::read_model::ReadModel,
    pub ui: ai_game_presentation::ui::projection::Projection,
    pub audio: ai_game_presentation::audio::projection::AudioProjection,
    admitted: crate::source::AdmittedSource,
    #[cfg(not(feature = "inspection"))]
    source_scene_key: Option<String>,
    #[cfg(feature = "inspection")]
    pub source_scene_key: Option<String>,
    persistence_receipts: ai_game_storage::Receipts,
    #[cfg(not(any(test, feature = "inspection")))]
    session: WorldRuntime,
    #[cfg(any(test, feature = "inspection"))]
    pub session: WorldRuntime,
    #[cfg(not(feature = "inspection"))]
    scene_id: String,
    #[cfg(feature = "inspection")]
    pub scene_id: String,
}
#[doc(hidden)]
pub fn visual_version(session: &WorldRuntime) -> ai_game_presentation::projection::Version<'_> {
    ai_game_presentation::projection::Version {
        session: session.id(),
        revision: session.revision(),
        tick: session.tick(),
    }
}
impl<C: ai_game_storage::Context> ExecutionOwner<C> {
    pub fn source(&self) -> &ai_game_presentation::read_model::ReadModel {
        &self.source
    }
    pub fn runtime(&self) -> &WorldRuntime {
        &self.session
    }
    /// Split only immutable runtime/source observations from mutable output ports.
    /// The borrow cannot replace the runtime, apply a source delta, or outlive it.
    pub fn output_ports(&mut self) -> crate::output::ProjectionPorts<'_> {
        crate::output::ProjectionPorts {
            source: &self.source,
            runtime: &self.session,
            visual: &mut self.visual,
            audio: &mut self.audio,
        }
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn from_checkpoint_for_test(
        value: &Value,
        scene: &Value,
        checkpoint: Option<ai_game_runtime::native_execution::NativeCheckpoint>,
    ) -> Result<Self, String> {
        Self::open_checkpoint(value, scene, checkpoint)
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn admitted_for_test(&self) -> &crate::source::AdmittedSource {
        &self.admitted
    }
    #[cfg(any(test, feature = "inspection"))]
    pub fn source_scene_key_for_test(&self) -> Option<&str> {
        self.source_scene_key.as_deref()
    }
    pub fn take_input_rejections(&mut self) -> Vec<ai_game_runtime::input::InputRejection> {
        self.session.take_input_rejections()
    }
    pub fn game_clock(&self) -> Option<ai_game_runtime::native_execution::game_pause::Clock> {
        self.session.game_clock()
    }
    pub fn open(value: &Value, scene: &Value) -> Result<Self, String> {
        Self::open_checkpoint(value, scene, None)
    }
    pub fn open_with_capabilities(value: &Value, scene: &Value, profile: std::sync::Arc<crate::capabilities::Installed>) -> Result<Self, String> {
        Self::open_prepared(crate::source::prepare_admitted(crate::source::admit_source_with_capabilities(
            value, scene, None, None, Some(profile),
        )?)?, None)
    }
    pub fn capability_admission(&self) -> Option<&ai_game_core::capabilities::Admission> {
        self.admitted.capability_admission()
    }
    fn open_checkpoint(
        value: &Value,
        scene: &Value,
        checkpoint: Option<ai_game_runtime::native_execution::NativeCheckpoint>,
    ) -> Result<Self, String> {
        Self::open_saved(value, scene, checkpoint.map(RestorePoint::Components))
    }
    fn open_saved(
        value: &Value,
        scene: &Value,
        checkpoint: Option<RestorePoint>,
    ) -> Result<Self, String> {
        Self::open_prepared(
            crate::source::prepare_open(value, scene)?,
            checkpoint,
        )
    }
    pub fn open_prepared(
        prepared: crate::source::PreparedSource,
        checkpoint: Option<RestorePoint>,
    ) -> Result<Self, String> {
        Self::open_prepared_from_session(prepared, checkpoint, None)
    }
    pub fn open_prepared_from_session(
        prepared: crate::source::PreparedSource,
        checkpoint: Option<RestorePoint>,
        source: Option<&Self>,
    ) -> Result<Self, String> {
        let crate::source::PreparedSource {
            admitted,
            program,
            version: _,
            resources,
            controller,
            selected_render,
            scene_id,
            metadata,
            mixed,
        } = prepared;
        let value = admitted.value();
        let scene = admitted.scene();
        let network_definition=crate::network::admit(value)?;
        if network_definition.is_some() && checkpoint.is_some(){return Err("NETWORK_ONLINE_PERSISTENCE".into());}
        let source = source.filter(|source| admitted.same_owner(&source.admitted));
        let tick_timeout = admitted.tick_timeout();
        let mut session = match (source, checkpoint, program) {
            (Some(source), Some(RestorePoint::Physics(saved)), _) => {
                source.session.restore_physics_observed(
                    saved,
                    tick_timeout,
                    crate::observation::restore::mark,
                )
            }
            (_, checkpoint, Some(program)) => WorldRuntime::open_observed(
                program,
                checkpoint,
                tick_timeout,
                crate::observation::restore::mark,
            ),
            _ => return Err("NATIVE_PLAYER_RESTORE_SOURCE_REQUIRED".into()),
        }
        .map_err(diagnostic)?;
        crate::observation::restore::mark("runtime-session-remainder");
        if crate::observation::restore::active() {
            let details = match session.restore_source_work() {
                Ok(work) => json!({"status":"observed","work":work}),
                Err(error) => json!({"status":"unavailable","code":error.code}),
            };
            crate::observation::restore::source_details(details);
            crate::observation::restore::mark("restore-source-retention-observation");
        }
        session.bind_ui(value.get("ui")).map_err(diagnostic)?;
        crate::observation::restore::mark("runtime-ui-bindings");
        let observed = session.observe_output_world();
        crate::observation::restore::mark("runtime-world-snapshot-capture");
        // Cold projection starts from the validated execution world, including
        // explicit source precision conversion. Do not keep pre-conversion poses.
        let space3d = scene.get("space").and_then(Value::as_str) == Some("3d");
        let mut source =
            ai_game_presentation::read_model::ReadModel::from_observation_profiled(observed, metadata, space3d || mixed, crate::observation::restore::mark)?;
        source.game_pause = session.game_clock().map(|clock| (session.tick(), clock));
        crate::observation::restore::mark("runtime-world-observation");
        let mut visual = ai_game_presentation::projection::Projection::new(
            &source,
            resources,
            controller,
            selected_render,
            space3d,
            mixed,
            scene_id.clone(),
        )?;
        if source.game_pause.is_some() {
            visual.install_game_pause_animation(value.pointer("/program/animation"))?;
            visual.install_animation_domains(value.pointer("/program/game_pause"))?;
        }
        let mut result = Self {
            network_definition,
            network: None,
            context: std::marker::PhantomData,
            visual,

            ui: ai_game_presentation::ui::projection::Projection::open(&admitted.active_source().0, &source)?,
            audio: ai_game_presentation::audio::projection::AudioProjection::open(admitted.value(), &source)?,
            admitted,
            source_scene_key: None,
            persistence_receipts: Default::default(),
            source,
            session,
            scene_id,
        };
        crate::observation::restore::mark("output-projection-creation");
        result
            .visual
            .initialize(&result.source, visual_version(&result.session))?;
        crate::observation::restore::mark("output-visual-initialization");
        result.visual.prepare_controller(
            &result.source,
            &mut ai_game_presentation::observation::steps::StepTimings::default(),
            ai_game_presentation::projection::Mode::Immediate,
            |requests| {
                result
                    .session
                    .capture_animation_poses(requests)
                    .map_err(diagnostic)
            },
        )?;
        crate::observation::restore::mark("output-pose-preparation");
        Ok(result)
    }
    pub fn tick(&self) -> u64 {
        self.session.tick()
    }
    pub fn committed_revision(&self) -> &str {
        self.session.revision()
    }
    pub fn cancellation_handle(&self) -> ai_game_runtime::native_execution::ExecutionCancellation {
        self.session.cancellation_handle()
    }
    pub fn step(&mut self, inputs: &[Value]) -> Result<(), String> {
        self.step_profiled(
            inputs,
            &mut ai_game_presentation::observation::steps::StepTimings::default(),
        )
    }
    pub fn step_deferred(
        &mut self,
        inputs: &[Value],
        timings: &mut ai_game_presentation::observation::steps::StepTimings,
    ) -> Result<(), String> {
        self.step_with_mode(inputs, timings, ai_game_presentation::projection::Mode::CapturedPose)
    }
    pub fn step_prepared(
        &mut self,
        inputs: &[Value],
        timings: &mut ai_game_presentation::observation::steps::StepTimings,
        defer_pose: bool,
    ) -> Result<(), String> {
        self.source.ensure_ready()?;
        self.visual.ensure_ready()?;
        self.audio.ensure_ready()?;
        self.visual
            .begin_prepared(&self.source, visual_version(&self.session))?;
        self.step_with_mode(
            inputs,
            timings,
            ai_game_presentation::projection::Mode::Prepared {
                capture_pose: defer_pose,
            },
        )
    }
    pub fn step_profiled(
        &mut self,
        inputs: &[Value],
        timings: &mut ai_game_presentation::observation::steps::StepTimings,
    ) -> Result<(), String> {
        self.step_with_mode(inputs, timings, ai_game_presentation::projection::Mode::Immediate)
    }
    fn step_with_mode(
        &mut self,
        inputs: &[Value],
        timings: &mut ai_game_presentation::observation::steps::StepTimings,
        mode: ai_game_presentation::projection::Mode,
    ) -> Result<(), String> {
        use ai_game_presentation::observation::steps::StepPhase;
        self.source.ensure_ready()?;
        self.visual.ensure_ready()?;
        self.audio.ensure_ready()?;
        self.visual.ensure_mode(mode)?;
        if let Err(error)=self.pump_network(){let _=self.close_network();self.source.reject();return Err(error);}
        let committed = self
            .session
            .advance_observed(inputs, |phase| match phase {
                AdvancePhase::Input => timings.mark(StepPhase::Input, inputs.len()),
                AdvancePhase::Execution => timings.mark(StepPhase::Runtime, 1),
                AdvancePhase::Runtime(phase) => timings.runtime_checkpoint(phase),
            })
            .map_err(diagnostic);
        let committed=match committed {Ok(value)=>value,Err(error)=>{let _=self.close_network();return Err(error);}};
        let changed_components = committed.world.components.len();
        let ui_dirty = self.ui.invalidated(&committed);
        let audio_dirty = self.audio.invalidated(&committed);
        let visual_dirty = self.visual.invalidated(&committed, &self.source);
        self.source.apply(committed)?;
        timings.mark(StepPhase::Delta, changed_components);
        // Domain implementations own their invalidation, derived state and output.
        // This coordinator only preserves the admitted execution/commit ordering.
        let outputs = (|| {
            self.visual.apply(
                &self.source,
                visual_version(&self.session),
                visual_dirty,
                mode,
                timings,
            )?;
            self.audio.apply(&self.source, &audio_dirty)?;
            self.ui.apply(&self.source, &ui_dirty);
            timings.mark(StepPhase::Presentation, 1);
            self.visual
                .prepare_controller(&self.source, timings, mode, |requests| {
                    self.session
                        .capture_animation_poses(requests)
                        .map_err(diagnostic)
                })
        })();
        if outputs.is_err() {
            self.source.reject();
            let _=self.close_network();
        }
        outputs?;
        if let Err(error)=self.submit_network(){let _=self.close_network();self.source.reject();return Err(error);}
        Ok(())
    }
}

mod receipts;
mod observation;
mod save;
mod dispatch;
mod install;
