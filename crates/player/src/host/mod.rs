//! Window interaction and application lifecycle. Domain execution stays behind owned ports.
use crate::render_output;
use crate::audio;
use crate::commit_ledger;
use crate::commit_profile;
use crate::complete_frame_profile;
use crate::game_host_profile;
use crate::commit_identity;
use crate::native_display_schedule;
use crate::native_game_host;
use crate::native_gpu_candidate_deadline;
use crate::native_host_observation;
use crate::execution_host;
use crate::native_projection_refresh;
mod application_ports;
mod window_input;
#[cfg(any(target_os="android",target_os="ios"))]
mod mobile;
mod devices;
use crate::ui_context;
use ai_game_application::output;
use crate::package::PlayerPackage;
use crate::render_service_owner;
use crate::render_timeline;
use crate::scheduling_probe;
use crate::persistence;
use crate::projection;
use crate::window_input_probe;
use ai_game_platform_api::{
    input::{ElementState, KeyCode, MouseButton, PhysicalKey, WindowEvent},
    window::WindowRequest,
};
use ai_game_platform_drivers::window;
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};
use winit::{
    application::ApplicationHandler,
    dpi::PhysicalSize,
    event::WindowEvent as NativeWindowEvent,
    event_loop::{ActiveEventLoop, ControlFlow},
    window::{Window, WindowId},
};
pub(crate) struct GameHost {
    pub(crate) scene_entry: Option<ai_game_rendering::scene_entry::Admission>,
    #[cfg(any(target_os="android",target_os="ios"))]
    pub(crate) mobile: mobile::State,
    pub(crate) application: ai_game_application::session::GameSession<crate::dispatch_host::Control>,
    pub(crate) render_output: Option<render_output::Output>,
    pub(crate) render_input: render_output::Input,
    pub(crate) interaction: ai_game_interaction::actions::Actions,
    pub(crate) devices: ai_game_interaction::devices::Devices,
    pub(crate) touch_port: ai_game_platform_drivers::input::touch::Devices,
    pub(crate) semantic_replay: Option<(u64,u64,std::collections::VecDeque<ai_game_interaction::recording::Entry>)>,
    pub(crate) semantic_replay_revision: u64,
    pub(crate) render_owner: Option<render_service_owner::RenderOwner>,
    pub(crate) render_startup: Option<Instant>,
    pub(crate) render_proxy:
        Option<winit::event_loop::EventLoopProxy<scheduling_probe::ProbeEvent>>,
    pub(crate) render_frame_changed: bool,
    pub(crate) render_pending: bool,
    pub(crate) render_exit: bool,
    pub(crate) render_service_report: Option<Value>,
    pub(crate) render_ui_retired_entries: Option<usize>,
    pub(crate) render_deferred_admission: Duration,
    pub(crate) view: ai_game_presentation::views::View,
    pub(crate) native_ui_retirement: Option<Value>,
    pub(crate) package: PlayerPackage,
    pub(crate) asset_root: PathBuf,
    pub(crate) tick: u64,
    pub(crate) started: bool,
    pub(crate) window: Option<Arc<Window>>,
    pub(crate) managed_window: bool,
    pub(crate) exit_requested: bool,
    pub(crate) displays: window::ports::Displays,
    pub(crate) display: Option<ai_game_platform_api::window::Display>,
    pub(crate) text_sequence: u64,
    pub(crate) text_modifiers: [bool;3],
    pub(crate) last_tick: Instant,
    pub(crate) native_worker: Option<execution_host::SimulationRunner>,
    pub(crate) native_display_schedule: native_display_schedule::Schedule,
    pub(crate) native_game_host: Option<native_game_host::Endpoint>,
    pub(crate) native_host_observation: Option<native_host_observation::Observation>,
    pub(crate) native_input_replay: Option<crate::native_input_replay::Replay>,
    pub(crate) native_game_host_proxy:
        Option<winit::event_loop::EventLoopProxy<scheduling_probe::ProbeEvent>>,
    pub(crate) native_debug_controls: bool,
    pub(crate) window_input_probe: Option<Arc<window_input_probe::WindowInputProbe>>,
    pub(crate) gpu_profile_limit: Option<u32>,
    pub(crate) commit_ledger: Option<commit_ledger::Shared>,
    pub(crate) commit_profile_limit: Option<u64>,
    pub(crate) commit_profile_completed: bool,
    pub(crate) native_probe_inputs: bool,
    pub(crate) native_submitted_inputs: Vec<Value>,
    pub(crate) save_root: Option<PathBuf>,
    pub(crate) native_commit_identity: Option<ai_game_runtime::commit::CommitIdentity>,
    pub(crate) native_projection_recovery: Option<native_projection_refresh::Recovery>,
    pub(crate) native_projection_stats: native_projection_refresh::Stats,
    pub(crate) native_projection_fault_once: bool,
    pub(crate) audio: audio::Session,
    pub(crate) audio_input: audio::input_session::NativeSession,
    pub(crate) media:crate::media_session::Session,
    pub(crate) accessibility:crate::accessibility_host::State,
    pub(crate) cursor_position: [f64; 2],
    pub(crate) smoke_frames: Option<u32>,
    pub(crate) frames_presented: u32,
    pub(crate) window_occluded: bool,
    pub(crate) presentation_visible: bool,
    pub(crate) window_started_at: Instant,
    pub(crate) fatal_error: Option<String>,
    pub(crate) smoke_capture: Option<PathBuf>,
    pub(crate) smoke_tick: Option<u64>,
    pub(crate) smoke_step_timings: Vec<Value>,
    pub(crate) smoke_step_timings_truncated: bool,
    pub(crate) scheduling_probe: scheduling_probe::SchedulingProbe,
}

impl GameHost {
    pub(crate) fn finish_frame_profile(
        &mut self,
        started: Option<Instant>,
        outcome: complete_frame_profile::Outcome,
    ) {
        if let (Some(started), Some(profile)) = (
            started,
            self.render_output
                .as_mut()
                .and_then(|o| o.complete_frame_profile.as_mut()),
        ) {
            profile.record(started.elapsed(), self.tick, outcome);
        }
    }

    pub(crate) fn new(package: PlayerPackage, asset_root: PathBuf) -> Self {
        let interaction = ai_game_interaction::actions::Actions::new(
            package
                .input_actions
                .iter()
                .map(|a| (a.id.clone(), a.keys.clone()))
                .collect(),
            package
                .runtime
                .native
                .as_ref()
                .map(|p| p["program"]["input_actions"].clone()),
        );
        Self {
            #[cfg(any(target_os="android",target_os="ios"))]
            mobile: Default::default(),
            scene_entry: if cfg!(any(target_os = "android", target_os = "ios")) { None } else {
                package.scene_entry.clone().map(ai_game_rendering::scene_entry::Admission::new)
            },
            render_output: Some(Default::default()),
            render_input: Default::default(),
            interaction,
            devices: Default::default(),
            touch_port: Default::default(),
            semantic_replay: None,
            semantic_replay_revision: 0,
            render_owner: None,
            render_startup: None,
            render_proxy: None,
            application: Default::default(),
            render_frame_changed: true,
            render_pending: false,
            render_exit: false,
            render_service_report: None,
            render_ui_retired_entries: None,
            render_deferred_admission: Duration::ZERO,
            tick: 0,
            started: false,
            save_root: ai_game_storage::container::default_root::<crate::persistence::Context>(&package.project.id),
            package,
            asset_root,
            window: None,
            managed_window:false, exit_requested:false, displays:Default::default(), display:None,
            text_sequence:0, text_modifiers:[false;3],
            last_tick: Instant::now(),
            native_worker: None,
            view: ai_game_presentation::views::View::default(),
            native_ui_retirement: None,
            native_display_schedule: native_display_schedule::Schedule::default(),
            native_game_host: None,
            native_host_observation: None,
            native_input_replay: None,
            native_game_host_proxy: None,
            native_debug_controls: false,
            window_input_probe: None,
            gpu_profile_limit: None,
            commit_ledger: None,
            commit_profile_limit: None,
            commit_profile_completed: false,
            native_probe_inputs: false,
            native_submitted_inputs: Vec::new(),
            native_commit_identity: None,
            native_projection_recovery: None,
            native_projection_stats: native_projection_refresh::Stats::default(),
            native_projection_fault_once: false,
            audio: audio::Session::default(),
            audio_input: Default::default(),
            media:Default::default(),
            accessibility:Default::default(),
            cursor_position: [0.0, 0.0],
            smoke_frames: None,
            frames_presented: 0,
            window_occluded: false,
            presentation_visible: true,
            window_started_at: Instant::now(),
            fatal_error: None,
            smoke_capture: None,
            smoke_tick: None,
            smoke_step_timings: Vec::new(),
            smoke_step_timings_truncated: false,
            scheduling_probe: scheduling_probe::SchedulingProbe::default(),
        }
    }

    pub(crate) fn update_presentation_visibility(&mut self, visible: bool) {
        if self.presentation_visible == visible {
            return;
        }
        self.presentation_visible = visible;
        if let Some(owner) = &mut self.render_owner {
            if let Err(error) = owner.control(move |state| {
                state.visibility(visible);
                Ok(render_service_owner::Message::Control)
            }) {
                self.fatal_error = Some(error);
            }
            return;
        }
        if !visible {
            if let Some(profile) = self
                .render_output
                .as_mut()
                .and_then(|o| o.complete_frame_profile.as_mut())
            {
                profile.boundary("not-visible");
            }
            if let Some(output) = &mut self.render_output {
                output.server.release_presentation();
            }
        } else if let Some(window) = &self.window {
            window.request_redraw();
        }
    }

    pub(crate) fn refresh_presentation_visibility(&mut self) {
        let _phase = game_host_profile::scope("window.visibility");
        let visible = !self.application.lifecycle.blocked() && !self.window_occluded
            && self.window.as_ref().is_some_and(|window| {
                let size = window.inner_size();
                size.width > 0
                    && size.height > 0
                    && window.is_visible() != Some(false)
                    && window.is_minimized() != Some(true)
            });
        self.update_presentation_visibility(visible);
    }

    pub(crate) fn action_for_key(&self, key: &KeyCode) -> Option<String> {
        self.interaction.binding(key.binding()?)
    }
    pub(crate) fn input_boundary(&self) -> (u64, Option<&'static str>) {
        let blocked = if self.application.replacement.failure().is_some() {
            Some("SDK_SESSION_FAILED")
        } else if self.application.is_closed() || self.application.cancel_requested_at().is_some() {
            Some("NATIVE_WORKER_CLOSED")
        } else {
            None
        };
        (
            self.tick
                + u64::from(
                    self.native_worker
                        .as_ref()
                        .is_some_and(|w| w.tick_in_flight()),
                ),
            blocked,
        )
    }
    pub(crate) fn flush_focus_releases(&mut self) {
        let (tick, blocked) = self.input_boundary();
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        self.interaction.flush(
            tick,
            blocked,
            control
                .as_ref()
                .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
        );
    }
    pub(crate) fn release_player_focus(&mut self) {
        self.devices.cancel();
        self.semantic_replay=None;
        self.interaction.cancel_devices();
        self.sync_stick_visual();
        self.flush_focus_releases();
    }
    fn route_player_pointer_motion(&mut self, position: [f64; 2]) {
        let normalized = self
            .window
            .as_ref()
            .filter(|window| window.has_focus())
            .and_then(|window| {
                let size = window.inner_size();
                window::normalized_position(position, [size.width, size.height])
            });
        let Some(position) = normalized else {
            self.interaction.reset_pointer_motion();
            return;
        };
        let (tick, blocked) = self.input_boundary();
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        let accepted = self.interaction.pointer_motion(
            position,
            tick,
            blocked,
            control
                .as_ref()
                .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
        );
        if let Some(observation) = &mut self.native_host_observation {
            observation.input_event(self.tick, "pointer-motion", json!({"position":position,"accepted":accepted,"receipt":self.interaction.last_receipt}));
        }
    }
    pub(crate) fn release_player_key(&mut self, source: &str) {
        let (tick, blocked) = self.input_boundary();
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        self.interaction.release(
            source,
            tick,
            blocked,
            control
                .as_ref()
                .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
        );
    }
    pub(crate) fn release_player_pointer(&mut self) {
        self.release_player_key("Mouse0");
    }
    pub(crate) fn press_player_device(&mut self, source: &str, action: &str) {
        let (tick, blocked) = self.input_boundary();
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        let accepted = self.interaction.press(
            source,
            action,
            1.,
            tick,
            blocked,
            control
                .as_ref()
                .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
        );
        if let Some(probe) = &self.window_input_probe {
            probe.emit("input-decision",self.tick,json!({"action":action,"value":1.,"accepted":accepted,"receipt":self.interaction.last_receipt,"pending":self.interaction.pending.len()}));
        }
        if let Some(observation) = &mut self.native_host_observation {
            observation.input_event(self.tick,"input-decision",json!({"action":action,"value":1.,"accepted":accepted,"receipt":self.interaction.last_receipt}));
        }
    }
    pub(crate) fn enqueue_player_input_checked(&mut self, action: &str, value: f64) -> bool {
        let (tick, blocked) = self.input_boundary();
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        self.interaction.enqueue(
            action,
            value,
            tick,
            blocked,
            control
                .as_ref()
                .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
        )
    }
    pub(crate) fn enqueue_player_input(&mut self, action: &str, value: f64) -> bool {
        let accepted = self.enqueue_player_input_checked(action, value);
        if let Some(observation) = &mut self.native_host_observation {
            observation.input_event(
                self.tick,
                "input-decision",
                json!({"action":action,"value":value,
                "accepted":accepted,"receipt":self.interaction.last_receipt}),
            );
        }
        if let Some(probe) = &self.window_input_probe {
            probe.emit("input-decision", self.tick, json!({"action":action,"value":value,
                "accepted":accepted,"receipt":self.interaction.last_receipt,"pending":self.interaction.pending.len()}));
        }
        accepted
    }

    pub(crate) fn report_native_debug(&self, reason: &str) {
        if let Some(probe) = &self.window_input_probe {
            probe.emit(
                reason,
                self.tick,
                json!({"paused":self.application.schedule.paused(),"scheduleOverloaded":self.application.schedule.overloaded(),
                "control":self.application.control_receipt,"cancel":self.application.cancel_receipt}),
            );
        }
        if !self.native_debug_controls {
            return;
        }
        eprintln!(
            "{}",
            json!({"kind":"native-debug-observation/1","reason":reason,
            "tick":self.tick,"paused":self.application.schedule.paused(),"scheduleOverloaded":self.application.schedule.overloaded(),
            "hostDispatch":self.native_worker.as_ref().and_then(|w|w.scheduled_control()).map(|c|c.report()),
            "control":self.application.control_receipt,"cancel":self.application.cancel_receipt,
            "pendingInputs":self.interaction.pending.len(),"inputAudit":self.interaction.audit.report(),"audioFailure":self.audio.failure,"audioDevice":self.audio.device.as_ref().and_then(|audio|audio.observation()),
            "presentation":self.view.snapshot,"projectionRefresh":self.native_projection_stats,"persistence":self.application.persistence.receipts,"persistenceInputs":self.application.persistence.last_inputs})
        );
    }

    pub(crate) fn accept_native_audio(&mut self, packet: Value, resources: Option<Vec<Value>>) {
        let image_envelope = self.package.runtime.native.as_ref()
            .and_then(|source| source["version"].as_str())
            .is_some_and(ai_game_application::source::supports_image_resources);
        self.audio.apply(
            packet,
            resources,
            image_envelope,
            self.application.cancel_requested_at().is_some() || self.application.is_closed(),
            self.tick,
        );
    }
    pub(crate) fn sync_native_audio(&mut self) {
        let _phase = crate::game_host_profile::scope("audio.flush");
        self.audio.synchronize(
            self.tick,
            self.application.schedule.paused()
                || self.smoke_tick.is_some_and(|target| self.tick >= target),
            self.application.is_closed() || self.application.cancel_requested_at().is_some(),
        );
    }
    pub(crate) fn request_native_cancel(&mut self) -> Result<(), String> {
        self.accessibility.clear();
        if let Err(error)=self.media.retire("scene-exit",self.render_owner.as_mut(),self.render_output.as_mut()){self.fatal_error.get_or_insert(error);}
        if let Err(error)=self.audio_input.retire("scene-exit"){self.fatal_error.get_or_insert(error);}
        self.devices.cancel();self.semantic_replay=None;
        self.release_text_focus();
        self.interaction.terminate();
        if let Some(profile) = self
            .render_output
            .as_mut()
            .and_then(|o| o.complete_frame_profile.as_mut())
        {
            profile.boundary("cancelled");
        }
        let audio = &mut self.audio;
        let window = &self.window;
        let name = &self.package.project.name;
        if !self.application.cancel(self.native_worker.as_mut(), || {
            if let Some(audio) = &mut audio.device { audio.request_close(); }
        }, || {
            if let Some(window) = window {
                window.set_title(&format!("{} — Simulation cancelling", name));
            }
        }, self.tick, self.interaction.pending.len(), self.native_submitted_inputs.len())? {
            return Ok(());
        }
        self.cancel_native_persistence(false);
        self.cancel_startup_inputs();
        if self.render_startup.is_some()
            && let Some(owner) = &mut self.render_owner
        {
            owner.stop();
        }
        Ok(())
    }

    pub(crate) fn cancel_startup_inputs(&mut self) {
        if self.render_startup.is_none() || self.interaction.pending.is_empty() {
            return;
        }
        let inputs = std::mem::take(&mut self.interaction.pending);
        self.interaction.audit.cancelled(&inputs, self.tick);
        if let Some(receipt) = &mut self.application.cancel_receipt {
            receipt["startupCancelledInputs"] = json!(inputs);
        }
        self.interaction.clear_release_fence();
    }

    pub(crate) fn commit_native_frame(
        &mut self,
        frame: ai_game_presentation::frame::CommittedFrame,
    ) -> Result<(), String> {
        self.apply_native_frame(frame, None, false)
    }
    pub(crate) fn apply_native_frame(
        &mut self,
        mut frame: ai_game_presentation::frame::CommittedFrame,
        inputs: Option<Vec<Value>>,
        repairing: bool,
    ) -> Result<(), String> {
        let _phase = crate::game_host_profile::scope("commit.total");
        let _phase = game_host_profile::scope("commit.validation");
        if repairing {
            if self.native_projection_recovery.is_none() || self.application.is_closed() {
                return Err("NATIVE_REFRESH_NOT_REQUESTED".into());
            }
            commit_identity::validate_header(
                self.native_commit_identity
                    .as_ref()
                    .ok_or("NATIVE_COMMIT_INITIAL_REQUIRED")?,
                &frame.identity,
                frame.identity.tick,
                ai_game_runtime::commit::CommitKind::Tick,
                frame.audio.as_ref(),
            )?;
            commit_identity::validate_repair_projection(
                &frame.identity,
                frame.render_base.as_ref(),
                frame.projection(),
            )?;
        } else {
            self.validate_native_commit(
                &frame.identity,
                frame.identity.tick,
                ai_game_runtime::commit::CommitKind::Tick,
                frame.projection(),
                frame.render_base.as_ref(),
                frame.audio.as_ref(),
            )?;
        }
        if frame.identity.tick != self.tick + 1 {
            return Err("NATIVE_WORKER_TICK_ORDER".into());
        }
        drop(_phase);
        {
            let _phase = game_host_profile::scope("commit.persistence-admission");
            self.accept_native_persistence_frame(&mut frame)?;
        }
        self.tick = frame.identity.tick;
        let game_route = frame.reliable.game_pause.map(|c|ai_game_runtime::input::GameRoute {session:frame.identity.session.clone(),revision:c.route_revision});
        let reset_thumbs = self.interaction.thumbs_enabled() && self.interaction.game_route() != game_route.as_ref();
        self.interaction.sync_game_route(game_route);
        if reset_thumbs {
            self.route_native_ui(ai_game_ui::interaction::Input::PointerCancel)?;
            self.sync_stick_visual();
        }
        if let Some(inputs) = inputs {
            self.native_submitted_inputs = inputs;
        } else if let Some(worker) = self.native_worker.as_mut().filter(|w| w.scheduled()) {
            self.native_submitted_inputs = worker.take_committed_inputs();
        } else {
            self.interaction.audit.committed(
                &self.native_submitted_inputs,
                frame.identity.tick,
                &frame.reliable.input_rejections,
            );
        }
        if let Some(probe) = &self.window_input_probe {
            probe.emit("inputs-committed", frame.identity.tick, json!({"sequences":self.native_submitted_inputs.iter()
                .filter_map(|input|input.get("auditSequence").and_then(Value::as_u64)).collect::<Vec<_>>()}));
        }
        if !self.native_submitted_inputs.is_empty() {
            self.render_input.invalidate();
            if self.native_probe_inputs {
                self.native_display_schedule.changed();
            }
        }
        self.native_submitted_inputs.clear();
        {
            let _phase = game_host_profile::scope("commit.state-install");
            if let Some(visual) = frame.visual {
                self.render_input
                    .install_shared(visual.controller.clone(), visual.versions.clone());
                self.view.install_admitted_visual(visual);
            } else if let Some(snapshot) = frame.snapshot {
                self.render_input
                    .install(frame.controller, frame.render_versions);
                self.view.replace_snapshot(Some(snapshot.into()));
                self.render_frame_changed = true;
            } else if !repairing && let Some(snapshot) = &mut self.view.snapshot {
                snapshot.stamp(&frame.identity);
            }
        }
        if let Some(output) = &mut self.render_output {
            output.server.install_shared(
                self.render_input.controller.clone(),
                self.render_input.versions.clone(),
            );
        }
        if let Some(audio) = frame.audio {
            self.accept_native_audio(audio, None);
        }
        if !self.started {
            self.native_display_schedule.changed();
        }
        let ui_started = Instant::now();
        render_timeline::point("window.ui-commit-start", self.tick);
        let ui_commit = !frame.reliable.ui.is_empty();
        let ui_changed = if ui_commit {
            self.view.ui
                .as_mut()
                .map(|ui| ui.commit(&frame.reliable.ui))
                .transpose()?
                .unwrap_or(false)
        } else {
            false
        };
        self.sync_native_audio();
        self.started = true;
        self.native_commit_identity = Some(frame.identity);
        // Even an equal-value or non-active-document projection advances its
        // readiness watermark. It must not depend on a visual invalidation.
        if ui_commit && !self.publish_committed_ui(ui_started)? && ui_changed {
            self.native_display_schedule.changed();
        }
        render_timeline::point("window.installed", self.tick);
        Ok(())
    }

    /// A post-commit cancellation still owns its authoritative Tick. Only an
    /// explicitly cancelling host may consume it as a normal terminal outcome.
    pub(crate) fn record_native_cancellation(&mut self, error: &str) -> Result<(), String> {
        if self.application.cancel_requested_at().is_none() || !ai_game_presentation::frame::execution_cancelled(error) {
            return Err(error.into());
        }
        let rejected = crate::delivery_budget::rejection(error);
        if let Some(rejection) = &rejected {
            let identity =
                serde_json::from_value::<ai_game_runtime::commit::CommitIdentity>(
                    rejection["identity"].clone(),
                )
                .map_err(|_| error.to_owned())?;
            let previous = self
                .native_commit_identity
                .as_ref()
                .ok_or_else(|| error.to_owned())?;
            if rejection["operation"] != "tick"
                || rejection["simulationCommitted"] != true
                || rejection["output"] != "rejected-before-transport"
                || identity
                    .validate_after(previous, ai_game_runtime::commit::CommitKind::Tick)
                    .is_err()
                || identity.tick != self.tick + 1
            {
                return Err(error.into());
            }
            // Scheduled simulation already audited this commit at the producer.
            if !self.native_worker.as_ref().is_some_and(|w| w.scheduled()) {
                let outcomes: Vec<ai_game_runtime::input::InputRejection> =
                    serde_json::from_value(rejection["inputRejections"].clone())
                        .map_err(|_| error.to_owned())?;
                self.interaction.audit.committed(
                    &self.native_submitted_inputs,
                    identity.tick,
                    &outcomes,
                );
            }
        }
        self.cancel_native_persistence(true);
        if let Some(receipt) = &mut self.application.cancel_receipt {
            receipt["outcome"] = json!("SDK_EXECUTION_CANCELLED");
            if let Some(rejection) = rejected {
                receipt["unpublishedCommit"] = rejection;
                self.native_submitted_inputs.clear();
            } else {
                self.interaction
                    .audit
                    .cancelled(&self.native_submitted_inputs, self.tick);
                receipt["cancelledInputs"] =
                    json!(std::mem::take(&mut self.native_submitted_inputs));
            }
        }
        Ok(())
    }

    /// Cancellation is terminal for this world, but leaves the window available.
    /// A receipt already committed before cancellation must still be consumed.
    pub(crate) fn poll_native_cancel(&mut self) -> Result<bool, String> {
        let _phase = crate::game_host_profile::scope("lifecycle.cancel");
        let Some(sent) = self.application.cancel_requested_at() else {
            return Ok(false);
        };
        if self.application.is_closed() {
            return Ok(true);
        }
        // Replacement blocks later simulation receipts until its renderer
        // barrier completes. Cancellation can already have queued its terminal
        // receipt behind that barrier; consume the replacement before testing
        // worker.in_flight(), otherwise neither owner can finish draining.
        if self.application.replacement.awaiting_render() {
            self.poll_render_owner_inner(true)?;
        }
        let result = self.poll_native_commits();
        if let Err(error) = result {
            self.record_native_cancellation(&error)?;
        }
        self.cancel_native_persistence(false);
        let worker = self.native_worker.as_ref().unwrap();
        // A result may arrive between poll() and is_finished(). Drain that
        // accepted frame on the next poll before dropping the receipt channel.
        if !worker.is_finished()
            || worker.in_flight()
            || self
                .audio
                .device
                .as_ref()
                .is_some_and(|audio| !audio.is_finished())
        {
            return Ok(false);
        }
        if let Some(receipt) = &mut self.application.cancel_receipt {
            receipt["hostTerminal"] = self
                .native_worker
                .as_ref()
                .and_then(|w| w.dispatch_terminal())
                .cloned()
                .unwrap_or(Value::Null);
        }
        if let Some(owner) = &mut self.render_owner {
            owner.stop();
            if !owner.finished() {
                return Ok(false);
            }
        }
        // The final renderer result can arrive after the event loop's earlier
        // poll. Its producer is now stopped, so drain the finite accepted queue
        // before join drops it. A committed replacement still installs while
        // cancelling, but cannot resample input, publish context or resume Tick.
        self.poll_render_owner_inner(true)?;
        self.close_native_window()?;
        self.application.complete_close();
        if let Some(window) = &self.window {
            window.set_title(&format!(
                "{} — Simulation cancelled",
                self.package.project.name
            ));
        }
        self.application.complete_cancel(self.tick, self.interaction.pending.len());
        self.report_native_debug("cancel-completed");
        Ok(true)
    }

    pub(crate) fn close_native_window(&mut self) -> Result<(), String> {
        self.accessibility.retire();
        self.devices.cancel();self.semantic_replay=None;
        self.release_text_focus();
        let _phase = crate::game_host_profile::scope("lifecycle.close");
        // A failed service must not prevent retirement of the remaining owners.
        let input_retired = self.audio_input.retire("scene-exit");
        let media_retired=self.media.retire("scene-exit",self.render_owner.as_mut(),self.render_output.as_mut());
        let render_retired = self.finish_render_owner();
        self.cancel_startup_inputs();
        self.render_startup = None;
        self.render_input.clear();
        let projection = self.terminate_projection_refresh();
        self.application.replacement.retire();
        if let (Some(receipt), Some(projection)) = (&mut self.application.close_receipt, projection) {
            receipt["projectionRecovery"] = projection;
        }
        // Retire presentation ownership even when the cancelled window remains
        // open. Preserve any lease failure while still joining the worker.
        let ui_retired = self.retire_native_ui(None);
        if let Some(receipt) = &mut self.application.close_receipt {
            receipt["nativeUiRetirement"] = json!(self.native_ui_retirement);
        }
        if let Some(profile) = self
            .render_output
            .as_mut()
            .and_then(|o| o.complete_frame_profile.as_mut())
        {
            profile.boundary("close");
        }
        if let Some(output) = &mut self.render_output {
            output.server.retire_controller();
            output.server.close_recovery();
        }
        let output_retired = self.audio.finish();
        let audio_retired = input_retired.and(output_retired);
        let audio_retired=audio_retired.and(media_retired);
        let worker = &mut self.native_worker;
        self.application.finish_retirement(render_retired, ui_retired, audio_retired, || {
            worker.take().map_or(Ok(()), |mut worker| worker.close())
        })
    }

    /// A completion notification is the ordinary consumption boundary. Winit's
    /// idle callback may follow unrelated OS dispatch work several ms later.
    pub(crate) fn receive_native_ready(&mut self) -> Result<bool, String> {
        if self.poll_render_owner()? || self.render_exit {
            return Ok(true);
        }
        if self.fatal_error.is_none() {
            self.poll_native_audio_lane()?;
        }
        self.sync_native_audio();
        if self.fatal_error.is_some()
            || self.application.is_closed()
            || self.application.cancel_requested_at().is_some()
            || self.render_startup.is_some()
            || !self
                .native_worker
                .as_ref()
                .is_some_and(|worker| worker.scheduled())
        {
            return Ok(false);
        }
        let changed = self
            .poll_native_window(Duration::from_nanos(
                ai_game_runtime::host_schedule::PERIOD_NS as u64,
            ))
            .map_err(|error| format!("native simulation failed: {error}"))?;
        if self
            .commit_profile_limit
            .is_some_and(|target| self.tick >= target)
        {
            self.commit_profile_completed = true;
            return Ok(true);
        }
        let independent = self
            .render_owner
            .as_ref()
            .is_some_and(|owner| owner.autonomous());
        if (changed && (!independent || self.scheduling_probe.proxy.is_some()))
            || self.smoke_tick.is_some_and(|target| self.tick >= target)
        {
            self.native_display_schedule.changed();
        }
        Ok(false)
    }

    /// Poll committed native work without executing a guest callback on the window thread.
    pub(crate) fn poll_native_window(&mut self, interval: Duration) -> Result<bool, String> {
        let _phase = crate::game_host_profile::scope("simulation.consume");
        let was_overloaded = self.application.schedule.overloaded();
        self.flush_focus_releases();
        let changed = match self.poll_native_commits() {
            Ok(changed) => changed,
            Err(error) if self.suspend_native_failure(&error) => {
                self.sync_native_audio();
                return Ok(true);
            }
            Err(error) => return Err(error),
        };
        if self.application.replacement.failure().is_some() {
            return Ok(changed);
        }
        if self.native_worker.as_ref().is_some_and(|w| w.scheduled()) {
            if self.application.schedule.overloaded() {
                self.sync_native_audio();
                if let Some(window) = &self.window {
                    window.set_title(&format!(
                        "{} — Simulation overloaded",
                        self.package.project.name
                    ));
                }
            }
            self.flush_focus_releases();
            return Ok(changed);
        }
        if self.dispatch_native_persistence()? {
            return Ok(changed);
        }
        let worker = self.native_worker.as_mut().unwrap();
        if !worker.in_flight()
            && !self.smoke_tick.is_some_and(|target| self.tick >= target)
            && self
                .application.schedule
                .due(Instant::now(), self.last_tick, interval)
        {
            // Only move the scheduling frontier after acceptance. Elapsed debt
            // remains visible; no fixed ticks or accepted inputs are discarded.
            worker.submit(&self.interaction.pending)?;
            self.interaction
                .audit
                .submitted(&self.interaction.pending, self.tick);
            // Retain the already allocated bounded frame until commitment or an
            // explicit cancellation receipt. Do not silently lose accepted input.
            self.native_submitted_inputs = std::mem::take(&mut self.interaction.pending);
            self.application.schedule
                .submitted(Instant::now(), &mut self.last_tick, interval);
            self.flush_focus_releases();
        }
        if !was_overloaded && self.application.schedule.overloaded() {
            self.sync_native_audio();
            self.report_native_debug("schedule-overloaded");
            if let Some(window) = &self.window {
                window.set_title(&format!(
                    "{} — Simulation overloaded",
                    self.package.project.name
                ));
            }
        }
        Ok(changed)
    }
}

fn window_request(title: &str, automated: bool) -> WindowRequest<'_> {
    WindowRequest {
        title,
        logical_size: [1280., 720.],
        minimum_logical_size: [640., 360.],
        physical_size: None,
        minimum_physical_size: None,
        activate: !automated,
    }
}
#[cfg(test)]
pub(crate) fn player_window_attributes(
    title: &str,
    automated: bool,
) -> winit::window::WindowAttributes {
    window::attributes(window_request(title, automated))
}

impl ApplicationHandler<scheduling_probe::ProbeEvent> for GameHost {
    fn device_event(
        &mut self,
        _: &ActiveEventLoop,
        id: winit::event::DeviceId,
        event: winit::event::DeviceEvent,
    ) {
        if matches!(
            window::device_event(event),
            ai_game_platform_api::input::DeviceEvent::Removed
        ) {
            self.touch_port.removed(id);
            self.release_text_focus();
            let _ = self.route_native_ui(ai_game_ui::interaction::Input::Blur);
            self.release_player_focus();
        }
    }

    fn user_event(&mut self, event_loop: &ActiveEventLoop, event: scheduling_probe::ProbeEvent) {
        let _callback = game_host_profile::callback("callback.user-event", self.tick);
        if let scheduling_probe::ProbeEvent::NativeReady(wake) = &event {
            if let Some(wake) = wake {
                wake.received();
            }
            render_timeline::point("window.ready-event", self.tick);
            if !event_loop.exiting() && !self.exit_requested {
                match self.receive_native_ready() {
                    Ok(true) => self.request_window_exit(event_loop),
                    Ok(false) => {}
                    Err(error) => {
                        self.fatal_error = Some(error);
                        self.request_window_exit(event_loop);
                    }
                }
            }
            return;
        }
        if let scheduling_probe::ProbeEvent::Media(pending)=event {
            let result=if self.exit_requested||self.application.is_closed()||self.fatal_error.is_some(){Err("MEDIA_HOST_CLOSED".into())}else{self.media.execute(pending.request)};
            let _=pending.reply.send(result);return;
        }
        if let scheduling_probe::ProbeEvent::AudioInput(pending) = event {
            let result=if self.exit_requested||self.application.is_closed()||self.fatal_error.is_some(){Err("AUDIO_INPUT_HOST_CLOSED".into())}else{self.audio_input.execute(pending.request)};
            let _=pending.reply.send(result);return;
        }
        if let scheduling_probe::ProbeEvent::InteractionLatency(probe) = event {
            game_host_profile::receive(probe);
            return;
        }
        if self.render_owner.is_some() && render_service_owner::diagnostic(&event) {
            if let Err(error) = self.render_owner.as_mut().unwrap().control(move |state| {
                state.output.diagnostic(event);
                Ok(render_service_owner::Message::Control)
            }) {
                self.fatal_error = Some(error);
                self.request_window_exit(event_loop);
            }
            if let Some(window) = &self.window {
                window.request_redraw();
            }
            return;
        }
        if render_service_owner::diagnostic(&event) {
            if let Some(output) = &mut self.render_output {
                output.diagnostic(event);
            }
            if let Some(window) = &self.window {
                window.request_redraw();
            }
            return;
        }
        if let scheduling_probe::ProbeEvent::NativeInput {
            sequence,
            sent,
            action,
            value,
        } = event
        {
            let accepted = self.enqueue_player_input(&action, value);
            if self.scheduling_probe.input_receipts.len() < 257 {
                self.scheduling_probe.input_receipts.push(json!({"sequence":sequence,"accepted":accepted,
                    "receivedMs":sent.elapsed().as_secs_f64()*1000.,"receipt":self.interaction.last_receipt}));
            }
            return;
        }
        if let scheduling_probe::ProbeEvent::NativeCancel { sent } = event {
            if let Err(error) = self.request_native_cancel() {
                self.fatal_error = Some(error);
                self.request_window_exit(event_loop);
            } else if let Some(receipt) = &mut self.application.cancel_receipt {
                receipt["acknowledgedMs"] = json!(sent.elapsed().as_secs_f64() * 1000.);
            }
            return;
        }
        if let scheduling_probe::ProbeEvent::NativeCancelVerify = event {
            let completed = self.application.is_closed()
                && self.native_worker.is_none()
                && self
                    .application.cancel_receipt
                    .as_ref()
                    .is_some_and(|r| r["status"] == "completed");
            let window_available = self.window.is_some()
                && (self
                    .render_output
                    .as_ref()
                    .is_some_and(|o| o.server.has_renderer())
                    || self.render_owner.is_some());
            if let Some(receipt) = &mut self.application.cancel_receipt {
                receipt["windowResponsiveAfterCancel"] = json!(completed && window_available);
                receipt["snapshotTick"] = json!(
                    self.view.snapshot
                        .as_ref()
                        .map(ai_game_presentation::snapshot::Snapshot::header)
                        .map(|s| &s["tick"])
                );
            }
            if !completed || !window_available {
                self.fatal_error = Some("NATIVE_CANCEL_PROBE_INCOMPLETE".into());
            }
            self.request_window_exit(event_loop);
            return;
        }
        if let scheduling_probe::ProbeEvent::NativeClose { sent } = event {
            if let Err(error) = self.begin_native_close(sent) {
                self.fatal_error = Some(error);
                self.request_window_exit(event_loop);
            } else if self.application.is_closed() {
                self.request_window_exit(event_loop);
            }
            return;
        }
        self.scheduling_probe.receive(event);
    }
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        let _callback = game_host_profile::callback("callback.resumed", self.tick);
        #[cfg(any(target_os="android",target_os="ios"))]
        if let Err(error)=self.resume_mobile_surface() {self.fatal_error.get_or_insert(error);self.request_window_exit(event_loop);return;}
        self.apply_lifecycle(ai_game_application::lifecycle::Event::Resume);
        if self.window.is_some() { return; }
        let window = match (|| {
            let mut request = window_request(&self.package.project.name,
                self.smoke_frames.is_some() || self.commit_profile_limit.is_some());
            let scale = window::startup_scale(event_loop);
            let desired = request.logical_size.map(|size| (size * scale).round() as u32);
            if let Some(size) = self.render_output.as_ref().ok_or("RENDER_OUTPUT_MISSING")?
                .server.initial_window_extent(desired)? {
                use ai_game_platform_api::window::Size;
                request.physical_size = Some(Size { width: size[0], height: size[1] });
                request.minimum_physical_size = Some(Size {
                    width: ((request.minimum_logical_size[0] * scale).round() as u32).min(size[0]),
                    height: ((request.minimum_logical_size[1] * scale).round() as u32).min(size[1]),
                });
            }
            if ai_game_platform_drivers::accessibility::supported(){window::create_hidden(event_loop,request)}else{window::create(event_loop, request)}
        })() {
            Ok(window) => window,
            Err(error) => {
                self.fatal_error = Some(error);
                self.request_window_exit(event_loop);
                return;
            }
        };
        if ai_game_platform_drivers::accessibility::supported(){
            self.accessibility.bridge=Some(ai_game_platform_drivers::accessibility::Bridge::new(event_loop,&window,&self.package.project.name));
            window.set_visible(true);
        }
        self.display=Some(self.displays.observe(&window,None));
        self.window = Some(window.clone());
        self.refresh_text_port();
        self.render_startup = Some(Instant::now());
        let started = (|| -> Result<(), String> {
            self.start_render_owner()?;
            self.render_owner
                .as_mut()
                .ok_or("RENDER_OWNER_MISSING")?
                .initialize_instance(event_loop.owned_display_handle())
        })();
        if let Err(error) = started {
            self.fatal_error = Some(error);
            self.request_window_exit(event_loop);
        }
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        window_id: WindowId,
        event: NativeWindowEvent,
    ) {
        if self.exit_requested || self.window.as_ref().is_none_or(|w|w.id()!=window_id) {return;}
        if let (Some(bridge),Some(window))=(&mut self.accessibility.bridge,&self.window){bridge.process(window,&event);}
        let _callback = game_host_profile::callback(
            game_host_profile::window_stage(window::classify(&event)),
            self.tick,
        );
        if let Err(error) = self.sync_native_ui_viewport() {
            self.fatal_error = Some(error);
            self.request_window_exit(event_loop);
            return;
        }
        let event = if let NativeWindowEvent::Touch(t)=event {
            match self.touch_port.event(t) {Ok(t)=>WindowEvent::Touch(t),Err(error)=>{eprintln!("{}",json!({"version":"device-input-rejection/1","code":error.to_string()}));WindowEvent::Other}}
        } else {window::event(event, || {
            self.window.as_ref().map_or(1., |w| w.scale_factor())
        })};
        self.route_window_event(event_loop, event);
    }
    fn about_to_wait(&mut self,event_loop:&ActiveEventLoop) {
        self.sync_accessibility();
        if let Err(error)=self.audio_input.poll(){self.fatal_error.get_or_insert(error);}
        if let Err(error)=self.media.pump(self.render_owner.as_mut()){self.fatal_error.get_or_insert(error);}
        self.wait_window(event_loop);
        if (self.audio_input.active()||self.media.active()) && !self.exit_requested && !event_loop.exiting() {
            let next=Instant::now()+Duration::from_millis(10);
            match event_loop.control_flow(){ControlFlow::Wait=>event_loop.set_control_flow(ControlFlow::WaitUntil(next)),ControlFlow::WaitUntil(t) if t>next=>event_loop.set_control_flow(ControlFlow::WaitUntil(next)),_=>{}}
        }
    }
    fn suspended(&mut self,event_loop:&ActiveEventLoop) {
        self.apply_lifecycle(ai_game_application::lifecycle::Event::Suspend);
        #[cfg(any(target_os="android",target_os="ios"))]
        if let Err(error)=self.suspend_mobile_surface() {self.fatal_error.get_or_insert(error);self.request_window_exit(event_loop);}
        let _=event_loop;
    }
}
impl GameHost {
    pub(crate) fn entry_pending(&self) -> bool {
        self.scene_entry.as_ref().is_some_and(|gate| gate.pending())
    }
    pub(crate) fn route_window_event(&mut self, event_loop:&ActiveEventLoop, event:WindowEvent) {
        #[cfg(target_os="android")]
        if ai_game_platform_drivers::mobile::android::startup_blocked() && matches!(event,WindowEvent::KeyboardInput{..}|WindowEvent::Ime(_)|WindowEvent::MouseInput{..}|WindowEvent::CursorMoved{..}|WindowEvent::MouseWheel{..}) {return;}
        if (self.application.lifecycle.blocked() || self.entry_pending()) && matches!(event,WindowEvent::KeyboardInput{..}|WindowEvent::Ime(_)|WindowEvent::MouseInput{..}|WindowEvent::CursorMoved{..}|WindowEvent::MouseWheel{..}) {return;}
        match event {
            WindowEvent::Touch(t) => {if let Err(error)=self.route_touch(t){eprintln!("{}",json!({"version":"device-input-rejection/1","code":error}));}}
            WindowEvent::CloseRequested => {
                self.release_text_focus();
                if let Some(probe) = &self.window_input_probe {
                    probe.emit("close-received", self.tick, Value::Null);
                }
                if let Err(error) = self.begin_native_close(Instant::now()) {
                    self.fatal_error = Some(error);
                    self.request_window_exit(event_loop);
                } else if self.application.is_closed() {
                    self.request_window_exit(event_loop);
                }
            }
            WindowEvent::Focused(false) if self.package.runtime.native.is_some() => {
                if let Some(observation) = &mut self.native_host_observation {
                    observation.input_event(self.tick, "focus", json!({"focused":false}));
                }
                self.release_text_focus();
                let _ = self.route_native_ui(ai_game_ui::interaction::Input::Blur);
                self.interaction.shift = false;
                self.release_player_focus();
            }
            WindowEvent::Focused(true) => {
                if self.view.ui.as_ref().and_then(|u|u.accessibility()).and_then(|t|t.focus).is_none(){self.acquire_text_focus();}
                if let Some(observation) = &mut self.native_host_observation {
                    observation.input_event(self.tick, "focus", json!({"focused":true}));
                }
            }
            WindowEvent::ModifiersChanged {shift,control,alt,super_key} => {
                self.interaction.shift=shift; self.text_modifiers=[control,alt,super_key];
            }
            WindowEvent::Ime(event) => { if let Err(error)=self.route_text(event) {eprintln!("{}",json!({"version":"window-input-rejection/1","code":error}));} }
            WindowEvent::Moved(_) => {self.refresh_display();}
            WindowEvent::ScaleChanged(_) => {
                self.reset_touch_viewport(); self.refresh_display();
                if let Err(e)=self.sync_native_ui_viewport() {self.fatal_error=Some(e);self.request_window_exit(event_loop);}
                self.native_display_schedule.changed();self.refresh_text_port();
            }
            WindowEvent::MouseWheel { delta, unit, scale } if self.view.ui.is_some() => {
                match self.view.ui.as_mut().unwrap().wheel(
                    [
                        self.cursor_position[0] / scale,
                        self.cursor_position[1] / scale,
                    ],
                    delta,
                    unit,
                ) {
                    Ok(true) => self.native_display_schedule.changed(),
                    Ok(false) => {},
                    Err(error) => {
                    self.fatal_error = Some(error);
                    self.request_window_exit(event_loop);
                    }
                }
            }
            WindowEvent::Occluded(occluded) => {
                self.window_occluded = occluded;
                self.apply_lifecycle(if occluded {ai_game_application::lifecycle::Event::Background} else {ai_game_application::lifecycle::Event::Foreground});
                self.refresh_presentation_visibility();
            }
            WindowEvent::Resized(size) => {
                self.refresh_display(); self.refresh_text_port();
                self.reset_touch_viewport();
                // Size is coalesced into the next frame; resize storms cannot fill reliable control slots.
                self.native_display_schedule.changed();
                if let Some(output) = self.render_output.as_mut() {
                    output
                        .server
                        .resize(PhysicalSize::new(size.width, size.height));
                }
                self.refresh_presentation_visibility();
            }
            WindowEvent::KeyboardInput { event, text } => {
                if self.route_text_key(&event,text) {return;}
                let PhysicalKey::Code(ref key) = event.physical_key else {
                    return;
                };
                if let Some(observation) = &mut self.native_host_observation {
                    observation.input_event(
                        self.tick,
                        "key-received",
                        json!({"physicalKey":format!("{key:?}"),
                        "pressed":event.state==ElementState::Pressed,"repeat":event.repeat}),
                    );
                }
                if !event.repeat {
                    if let Some(probe) = &self.window_input_probe {
                        probe.emit(
                            "key-received",
                            self.tick,
                            json!({"physicalKey":format!("{key:?}"),
                            "pressed":event.state==ElementState::Pressed}),
                        );
                    }
                }
                let ui_key = match key {
                    KeyCode::Tab => Some(ai_game_ui::interaction::Key::Tab),
                    KeyCode::Enter => Some(ai_game_ui::interaction::Key::Enter),
                    KeyCode::Space => Some(ai_game_ui::interaction::Key::Space),
                    _ => None,
                };
                if let Some(key) = ui_key {
                    let input = if event.state == ElementState::Pressed {
                        ai_game_ui::interaction::Input::KeyDown {
                            key,
                            shift: self.interaction.shift,
                        }
                    } else {
                        ai_game_ui::interaction::Input::KeyUp(key)
                    };
                    match self.route_native_ui(input) {
                        Ok(true) => {
                            // A UI-consumed release must still retire any earlier gameplay press.
                            if event.state == ElementState::Released {
                                if let PhysicalKey::Code(ref code) = event.physical_key {
                                    if self.action_for_key(code).is_some() {
                                        self.release_player_key(code.binding().unwrap());
                                    }
                                }
                            }
                            return;
                        }
                        Ok(false) => {}
                        Err(error) => {
                            self.fatal_error = Some(error);
                            self.request_window_exit(event_loop);
                            return;
                        }
                    }
                }
                if self.application.replacement.failure().is_some() {
                    if event.state == ElementState::Released {
                        if self.action_for_key(key).is_some() {
                            self.release_player_key(key.binding().unwrap());
                        }
                    }
                    if event.state == ElementState::Pressed && !event.repeat {
                        if *key == KeyCode::Escape {
                            if let Err(error) = self.begin_native_close(Instant::now()) {
                                self.fatal_error = Some(error);
                                self.request_window_exit(event_loop);
                            }
                        } else if *key == KeyCode::F9 {
                            if let Err(error) = self.request_native_recovery() {
                                eprintln!(
                                    "{}",
                                    json!({"kind":"native-recovery/1","status":"rejected","code":error})
                                );
                            }
                        }
                    }
                    return;
                }
                if self.native_debug_controls && !event.repeat {
                    eprintln!(
                        "{}",
                        json!({"kind":"native-debug-key/1","physicalKey":format!("{key:?}"),
                        "pressed":event.state==ElementState::Pressed,"action":self.action_for_key(key)})
                    );
                }
                if self.native_debug_controls
                    && matches!(key, KeyCode::F6 | KeyCode::F7 | KeyCode::F8 | KeyCode::F9)
                {
                    if event.state == ElementState::Pressed && !event.repeat {
                        if *key == KeyCode::F9 {
                            let accepted = !self.application.is_closed()
                                && self.application.cancel_requested_at().is_none()
                                && self.native_projection_recovery.is_none();
                            if accepted {
                                self.native_projection_fault_once = true;
                            }
                            self.application.control_receipt = Some(
                                json!({"operation":"arm-projection-baseline-loss","accepted":accepted,"tick":self.tick}),
                            );
                            self.report_native_debug("control");
                            return;
                        }
                        if *key == KeyCode::F8 {
                            if let Err(error) = self.request_native_cancel() {
                                self.application.cancel_receipt = Some(
                                    json!({"operation":"cancel","accepted":false,"error":error}),
                                );
                            }
                            self.report_native_debug("cancel-request");
                            return;
                        }
                        let result =
                            if self.application.is_closed() || self.application.cancel_requested_at().is_some() {
                                Err("NATIVE_WORKER_CLOSED".into())
                            } else if *key == KeyCode::F7 {
                                self.application.schedule.step(
                                    self.native_worker
                                        .as_ref()
                                        .is_some_and(|worker| worker.in_flight()),
                                )
                            } else if self.application.schedule.paused() {
                                self.application.schedule
                                    .resume(Instant::now(), &mut self.last_tick)
                            } else {
                                self.application.schedule.pause(Instant::now());
                                Ok(())
                            };
                        self.application.control_receipt = Some(
                            json!({"operation":if *key==KeyCode::F7 {"step"} else {"toggle_pause"},"accepted":result.is_ok(),"error":result.err(),"tick":self.tick,"paused":self.application.schedule.paused()}),
                        );
                        if !self.application.schedule.overloaded() {
                            if let Some(window) = &self.window {
                                window.set_title(&self.package.project.name);
                            }
                        }
                        self.report_native_debug("control");
                    }
                    return;
                }
                if *key == KeyCode::KeyQ
                    && event.state == ElementState::Pressed
                    && !self.interaction.is_bound("KeyQ")
                {
                    self.request_window_exit(event_loop);
                    return;
                }
                let Some(action) = self.action_for_key(key) else {
                    return;
                };
                match event.state {
                    ElementState::Pressed if !event.repeat => {
                        self.press_player_device(key.binding().unwrap(), &action);
                    }
                    ElementState::Released => {
                        // Blur already retires held actions through its ordered
                        // release fence; a late key-up must not release twice.
                        self.release_player_key(key.binding().unwrap());
                    }
                    _ => {}
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                self.cursor_position = position;
                self.route_player_pointer_motion(self.cursor_position);
                if self.interaction.thumbs_enabled() && let Err(error) = self.route_thumb(
                    ai_game_interaction::thumb_controls::Finger::Mouse, ai_game_platform_api::input::devices::Phase::Move, position
                ) { self.fatal_error = Some(error); self.request_window_exit(event_loop); return; }
                self.route_surface_gesture(ai_game_interaction::gestures::Source::Mouse,
                    ai_game_platform_api::input::devices::Phase::Move, position, false);
            }
            WindowEvent::CursorLeft | WindowEvent::CursorEntered => {
                self.interaction.reset_pointer_motion();
                if self.interaction.thumbs_enabled() {
                    let _ = self.route_thumb(ai_game_interaction::thumb_controls::Finger::Mouse,
                        ai_game_platform_api::input::devices::Phase::Cancel, self.cursor_position);
                }
            }
            WindowEvent::MouseInput {
                state,
                button: MouseButton::Left,
                ..
            } => {
                if self.interaction.thumbs_enabled() {
                    use ai_game_platform_api::input::devices::Phase;
                    let phase = if state == ElementState::Pressed { Phase::Start } else { Phase::End };
                    if let Err(error) = self.route_thumb(ai_game_interaction::thumb_controls::Finger::Mouse, phase, self.cursor_position) {
                        self.fatal_error = Some(error); self.request_window_exit(event_loop);
                    }
                    return;
                }
                let scale = self.window.as_ref().map_or(1., |w| w.scale_factor());
                let point = window::logical_position(self.cursor_position, scale);
                let input = if state == ElementState::Pressed {
                    ai_game_ui::interaction::Input::PointerDown(point)
                } else {
                    ai_game_ui::interaction::Input::PointerUp(point)
                };
                let consumed = match self.route_native_ui(input) {
                    Ok(consumed) => consumed,
                    Err(error) => {
                        self.fatal_error = Some(error);
                        self.request_window_exit(event_loop);
                        return;
                    }
                };
                use ai_game_platform_api::input::devices::Phase;
                let phase = if state == ElementState::Pressed { Phase::Start } else { Phase::End };
                self.route_surface_gesture(ai_game_interaction::gestures::Source::Mouse, phase, self.cursor_position, consumed);
                if consumed && (state == ElementState::Pressed || !self.interaction.held("Mouse0")) { return; }
                if state == ElementState::Released {
                    self.release_player_pointer();
                    return;
                }
                if let Some(action) = self.interaction.binding("Mouse0") {
                    self.press_player_device("Mouse0", &action);
                }
            }
            WindowEvent::RedrawRequested => {
                if let Err(error) = self.submit_render_frame() {
                    self.fatal_error = Some(error);
                    self.request_window_exit(event_loop);
                }
            }
            _ => {}
        }
    }

    fn wait_window(&mut self, event_loop: &ActiveEventLoop) {
        #[cfg(any(target_os="android",target_os="ios"))]
        self.poll_mobile(event_loop);
        self.poll_semantic_replay();
        let _callback = game_host_profile::callback("callback.about-to-wait", self.tick);
        render_timeline::point("window.idle-enter", self.tick);
        match self.poll_render_owner() {
            Ok(exit) => {
                if exit || self.render_exit {
                    self.request_window_exit(event_loop);
                    return;
                }
            }
            Err(error) => {
                // Retirement may outlive the first failure on mobile; a later
                // disconnected-owner receipt must not replace its cause.
                self.fatal_error.get_or_insert(error);
                self.request_window_exit(event_loop);
                return;
            }
        }
        if self.fatal_error.is_none()
            && let Err(error) = self.poll_native_audio_lane()
        {
            self.fatal_error = Some(error);
            self.request_window_exit(event_loop);
            return;
        }
        self.sync_native_audio();
        // Winit may dispatch one final idle callback after exit was requested.
        // Do not submit again or overwrite the original actionable script error.
        if event_loop.exiting() || self.exit_requested || self.fatal_error.is_some() {
            self.request_window_exit(event_loop);
            return;
        }
        if self.application.is_closed() {
            if self.application.close_requested_at().is_some() {
                self.request_window_exit(event_loop);
            } else {
                event_loop.set_control_flow(ControlFlow::Wait);
            }
            return;
        }
        if self.application.cancel_requested_at().is_some() {
            match self.poll_native_cancel() {
                Ok(true) => {
                    if self.application.close_requested_at().is_some() {
                        self.request_window_exit(event_loop);
                        return;
                    }
                    if let Some(window) = &self.window {
                        window.request_redraw();
                    }
                    event_loop.set_control_flow(ControlFlow::Wait);
                }
                // Exit wake is emitted just before thread teardown. A bounded
                // cancellation-only timer covers that final race without joining.
                Ok(false) => event_loop.set_control_flow(ControlFlow::WaitUntil(
                    Instant::now() + Duration::from_millis(2),
                )),
                Err(error) => {
                    self.fatal_error = Some(error);
                    self.request_window_exit(event_loop);
                }
            }
            return;
        }
        // Android can deliver idle callbacks before its first Resumed event.
        // No authoritative ticks may precede the initial render/audio activation.
        #[cfg(any(target_os = "android", target_os = "ios"))]
        if self.window.is_none() {
            event_loop.set_control_flow(ControlFlow::Wait);
            return;
        }
        if let Some(started) = self.render_startup {
            let deadline = started + Duration::from_secs(15);
            if Instant::now() >= deadline {
                self.fatal_error = Some("RENDER_STARTUP_TIMEOUT".into());
                self.request_window_exit(event_loop);
            } else {
                event_loop.set_control_flow(ControlFlow::WaitUntil(deadline));
            }
            return;
        }
        self.refresh_presentation_visibility();
        // A diagnostic tape starts only after ordinary startup has produced a
        // complete visible frame, just as a person waits for the game window.
        if self.frames_presented > 0
            && let Some(mut replay) = self.native_input_replay.take()
        {
            let now = Instant::now();
            while let Some(step) = replay.due(now) {
                let accepted = self.enqueue_player_input(&step.action, step.value);
                replay.record(step, Instant::now(), accepted, self.tick);
                if !accepted {
                    self.fatal_error = Some("NATIVE_INPUT_REPLAY_REJECTED".into());
                    break;
                }
            }
            self.native_input_replay = Some(replay);
            if self.fatal_error.is_some() {
                self.request_window_exit(event_loop);
                return;
            }
        }
        if self.commit_profile_limit.is_some()
            && Instant::now() >= commit_profile::deadline(self.window_started_at)
        {
            self.fatal_error = Some("PLAYER_COMMIT_PROFILE_TIMEOUT".into());
            self.request_window_exit(event_loop);
            return;
        }
        if self.smoke_frames.is_some()
            && self.window_started_at.elapsed()
                > complete_frame_profile::window_timeout(self.gpu_profile_limit.is_some())
        {
            self.fatal_error = Some(format!(
                "window smoke timed out before presenting required frames: frames={}, tick={}, visible={}, occluded={}",
                self.frames_presented, self.tick, self.presentation_visible, self.window_occluded
            ));
            self.request_window_exit(event_loop);
            return;
        }
        if self.native_worker.is_some() {
            let interval = Duration::from_nanos(ai_game_runtime::host_schedule::PERIOD_NS as u64);
            // Ordinary scheduled deliveries were consumed by NativeReady.
            // Paused/control boundaries must still drain already queued results
            // when no later worker notification exists. Unscheduled diagnostics
            // also retain their explicit idle-driven polling.
            let changed = if self.native_worker.as_ref().is_some_and(|w| w.scheduled())
                && !self.application.schedule.paused()
            {
                Ok(false)
            } else {
                self.poll_native_window(interval)
            };
            match changed {
                Ok(changed) => {
                    // Stop on admitted native state, independently of drawn frame count.
                    // Existing post-loop close retires any already queued worker work.
                    if self
                        .commit_profile_limit
                        .is_some_and(|target| self.tick >= target)
                    {
                        self.commit_profile_completed = true;
                        self.request_window_exit(event_loop);
                        return;
                    }
                    let independent = self
                        .render_owner
                        .as_ref()
                        .is_some_and(|owner| owner.autonomous());
                    // The reliable Tick receipt is not display demand. The direct
                    // visual channel wakes RenderOwner; only changed UI/context,
                    // lifecycle and explicit diagnostic demand need a window capture.
                    if (changed && (!independent || self.scheduling_probe.proxy.is_some()))
                        || self.smoke_tick.is_some_and(|target| self.tick >= target)
                    {
                        self.native_display_schedule.changed();
                    }
                }
                Err(error) => {
                    self.fatal_error = Some(format!("native simulation failed: {error}"));
                    self.request_window_exit(event_loop);
                    return;
                }
            }
            // Completion wakes Winit. No timer polling or past-due busy loop
            // while the worker owns the next Tick, including hidden windows.
            let mut flow = if self
                .native_worker
                .as_ref()
                .is_some_and(|worker| worker.scheduled() || worker.in_flight())
                || self.application.schedule.paused()
                || self.smoke_tick.is_some_and(|target| self.tick >= target)
            {
                ControlFlow::Wait
            } else {
                ControlFlow::WaitUntil(
                    self.application.schedule
                        .wake_at(Instant::now(), self.last_tick + interval),
                )
            };
            // The exceptional projection transaction must expire even when no
            // more worker notifications arrive while the window is paused.
            if let Some(deadline) = self.projection_deadline() {
                flow = match flow {
                    ControlFlow::WaitUntil(previous) => {
                        ControlFlow::WaitUntil(previous.min(deadline))
                    }
                    _ => ControlFlow::WaitUntil(deadline),
                };
            }
            // A hidden or paused window must still retire an expired GPU
            // candidate even without a redraw or worker completion notification.
            flow = native_gpu_candidate_deadline::with_deadline(
                flow,
                self.render_output
                    .as_ref()
                    .and_then(|o| o.server.deadline()),
            );
            // Window work follows monitor demand; simulation owns its fixed-step
            // clock independently. GPU completion does not require another Tick.
            let now = Instant::now();
            if self.native_display_schedule.monitor_due(now) {
                let _phase = game_host_profile::scope("window.monitor-query");
                let rate = self
                    .window
                    .as_ref()
                    .and_then(|w| window::refresh_millihertz(w));
                self.native_display_schedule.refresh(rate, now);
                if let Some(owner) = &mut self.render_owner
                    && let Err(error) = owner.refresh_rate(rate)
                {
                    self.fatal_error = Some(error);
                    self.request_window_exit(event_loop);
                    return;
                }
            }
            let pending = self.render_pending;
            match self
                .native_display_schedule
                .decision(now, self.presentation_visible, pending)
            {
                native_display_schedule::Decision::Request => {
                    if let Some(window) = &self.window {
                        window.request_redraw();
                    }
                }
                native_display_schedule::Decision::WaitUntil(deadline) => {
                    flow = match flow {
                        ControlFlow::WaitUntil(previous) => {
                            ControlFlow::WaitUntil(previous.min(deadline))
                        }
                        _ => ControlFlow::WaitUntil(deadline),
                    };
                }
                native_display_schedule::Decision::Idle => {}
            }
            if self.commit_profile_limit.is_some() {
                flow = commit_profile::with_deadline(flow, self.window_started_at);
            }
            if let Some(deadline) = self.native_input_replay.as_ref().and_then(|r| r.deadline()) {
                flow = match flow {
                    ControlFlow::Poll => ControlFlow::Poll,
                    ControlFlow::WaitUntil(p) => ControlFlow::WaitUntil(p.min(deadline)),
                    ControlFlow::Wait => ControlFlow::WaitUntil(deadline),
                };
            }
            event_loop.set_control_flow(flow);
            return;
        }
        self.fatal_error = Some("NATIVE_WORKER_MISSING".into());
        self.request_window_exit(event_loop);
    }
}
