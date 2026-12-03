//! Presentation scheduling and commit binding. RenderingServer owns RenderScene and GPU lifetime.
use crate::package::PlayerPackage;
use crate::projection::draw::{RenderItem, ResidentDraws};
use crate::projection::snapshot::{snapshot_3d_clear, snapshot_camera, snapshot_scene3d};
use crate::*;
use std::sync::mpsc::{self, Receiver, TryRecvError, TrySendError};
use std::thread::{self, JoinHandle};

use ai_game_presentation::snapshot::Snapshot;
pub(crate) struct State {
    feature_selection: Arc<std::sync::Mutex<Option<Value>>>,
    pub(crate) output: render_output::Output,
    pub(crate) gpu_profile_limit: Option<u32>,
    pub(crate) frames_presented: u32,
    project_id: String,
    asset_root: PathBuf,
    texture_preparation: Option<crate::content::texture_delivery::Selection>,
    mesh_lod_preparation: Option<crate::content::mesh_lod_delivery::Selection>,
    window: Option<Arc<Window>>,
    window_input_probe: Option<Arc<window_input_probe::WindowInputProbe>>,
    commit_ledger: Option<commit_ledger::Shared>,
    smoke_frames: Option<u32>,
    smoke_tick: Option<u64>,
    smoke_capture: Option<PathBuf>,
    render_snapshot: Option<Snapshot>,
    retired_snapshot: Option<Snapshot>,
    tick: u64,
    presentation_visible: bool,
    smoke_ready: bool,
    applied_inputs: u64,
    ui_items: Vec<RenderItem>,
    ui_painter: Option<ui_context::PaintOwner>,
    ui_paint_retirement: Option<Value>,
    host_cpu: Duration,
    fatal_error: Option<String>,
    exit_requested: bool,
    presented_at: Option<(u64, Instant)>,
    work: Work,
    viewport: PhysicalSize<u32>,
    startup_instance: Option<wgpu::Instance>,
    execution_started: Instant,
    ui_retired_entries: Option<usize>,
    visual: Option<visual_delivery::Channel>,
    display: native_display_schedule::Schedule,
    context_identity: Option<ai_game_runtime::commit::CommitIdentity>,
    reported_ui: Option<(u64,u64)>,
    context_ready: bool,
    ui_stamp: Option<ui_context::PaintStamp>,
    surface_wait: bool,
    capture_requested: bool,
    capture_ready: bool,
    backend_wake: Option<ai_game_platform_api::wait::Wake>,
}
pub(crate) struct Start {
    pub(crate) texture_preparation: Option<crate::content::texture_delivery::Selection>,
    pub(crate) mesh_lod_preparation: Option<crate::content::mesh_lod_delivery::Selection>,
    pub(crate) project_id: String,
    pub(crate) asset_root: PathBuf,
    pub(crate) window: Option<Arc<Window>>,
    pub(crate) window_input_probe: Option<Arc<window_input_probe::WindowInputProbe>>,
    pub(crate) commit_ledger: Option<commit_ledger::Shared>,
    pub(crate) smoke_frames: Option<u32>,
    pub(crate) smoke_tick: Option<u64>,
    pub(crate) smoke_capture: Option<PathBuf>,
    pub(crate) render_snapshot: Option<Snapshot>,
    pub(crate) tick: u64,
    pub(crate) presentation_visible: bool,
    pub(crate) gpu_profile_limit: Option<u32>,
    pub(crate) frames_presented: u32,
}
pub(crate) struct Retired {
    pub(crate) output: render_output::Output,
    pub(crate) error: Option<String>,
    pub(crate) work: Value,
    pub(crate) ui_paint: Option<Value>,
    pub(crate) ui_entries: Option<usize>,
    pub(crate) frames: u32,
}
impl State {
    pub(crate) fn retired(self) -> Retired {
        Retired {
            output: self.output,
            error: self.fatal_error,
            work: serde_json::to_value(self.work).expect("render work counters"),
            ui_paint: self.ui_paint_retirement,
            ui_entries: self.ui_retired_entries,
            frames: self.frames_presented,
        }
    }
    pub(crate) fn restore_surface(
        &mut self,
        surface: Option<wgpu::Surface<'static>>,
        generation: u64,
    ) -> Result<Message, String> {
        self.output
            .server
            .restore_surface(surface, generation, self.viewport)?;
        self.surface_wait = false;
        self.display.changed();
        Ok(Message::Control)
    }
    pub(crate) fn replace_scene(
        &mut self,
        ticket: ai_game_application::replacement::Ticket,
        mut result: ai_game_presentation::frame::PersistenceReceipt,
    ) -> Result<Message, String> {
        let snapshot = result
            .snapshot
            .as_ref()
            .ok_or("RENDER_REPLACEMENT_MISSING")?;
        // Retire the CPU painter below; immutable GPU raster entries remain
        // charged until the new complete scene/UI demand transfers matching
        // weak owners or removes unmatched entries. Terminal cleanup still
        // retires every remaining entry.
        let ui_entries = 0;
        self.output
            .server
            .cancel_sprite_restore("SUPERSEDED_WITHOUT_COMPLETE_FRAME");
        crate::render_timeline::point("render.restore-barrier-start", result.tick);
        if let Some(receipt) =
            self.output
                .server
                .replace_scene(snapshot, result.controller.as_ref(), result.tick)?
        {
            result.receipt["sceneResources"] = receipt;
        }
        self.clear_frame();
        let paint_report = self.retire_ui_painter()?;
        // A terminal failure may join without consuming Replacement. Keep the
        // actual old painter's proof until a later painter is retired; otherwise
        // dropping that queued completion loses the detached window's receipt.
        self.ui_paint_retirement = paint_report.clone();
        crate::render_timeline::point("render.restore-barrier-ready", result.tick);
        Ok(Message::Replacement(
            ticket,
            result,
            ui_entries,
            paint_report,
        ))
    }

    pub(crate) fn new(output: render_output::Output, start: Start) -> Self {
        let viewport = start
            .window
            .as_ref()
            .map_or(PhysicalSize::new(1280, 720), |w| w.inner_size());
        let feature_selection=Arc::new(std::sync::Mutex::new(output.server.feature_selection()));
        Self {
            feature_selection,
            output,
            gpu_profile_limit: start.gpu_profile_limit,
            frames_presented: start.frames_presented,
            project_id: start.project_id,
            asset_root: start.asset_root,
            texture_preparation: start.texture_preparation,
            mesh_lod_preparation: start.mesh_lod_preparation,
            window: start.window,
            window_input_probe: start.window_input_probe,
            commit_ledger: start.commit_ledger,
            smoke_frames: start.smoke_frames,
            smoke_tick: start.smoke_tick,
            smoke_capture: start.smoke_capture,
            render_snapshot: start.render_snapshot,
            retired_snapshot: None,
            tick: start.tick,
            presentation_visible: start.presentation_visible,
            smoke_ready: false,
            applied_inputs: 0,
            ui_items: Vec::new(),
            host_cpu: Duration::ZERO,
            fatal_error: None,
            exit_requested: false,
            presented_at: None,
            work: Work {
                interaction_thread: format!("{:?}", thread::current().id()),
                ..Default::default()
            },
            viewport,
            startup_instance: None,
            execution_started: Instant::now(),
            ui_retired_entries: None,
            visual: None,
            display: Default::default(),
            context_identity: None,
            reported_ui: None,
            context_ready: false,
            ui_stamp: None,
            surface_wait: false,
            capture_requested: false,
            capture_ready: false,
            backend_wake: None,
            ui_painter: None,
            ui_paint_retirement: None,
        }
    }
    fn finish_frame_profile(
        &mut self,
        started: Option<Instant>,
        outcome: complete_frame_profile::Outcome,
    ) {
        // Also covers deferred/failed draws. Release on this owner before
        // recording complete CPU cost or acknowledging the frame credit.
        {
            let _phase = crate::render_timeline::scope("render.snapshot-retirement");
            drop(self.retired_snapshot.take());
        }
        if let (Some(started), Some(profile)) = (started, &mut self.output.complete_frame_profile) {
            profile.record(
                started.elapsed() + std::mem::take(&mut self.host_cpu),
                self.tick,
                outcome,
            );
        }
    }
    fn draw(&mut self) {
        let poll_span = crate::render_timeline::scope("render.device-poll");
        let mut profile_started = self
            .output
            .complete_frame_profile
            .as_ref()
            .map(|_| self.execution_started);
        let mut profile_outcome = complete_frame_profile::Outcome::Deferred;
        if let Err(error) = self.output.server.poll_device() {
            self.fatal_error = Some(error);
            self.finish_frame_profile(
                profile_started,
                complete_frame_profile::Outcome::Discarded("device-poll-failed"),
            );
            self.exit_requested = true;
            return;
        }
        if self.output.server.device_lost() {
            *self.feature_selection.lock().expect("render feature report")=None;
            if let Err(error) = self
                .output
                .server
                .begin_recovery(self.gpu_profile_limit, || {
                    if let Some(profile) = &mut self.output.complete_frame_profile {
                        profile.boundary("device-lost");
                    }
                })
            {
                self.fatal_error = Some(error);
                self.finish_frame_profile(
                    profile_started,
                    complete_frame_profile::Outcome::Discarded("device-recovery-failed"),
                );
                self.exit_requested = true;
                return;
            }
        }
        match self.output.server.poll_recovery(self.viewport) {
            Ok(ai_game_rendering::service::RecoveryProgress::Ready) => {}
            Ok(ai_game_rendering::service::RecoveryProgress::Completed) => {
                let selection=self.output.server.feature_selection();
                *self.feature_selection.lock().expect("render feature report")=selection;
                self.finish_frame_profile(
                    profile_started,
                    complete_frame_profile::Outcome::Discarded("device-recovery-completed"),
                );
                profile_started = self
                    .output
                    .complete_frame_profile
                    .as_ref()
                    .map(|_| Instant::now());
            }
            Ok(ai_game_rendering::service::RecoveryProgress::Pending) => {
                self.finish_frame_profile(
                    profile_started,
                    complete_frame_profile::Outcome::Deferred,
                );
                return;
            }
            Err(error) => {
                self.fatal_error = Some(error);
                self.finish_frame_profile(
                    profile_started,
                    complete_frame_profile::Outcome::Discarded("device-recovery-failed"),
                );
                self.exit_requested = true;
                return;
            }
        }
        drop(poll_span);
        if let Some(profile) = &mut self.output.complete_frame_profile {
            profile.bind(
                self.output.server.frame_identity(),
                self.output.server.device_generation(),
            );
        }
        self.output.server.poll_observations();
        let frame_started = Instant::now();
        self.output.server.cancel_inactive_observation();

        if !self.presentation_visible {
            self.finish_frame_profile(
                profile_started,
                complete_frame_profile::Outcome::Discarded("not-visible"),
            );
            return;
        }
        if self.render_snapshot.is_none() {
            let _demand_span = crate::render_timeline::resource_scope("render.demand");
            let _items_span = crate::render_timeline::scope("demand.items");
            self.fatal_error = Some("VISUAL_COMMITTED_SNAPSHOT_REQUIRED".into());
            self.finish_frame_profile(
                profile_started,
                complete_frame_profile::Outcome::Discarded("missing-committed-snapshot"),
            );
            self.exit_requested = true;
            return;
        }
        let smoke_ready = self.smoke_ready;
        let capture = (smoke_ready
            && self
                .smoke_frames
                .is_some_and(|limit| self.frames_presented + 1 >= limit))
        .then_some(self.smoke_capture.as_deref())
        .flatten();
        let clock = || {
            self.visual.as_ref().map(|channel| {
                let (paused, epoch) = channel.presentation_clock();
                (
                    Instant::now(),
                    paused || !self.presentation_visible || self.surface_wait,
                    epoch,
                )
            })
        };
        let execution = self.output.server.render_frame(
            self.render_snapshot.as_ref().unwrap(),
            &self.ui_items,
            self.tick,
            &self.asset_root,
            capture,
            clock,
            self.visual.is_some(),
            || {
                let frontier = self.commit_ledger.as_ref().map(|ledger| ledger.frontier());
                self.output.complete_frame_profile.as_mut().map(|profile| {
                    profile.begin_observation_at(self.tick, &self.project_id, frontier)
                })
            },
        );
        if let Some(execution) = execution {
            if execution.resources_pending {
                self.display.defer_for_resources();
            }
            let rendered = execution.rendered;
            let observation = execution.observation;
            if execution.surface && rendered.as_ref().is_ok_and(|presented| *presented) {
                profile_outcome = complete_frame_profile::Outcome::Presented {
                    sampled: smoke_ready,
                    capture: capture.is_some(),
                };
                self.output.server.presented();
                self.presented_at = Some((self.tick, Instant::now()));
                crate::render_timeline::point("render.presented", self.tick);
                if let Some(probe) = &self.window_input_probe {
                    let mut details = self
                        .output
                        .server
                        .presentation_observation(self.applied_inputs);
                    if let Some(observation) = &observation {
                        details["observation"] = observation.clone();
                    }
                    probe.emit("present-submitted", self.tick, details);
                }
            }
            match rendered {
                Ok(true) if smoke_ready => {
                    if self.smoke_frames.is_some() {
                        self.output
                            .smoke_frame_timings
                            .push(json!({"tick":self.tick,
                                    "hostRenderMs":frame_started.elapsed().as_secs_f64()*1000.,
                                    "capture":capture.is_some()}));
                    }
                    self.frames_presented = self.frames_presented.saturating_add(1);
                    // Explicit development smoke injection; ordinary play ignores it.
                    if self.smoke_frames.is_some()
                        && self.output.server.device_generation() == Some(1)
                        && std::env::var("AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME")
                            .ok()
                            .and_then(|value| value.parse::<u32>().ok())
                            == Some(self.frames_presented)
                    {
                        self.output.server.destroy_device();
                        if let Some(window) = &self.window {
                            window.request_redraw();
                        }
                    }
                    if self
                        .smoke_frames
                        .is_some_and(|limit| self.frames_presented >= limit)
                    {
                        self.exit_requested = true;
                    }
                }
                Ok(_) => {}
                Err(_) if self.output.server.device_lost() => {
                    profile_outcome = complete_frame_profile::Outcome::Discarded("device-lost");
                    if let Some(window) = &self.window {
                        window.request_redraw();
                    }
                }
                Err(error) => {
                    profile_outcome = complete_frame_profile::Outcome::Discarded("render-failed");
                    self.fatal_error = Some(error);
                    self.exit_requested = true;
                }
            }
        }
        // Present identity/pose above describes the submitted commands. Drain
        // callbacks already dispatched by submission for future draws only.
        if self.presented_at.is_some() && self.output.server.has_renderer() {
            let _phase = crate::render_timeline::scope("render.completion-drain");
            if let Err(error) = self.output.server.collect_submitted() {
                if self.output.server.device_lost() {
                    if let Some(window) = &self.window {
                        window.request_redraw();
                    }
                } else {
                    self.fatal_error = Some(error);
                    self.exit_requested = true;
                }
            }
        }
        self.finish_frame_profile(profile_started, profile_outcome);
    }
}

impl State {
    fn apply_context(&mut self, frame: Frame) -> Result<(), String> {
        let started = Instant::now();
        self.work.context_updates += 1;
        let identity = frame
            .snapshot
            .as_ref()
            .map(Snapshot::header)
            .map(commit_identity::snapshot_identity)
            .transpose()?;
        let mut dirty = !self.context_ready
            || self.viewport != frame.viewport
            || self.presentation_visible != frame.visible
            || self.smoke_ready != frame.smoke_ready;
        if self.viewport != frame.viewport {
            self.resize(frame.viewport);
        }
        self.context_identity = identity;
        self.presentation_visible = frame.visible;
        self.smoke_ready = frame.smoke_ready;
        self.host_cpu += frame.host_cpu;
        // Input invalidation follows the authoritative visual version, not a later window receipt.
        if let Some(ui) = frame.ui {
            let stamp = ui.stamp();
            let changed = self.ui_stamp.as_ref().is_none_or(|old| !old.same(&stamp));
            if changed {
                crate::render_timeline::point("render.context-ui-changed", self.tick);
            }
            dirty |= changed;
            self.ui_items.clear();
            ui.append(&mut self.ui_painter, &mut self.ui_items)?;
            self.output.server.replace_ui(&self.ui_items);
            self.ui_stamp = Some(stamp);
        }
        self.host_cpu += started.elapsed();
        self.context_ready = true;
        if dirty {
            crate::render_timeline::point("render.context-changed", self.tick);
            self.display.changed();
        }
        Ok(())
    }
    fn execute_frame(&mut self, frame: Frame) -> Result<Message, String> {
        let queue_wait = frame.queued.elapsed();
        self.execution_started = Instant::now();
        crate::render_timeline::tick(frame.tick);
        let frame_span = crate::render_timeline::scope("render.frame");
        let install_span = crate::render_timeline::scope("render.install-ui");
        if self.viewport != frame.viewport {
            self.resize(frame.viewport);
        }
        self.tick = frame.tick;
        let same_snapshot = matches!((&self.render_snapshot,&frame.snapshot),(Some(a),Some(b)) if a.shares_header(b));
        if !same_snapshot || frame.update.is_some() {
            self.output.server.invalidate_draws();
        }
        self.retired_snapshot = {
            let _phase = crate::render_timeline::scope("install.snapshot-retirement");
            std::mem::replace(&mut self.render_snapshot, frame.snapshot)
        };
        if let Some((controller, versions)) = frame.update {
            let _phase = crate::render_timeline::scope("install.controller-versions");
            self.output.server.install_shared(controller, versions);
        }
        self.output.server.invalidate_inputs(frame.invalidations);
        self.presentation_visible = frame.visible;
        self.smoke_ready = frame.smoke_ready;
        self.applied_inputs = frame.applied_inputs;
        self.host_cpu += frame.host_cpu;
        if let Some(ui) = frame.ui {
            self.ui_items.clear();
            let _phase = crate::render_timeline::scope("install.ui-paint");
            ui.append(&mut self.ui_painter, &mut self.ui_items)?;
            self.output.server.replace_ui(&self.ui_items);
        }
        self.presented_at = None;
        self.work.frames += 1;
        self.work.max_queue_ms = self.work.max_queue_ms.max(queue_wait.as_secs_f64() * 1000.);
        self.work.max_host_cpu_ms = self
            .work
            .max_host_cpu_ms
            .max(self.host_cpu.as_secs_f64() * 1000.);
        drop(install_span);
        self.draw();
        drop(frame_span);
        let execution_ms = self.execution_started.elapsed().as_secs_f64() * 1000.;
        self.work.max_execution_ms = self.work.max_execution_ms.max(execution_ms);
        if self.smoke_ready
            && let Some(limit) = self.gpu_profile_limit
        {
            if self.work.samples.len() < (limit as usize + 128) {
                self.work.samples.push(FrameWork {
                    tick: self.tick,
                    presentation: self.presented_at.map(|_| self.frames_presented),
                    host_admission_ms: self.host_cpu.as_secs_f64() * 1000.,
                    queue_ms: queue_wait.as_secs_f64() * 1000.,
                    execution_ms,
                    visibility_work: self.output.server.visibility_work(),
                });
            } else {
                self.work.samples_truncated = true;
            }
        }
        let surface_recovery =
            if self.fatal_error.as_deref() == Some("RENDER_SURFACE_RECREATE_REQUIRED") {
                self.fatal_error = None;
                self.exit_requested = false;
                self.output.server.surface_recovery()
            } else {
                None
            };
        if let Some(probe) = &self.window_input_probe {
            probe.emit(
                "render-service-complete",
                self.tick,
                json!({"queueMs":queue_wait.as_secs_f64()*1000.,"owner":"render"}),
            );
        }
        self.surface_wait = surface_recovery.is_some();
        let ui_view = self.presented_at.and_then(|_| {
            self.ui_painter
                .as_ref()
                .and_then(ui_context::PaintOwner::view)
        });
        // Reuse the already admitted UI-context identity. No per-frame JSON or
        // repeated string cloning when the displayed UI version is unchanged.
        let ui_commit = ui_view.as_ref().and_then(|view| {
            let identity=view.identity();
            if self.reported_ui==Some(identity) { return None; }
            self.reported_ui=Some(identity);
            self.context_identity.clone()
        });
        let result = Message::Frame(Completion {
            ui_commit,
            ui_view,
            presented: self.presented_at.take().into_iter().collect(),
            frames: self.frames_presented,
            pending: surface_recovery.is_some() || self.output.server.pending(),
            exit: self.exit_requested,
            error: self.fatal_error.clone(),
            surface_recovery,
            ui_paint: self
                .ui_painter
                .as_ref()
                .map(ui_context::PaintOwner::report),
        });
        self.host_cpu = Duration::ZERO;
        Ok(result)
    }
    fn automatic_frame(&mut self, now: Instant) -> (Option<Frame>, Option<Instant>) {
        let Some(channel) = self.visual.clone() else {
            return (None, None);
        };
        let (dirty, allowed) = channel.available_for(self.context_identity.as_ref());
        let (paused, epoch) = channel.presentation_clock();
        self.output.server.set_presentation_clock(
            now,
            paused || !allowed || !self.presentation_visible || self.surface_wait,
            epoch,
        );
        if dirty {
            self.display.changed();
        }
        if !allowed
            || !self.context_ready
            || self.surface_wait
            || self.exit_requested
            || self.fatal_error.is_some()
            || (self.capture_requested && !self.capture_ready)
        {
            return (None, None);
        }
        let capture_due = self.smoke_tick == Some(self.tick)
            && self.smoke_ready
            && self
                .smoke_frames
                .is_some_and(|limit| self.frames_presented < limit);
        let pending = capture_due
            || self.output.server.needs_temporal_frame()
            || self.output.server.pending();
        match self
            .display
            .decision(now, self.presentation_visible, pending)
        {
            native_display_schedule::Decision::Idle => (None, None),
            native_display_schedule::Decision::WaitUntil(at) => (None, Some(at)),
            native_display_schedule::Decision::Request => {
                if dirty {
                    crate::render_timeline::point("render.request-visual", self.tick);
                }
                if pending {
                    crate::render_timeline::point("render.request-pending", self.tick);
                }
                let visual = match channel.take_for(self.context_identity.as_ref()) {
                    Ok(visual) => visual,
                    Err(()) => {
                        self.display.request_cancelled();
                        return (None, None);
                    }
                };
                let due = self.display.due().unwrap_or(now);
                self.display.redraw_started(now);
                let (snapshot, update, tick, queued, inputs) = if let Some(v) = visual {
                    crate::render_timeline::point("render.visual-admit", v.identity.tick);
                    (
                        Some(v.snapshot.clone()),
                        Some((v.controller.clone(), v.versions.clone())),
                        v.identity.tick,
                        v.ready,
                        v.applied_inputs,
                    )
                } else {
                    (
                        self.render_snapshot.clone(),
                        None,
                        self.tick,
                        now,
                        self.applied_inputs,
                    )
                };
                if snapshot.is_none() {
                    return (None, None);
                }
                crate::render_timeline::at("render.display-due", tick, due);
                crate::render_timeline::at("render.display-decision", tick, now);
                crate::render_timeline::at("render.visual-ready", tick, queued);
                (
                    Some(Frame {
                        snapshot,
                        update,
                        invalidations: inputs.saturating_sub(self.applied_inputs),
                        tick,
                        visible: self.presentation_visible,
                        // Ordinary presentation accounting cannot wait for the
                        // window to receive its first started-context update.
                        smoke_ready: self.smoke_frames.is_none() || self.smoke_ready,
                        applied_inputs: inputs,
                        ui: None,
                        host_cpu: Duration::ZERO,
                        queued,
                        viewport: self.viewport,
                    }),
                    None,
                )
            }
        }
    }
}

pub(crate) struct Frame {
    pub(crate) snapshot: Option<Snapshot>,
    pub(crate) update: Option<(
        Option<Arc<ai_game_presentation::frame::ControllerFrame>>,
        Arc<projection_packet::Versions>,
    )>,
    pub(crate) invalidations: u64,
    pub(crate) tick: u64,
    pub(crate) visible: bool,
    pub(crate) smoke_ready: bool,
    pub(crate) applied_inputs: u64,
    pub(crate) ui: Option<ui_context::PaintFrame>,
    pub(crate) host_cpu: Duration,
    pub(crate) queued: Instant,
    pub(crate) viewport: PhysicalSize<u32>,
}
#[derive(Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    interaction_thread: String,
    render_thread: String,
    wait_backend: String,
    frames: u64,
    automatic_frames: u64,
    context_updates: u64,
    capture_boundary: Value,
    controls: u64,
    max_queue_ms: f64,
    max_execution_ms: f64,
    max_host_cpu_ms: f64,
    retired: bool,
    samples: Vec<FrameWork>,
    samples_truncated: bool,
    startup: Value,
    streaming: Value,
    static_resources: Value,
    visual: Value,
    display: Value,
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct FrameWork {
    visibility_work: Option<ai_game_rendering::visibility::Work>,
    tick: u64,
    presentation: Option<u32>,
    host_admission_ms: f64,
    queue_ms: f64,
    execution_ms: f64,
}
pub(crate) struct Completion {
    pub(crate) presented: Vec<(u64, Instant)>,
    pub(crate) frames: u32,
    pub(crate) pending: bool,
    pub(crate) exit: bool,
    pub(crate) error: Option<String>,
    pub(crate) surface_recovery: Option<(wgpu::Instance, u64)>,
    pub(crate) ui_paint: Option<Value>,
    pub(crate) ui_view: Option<ai_game_interaction::ui::View>,
    pub(crate) ui_commit: Option<ai_game_runtime::commit::CommitIdentity>,
}
pub(crate) enum Message {
    CaptureBoundary,
    StartupSurface(wgpu::Instance),
    Initialized,
    Frame(Completion),
    Control,
    Replacement(
        ai_game_application::replacement::Ticket,
        ai_game_presentation::frame::PersistenceReceipt,
        usize,
        Option<Value>,
    ),
    Failed(String),
}
type Operation = Box<dyn FnOnce(&mut State) -> Result<Message, String> + Send>;
enum Command {
    FinishContext(Duration),
    Wake,
    Enable(visual_delivery::Channel),
    Refresh(Option<u32>),
    Frame(Frame),
    Control(Operation),
}

/// One active draw, bounded reliable controls, no lock shared with GPU work.
pub(crate) struct RenderOwner {
    feature_selection: Arc<std::sync::Mutex<Option<Value>>>,
    sender: Option<ai_game_platform_wait::Sender<Command>>,
    receiver: Receiver<Message>,
    thread: Option<JoinHandle<State>>,
    busy: bool,
    last_refresh: Option<Option<u32>>,
    context_closed: bool,
    context_ack_pending: bool,
    visual: Option<visual_delivery::Channel>,
    completion: Arc<std::sync::Mutex<Option<Completion>>>,
    context: Arc<std::sync::Mutex<Option<Frame>>>,
    wake_pending: Arc<std::sync::atomic::AtomicBool>,
    stopping: Arc<std::sync::atomic::AtomicBool>,
}
impl RenderOwner {
    pub(crate) fn media(&mut self,frame:Option<ai_game_core::media::Frame>,generation:u64)->Result<Receiver<Result<Value,String>>,String>{
        let (tx,rx)=mpsc::sync_channel(1);
        self.control(move|state|{let result=if let Some(frame)=frame{state.output.server.media_frame(frame)}else{state.output.server.media_clear(generation)};
            if result.is_ok(){state.display.changed();}
            let _=tx.try_send(result.map(|_|state.output.server.media_observation()));Ok(Message::Control)})?;Ok(rx)
    }
    /// Cold immutable policy result only; no lock is held across GPU work.
    pub(crate) fn feature_selection(&self)->Option<Value>{self.feature_selection.lock().expect("render feature report").clone()}

    pub(crate) fn context_closed(&self) -> bool {
        self.context_closed
    }
    pub(crate) fn busy(&self) -> bool {
        self.busy
    }
    pub(crate) fn needs_context_ack(&mut self) -> bool {
        if self.stopping.load(std::sync::atomic::Ordering::Acquire) {
            self.context_ack_pending = false;
        }
        self.context_ack_pending
    }

    pub(crate) fn autonomous(&self) -> bool {
        self.visual.is_some()
    }
    fn initialize_operation(
        &mut self,
        operation: impl FnOnce(&mut State) -> Result<Message, String> + Send + 'static,
    ) -> Result<(), String> {
        let stopping = self.stopping.clone();
        self.control(move |state| {
            if stopping.load(std::sync::atomic::Ordering::Acquire) {
                state.work.startup = json!({"status":"cancelled-before-initialization"});
                return Ok(Message::Control);
            }
            let result = operation(state);
            if let Err(error) = &result {
                state.work.startup["status"] = json!("failed");
                state.work.startup["failure"] = json!(error);
            } else if stopping.load(std::sync::atomic::Ordering::Acquire) {
                state.work.startup["status"] = json!("cancelled-after-initialization");
                return Ok(Message::Control);
            }
            result
        })
    }
    pub(crate) fn initialize_instance(
        &mut self,
        display: winit::event_loop::OwnedDisplayHandle,
    ) -> Result<(), String> {
        self.initialize_operation(move |state| {
            if state.output.server.has_renderer()
                || state.startup_instance.is_some()
                || !state.work.startup.is_null()
            {
                return Err("RENDER_STARTUP_ALREADY_STARTED".into());
            }
            let started = Instant::now();
            state.work.startup = json!({"status":"instance"});
            if let Some(probe) = &state.window_input_probe {
                probe.emit(
                    "render-startup",
                    state.tick,
                    json!({"stage":"instance","owner":"render"}),
                );
            }
            let phase = crate::render_timeline::resource_scope("startup.instance");
            let instance = ai_game_platform_drivers::graphics::Graphics::window_instance(display)?;
            drop(phase);
            state.work.startup["instanceMs"] = json!(started.elapsed().as_secs_f64() * 1000.);
            state.work.startup["status"] = json!("surface-required");
            state.startup_instance = Some(instance.clone());
            Ok(Message::StartupSurface(instance))
        })
    }
    pub(crate) fn initialize_device(
        &mut self,
        surface: Option<wgpu::Surface<'static>>,
    ) -> Result<(), String> {
        self.initialize_operation(move |state| {
            if state.work.startup["status"] != "surface-required"
                || state.output.server.has_renderer()
            {
                return Err("RENDER_STARTUP_DEVICE_STATE".into());
            }
            let instance = state
                .startup_instance
                .take()
                .ok_or("RENDER_STARTUP_INSTANCE_MISSING")?;
            let started = Instant::now();
            state.work.startup["status"] = json!("device-and-pipelines");
            if let Some(probe) = &state.window_input_probe {
                probe.emit(
                    "render-startup",
                    state.tick,
                    json!({"stage":"device-and-pipelines","owner":"render"}),
                );
            }
            state.output.server.initialize_device(
                instance,
                state.window.clone(),
                surface,
                state.smoke_capture.is_some(),
                state.viewport,
                state.gpu_profile_limit,
                state.backend_wake.clone(),
            )?;
            state.work.startup["deviceAndPipelinesMs"] =
                json!(started.elapsed().as_secs_f64() * 1000.);
            if let Some(snapshot) = state.output.server.capability_snapshot() {
                crate::capability_host::report_device(snapshot)?;
            }
            let selection=state.output.server.feature_selection();
            *state.feature_selection.lock().expect("render feature report")=selection;
            state.work.startup["status"] = json!("ready");
            Ok(Message::Initialized)
        })
    }
    pub(crate) fn start(
        mut state: State,
        wake: Arc<dyn Fn() + Send + Sync>,
    ) -> Result<Self, String> {
        state
            .display
            .set_pacing(native_display_schedule::Pacing::environment()?);
        let (sender, mut commands) =
            ai_game_platform_wait::bounded(16).map_err(|e| format!("RENDER_WAIT_CREATE: {e}"))?;
        state.work.wait_backend = commands.backend().into();
        let (results, receiver) = mpsc::sync_channel(18);
        let feature_selection=state.feature_selection.clone();
        let context = Arc::new(std::sync::Mutex::new(None::<Frame>));
        let contexts = context.clone();
        let completion = Arc::new(std::sync::Mutex::new(None::<Completion>));
        let completed = completion.clone();
        let stopping = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop = stopping.clone();
        let wake_pending = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let pending_wake = wake_pending.clone();
        let backend_ready = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let ready = backend_ready.clone();
        let notify = sender.clone();
        let pending = wake_pending.clone();
        let backend_wake = ai_game_platform_api::wait::Wake(Arc::new(move || {
            ready.store(true, std::sync::atomic::Ordering::Release);
            if !pending.swap(true, std::sync::atomic::Ordering::AcqRel)
                && notify.try_send(Command::Wake).is_err()
            {
                pending.store(false, std::sync::atomic::Ordering::Release);
            }
        }));
        state.output.server.set_wake(backend_wake.clone());
        state.backend_wake = Some(backend_wake);
        let frame_limit = crate::delivery_budget::frame_limit();
        let thread=thread::Builder::new().name("render".into()).spawn(move||{
            let _scope = crate::delivery_budget::enter_frame_limit(frame_limit);
            let _timeline=crate::render_timeline::Owner::new("render");
            state.work.render_thread=format!("{:?}",thread::current().id());
            let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||->Result<(),String>{
                let textures=crate::content::texture_delivery::open(&state.asset_root,state.texture_preparation.as_ref())?;
                let _textures=crate::content::texture_delivery::enter(textures);
                let _mesh_lod=crate::content::mesh_lod_delivery::enter(crate::content::mesh_lod_delivery::open(&state.asset_root,state.mesh_lod_preparation.as_ref())?);
                loop {
                    if backend_ready.swap(false,std::sync::atomic::Ordering::AcqRel){
                        crate::render_timeline::point("render.backend-ready",state.tick);state.display.changed();
                    }
                    let context=contexts.lock().map_err(|_|"RENDER_CONTEXT_POISONED")?.take();
                    if let Some(frame)=context{crate::render_timeline::at("render.context-queued",frame.tick,frame.queued);crate::render_timeline::point("render.context-taken",frame.tick);
                        let _span=crate::render_timeline::scope("render.apply-context");state.apply_context(frame)?;
                        if let Some(identity)=state.context_identity.as_ref(){crate::render_timeline::point("render.context-ready",identity.tick);}}
                    // FIFO controls are drained before a display opportunity. The
                    // normal path never waits for the window's Frame completion.
                    let command=match commands.try_recv(){
                        Ok(command)=>Some(command),
                        Err(mpsc::TryRecvError::Disconnected)=>break,
                        Err(mpsc::TryRecvError::Empty)=>None,
                    };
                    let command=if let Some(command)=command {command}else{
                        if stop.load(std::sync::atomic::Ordering::Acquire){break;}
                        if state.visual.is_some() && state.context_ready && state.smoke_ready
                            && !state.capture_requested && state.smoke_frames.is_some_and(|limit|state.frames_presented+1>=limit) {
                            state.capture_requested=true;
                            results.try_send(Message::CaptureBoundary).map_err(|_|"RENDER_COMPLETION_CAPACITY_OR_DISCONNECTED")?;
                            wake();continue;
                        }
                        let now=Instant::now();
                        let (frame,display_deadline)=state.automatic_frame(now);
                        if let Some(frame)=frame {
                            state.work.automatic_frames+=1;
                            let Message::Frame(result)=state.execute_frame(frame)? else{unreachable!()};
                            if result.error.is_some()||result.exit||result.surface_recovery.is_some(){
                                results.try_send(Message::Frame(result)).map_err(|_|"RENDER_COMPLETION_CAPACITY_OR_DISCONNECTED")?;
                            }else{
                                let mut slot=completed.lock().map_err(|_|"RENDER_COMPLETION_POISONED")?;
                                if let Some(old)=slot.as_mut(){
                                    if old.presented.len()+result.presented.len()>8192{return Err("RENDER_PRESENTATION_LEDGER_CAPACITY".into());}
                                    old.presented.extend(result.presented);old.frames=result.frames;old.pending=result.pending;old.ui_paint=result.ui_paint;if result.ui_view.is_some(){let same=old.ui_view.as_ref().zip(result.ui_view.as_ref()).is_some_and(|(a,b)|a.identity()==b.identity());if result.ui_commit.is_some() || !same {old.ui_commit=result.ui_commit;}old.ui_view=result.ui_view;}
                                }else{*slot=Some(result);}
                            }
                            wake();continue;
                        }
                        let deadline=state.output.server.deadline();
                        let deadline=match (deadline,display_deadline){(Some(a),Some(b))=>Some(a.min(b)),(a,b)=>a.or(b)};
                        let until=deadline.unwrap_or_else(||Instant::now()+Duration::from_secs(60));
                        let wait=crate::render_timeline::scope("render.wait");
                        crate::render_timeline::point("render.wait-enter",state.tick);
                        let received=commands.recv_deadline(until);drop(wait);
                        if let Some(at)=deadline{crate::render_timeline::at("render.wait-deadline",state.tick,at);}
                        match received{
                            Err(ai_game_platform_wait::ReceiveError::Platform(error))=>return Err(format!("RENDER_WAIT_FAILED: {error}")),
                            Ok(command)=>{crate::render_timeline::point("render.wait-message",state.tick);command},
                            Err(ai_game_platform_wait::ReceiveError::Disconnected)=>break,
                            Err(ai_game_platform_wait::ReceiveError::Timeout)=>{crate::render_timeline::point("render.wait-timeout",state.tick);state.output.server.expire_pending(Instant::now())?;continue;}
                        }
                    };
                    let message=match command {
                        Command::FinishContext(cpu)=>{
                            if !state.capture_requested||state.capture_ready{return Err("RENDER_CAPTURE_BOUNDARY_ORDER".into());}
                            state.host_cpu+=cpu;state.capture_ready=true;state.display.changed();continue;
                        },
                        Command::Wake=>{crate::render_timeline::point("render.wake",state.tick);pending_wake.store(false,std::sync::atomic::Ordering::Release);continue;},
                        Command::Enable(channel)=>{if state.visual.is_some(){return Err("VISUAL_ALREADY_ENABLED".into());}state.visual=Some(channel);continue;},
                        Command::Refresh(rate)=>{state.display.refresh(rate,Instant::now());continue;},
                        Command::Frame(frame)=>{
                            if state.visual.is_some(){
                                state.context_identity=frame.snapshot.as_ref().map(Snapshot::header).map(commit_identity::snapshot_identity).transpose()?;
                                if state.viewport!=frame.viewport{state.resize(frame.viewport);}
                                state.presentation_visible=frame.visible;state.smoke_ready=frame.smoke_ready;
                                state.applied_inputs=frame.applied_inputs;state.host_cpu+=frame.host_cpu;
                                state.output.server.invalidate_inputs(frame.invalidations);
                                if let Some(ui)=frame.ui{state.ui_items.clear();ui.append(&mut state.ui_painter,&mut state.ui_items)?;state.output.server.replace_ui(&state.ui_items);}
                                state.context_ready=true;state.display.changed();
                                continue;
                            }
                            state.execute_frame(frame)?
                        },
                        Command::Control(operation)=>{state.work.controls+=1;operation(&mut state)?},
                    };
                    results.try_send(message).map_err(|_|"RENDER_COMPLETION_CAPACITY_OR_DISCONNECTED")?;
                    wake();
                    if state.fatal_error.is_some(){break;}
                }Ok(())
            })).unwrap_or_else(|_|Err("RENDER_OWNER_PANIC".into()));
            if let Err(error)=result {eprintln!("render owner failed: {error}");state.fatal_error.get_or_insert(error.clone());let _=results.try_send(Message::Failed(error));}
            if let Some(frame)=contexts.lock().unwrap_or_else(|e|e.into_inner()).take(){
                if let Err(error)=state.apply_context(frame){state.fatal_error.get_or_insert(error);}
            }
            let pending=std::mem::take(&mut state.host_cpu);
            if !pending.is_zero() && let Some(profile)=&mut state.output.complete_frame_profile{profile.record(pending,state.tick,complete_frame_profile::Outcome::Discarded("render-context-retired"));}
            // Installation may fail before draw/finish_frame_profile. Its old
            // snapshot must still be released here, not on the window's join.
            state.work.capture_boundary=json!({"requested":state.capture_requested,"acknowledged":state.capture_ready,"scope":"finite-presentation-collection-only"});
            if let Some(visual)=&state.visual{visual.close();state.work.visual=visual.report();state.work.display=state.display.report();}
            state.work.streaming=state.render_snapshot.as_ref().map(|s|s.header()["payload"]["streaming"].clone()).unwrap_or(Value::Null);
            if let Some(report)=state.output.server.resource_observation(){state.work.static_resources=report;}
            drop(state.retired_snapshot.take());
            { match state.output.server.quality_targets() {
                    Ok(Some(report))=>state.work.static_resources["qualityTargets"]=report,
                    Ok(None)=>{},
                    Err(error)=>{state.fatal_error.get_or_insert(error);}
                }
            }
            state.output.server.cancel_sprite_restore("OWNER_RETIRED_WITHOUT_COMPLETE_FRAME");
            state.output.server.invalidate_draws();
            state.ui_items.clear();
            state.ui_retired_entries=state.output.server.retire_ui();
            match state.retire_ui_painter(){
                Ok(Some(report))=>state.ui_paint_retirement=Some(report),
                Ok(None)=>{}, // A completed replacement may already have retired it.
                Err(error)=>{state.ui_paint_retirement=None;state.fatal_error.get_or_insert(error.clone());let _=results.try_send(Message::Failed(error));}
            }
            if let Some(report)=state.output.server.retire(){state.work.static_resources["afterRetirement"]=report;}
            match state.output.server.quality_targets(){
                Ok(Some(report))=>state.work.static_resources["afterRetirement"]["qualityTargets"]=report,
                Ok(None)=>{},
                Err(error)=>{state.fatal_error.get_or_insert(error.clone());let _=results.try_send(Message::Failed(error));}
            }
            state.output.server.close_recovery();
            state.startup_instance=None;
            state.work.retired=true;
            wake();state
        }).map_err(|e|format!("RENDER_OWNER_START: {e}"))?;
        Ok(Self {
            feature_selection,
            sender: Some(sender),
            receiver,
            thread: Some(thread),
            busy: false,
            last_refresh: None,
            context_closed: false,
            context_ack_pending: false,
            stopping,
            visual: None,
            completion,
            context,
            wake_pending,
        })
    }
    fn send(&mut self, command: Command) -> Result<(), String> {
        self.sender
            .as_ref()
            .ok_or("RENDER_OWNER_CLOSED")?
            .try_send(command)
            .map_err(|e| match e {
                TrySendError::Full(_) => "RENDER_COMMAND_CAPACITY".into(),
                TrySendError::Disconnected(_) => "RENDER_OWNER_EXIT".into(),
            })
    }
    pub(crate) fn enable_visual(
        &mut self,
        snapshot: Snapshot,
        controller: Option<Arc<ai_game_presentation::frame::ControllerFrame>>,
        versions: Arc<projection_packet::Versions>,
    ) -> Result<visual_delivery::Channel, String> {
        if self.visual.is_some() {
            return Err("VISUAL_ALREADY_ENABLED".into());
        }
        let sender = self.sender.as_ref().ok_or("RENDER_OWNER_CLOSED")?.clone();
        let pending = self.wake_pending.clone();
        let wake = Arc::new(move || {
            if !pending.swap(true, std::sync::atomic::Ordering::AcqRel)
                && sender.try_send(Command::Wake).is_err()
            {
                pending.store(false, std::sync::atomic::Ordering::Release);
            }
        });
        let channel = visual_delivery::Channel::new(snapshot, controller, versions, wake)?;
        self.send(Command::Enable(channel.clone()))?;
        self.visual = Some(channel.clone());
        Ok(channel)
    }
    pub(crate) fn refresh_rate(&mut self, rate: Option<u32>) -> Result<(), String> {
        // Monitor polling repeats the same rate while the GPU may be compiling a
        // shader or uploading the starting region. Only a change affects pacing.
        if self.visual.is_some() && self.last_refresh != Some(rate) {
            self.send(Command::Refresh(rate))?;
            self.last_refresh = Some(rate);
        }
        Ok(())
    }
    pub(crate) fn finish_context(&mut self, cpu: Duration) -> Result<(), String> {
        self.context_closed = true;
        self.send(Command::FinishContext(cpu))?;
        self.context_ack_pending = false;
        Ok(())
    }
    pub(crate) fn frame(&mut self, mut frame: Frame) -> Result<(), String> {
        if self.visual.is_some() {
            let mut context = self.context.lock().map_err(|_| "RENDER_CONTEXT_POISONED")?;
            if let Some(mut old) = context.take() {
                let previous = old
                    .snapshot
                    .as_ref()
                    .map(Snapshot::header)
                    .map(commit_identity::snapshot_identity)
                    .transpose()?;
                let next = frame
                    .snapshot
                    .as_ref()
                    .map(Snapshot::header)
                    .map(commit_identity::snapshot_identity)
                    .transpose()?;
                if matches!((&previous,&next),(Some(a),Some(b)) if a.generation!=b.generation||a.session!=b.session)
                {
                    return Err("RENDER_CONTEXT_REPLACEMENT_BOUNDARY".into());
                }
                frame.host_cpu += old.host_cpu;
                if let Some(old_ui) = old.ui.take() {
                    if let Some(ui) = &mut frame.ui {
                        ui.inherit_owner(old_ui)?;
                    } else {
                        frame.ui = Some(old_ui);
                    }
                }
            }
            *context = Some(frame);
            drop(context);
            if !self
                .wake_pending
                .swap(true, std::sync::atomic::Ordering::AcqRel)
            {
                match self
                    .sender
                    .as_ref()
                    .ok_or("RENDER_OWNER_CLOSED")?
                    .try_send(Command::Wake)
                {
                    Ok(()) => {}
                    // Existing reliable commands already wake the owner, which
                    // consumes the latest context before executing each control.
                    Err(TrySendError::Full(_)) => {
                        self.wake_pending
                            .store(false, std::sync::atomic::Ordering::Release);
                    }
                    Err(TrySendError::Disconnected(_)) => {
                        self.wake_pending
                            .store(false, std::sync::atomic::Ordering::Release);
                        return Err("RENDER_OWNER_EXIT".into());
                    }
                }
            }
            return Ok(());
        }
        if self.busy {
            return Err("RENDER_FRAME_ALREADY_IN_FLIGHT".into());
        }
        self.send(Command::Frame(frame))?;
        self.busy = self.visual.is_none();
        Ok(())
    }
    pub(crate) fn control(
        &mut self,
        op: impl FnOnce(&mut State) -> Result<Message, String> + Send + 'static,
    ) -> Result<(), String> {
        self.send(Command::Control(Box::new(op)))
    }
    #[cfg(any(target_os="android",target_os="ios"))]
    pub(crate) fn suspend_native_surface(&mut self) -> Result<Option<ai_game_rendering::service::SurfaceResume>, String> {
        let (sent,received)=mpsc::sync_channel(1);
        self.control(move |state| {
            state.surface_wait=true;
            let result=state.output.server.suspend_surface();
            let failed=result.as_ref().err().cloned();
            let _=sent.try_send(result);
            failed.map_or(Ok(Message::Control),Err)
        })?;
        received.recv_timeout(Duration::from_secs(5)).map_err(|_|"RENDER_SURFACE_RETIRE_TIMEOUT".to_owned())?
    }
    #[cfg(any(target_os="android",target_os="ios"))]
    pub(crate) fn resume_native_surface(&mut self, lease:Option<ai_game_rendering::service::SurfaceResume>, surface:Option<wgpu::Surface<'static>>) -> Result<(),String> {
        self.control(move |state| {
            if let Some(lease)=lease {
                state.output.server.resume_surface(lease,surface.ok_or("RENDER_SURFACE_MISSING")?,state.viewport)?;
            } else {state.output.server.resume_surface_startup()?;}
            state.surface_wait=false;state.display.changed();Ok(Message::Control)
        })
    }
    pub(crate) fn poll(&mut self) -> Result<Option<Message>, String> {
        if let Some(completion) = self
            .completion
            .lock()
            .map_err(|_| "RENDER_COMPLETION_POISONED")?
            .take()
        {
            return Ok(Some(Message::Frame(completion)));
        }
        match self.receiver.try_recv() {
            Ok(message) => {
                if matches!(message, Message::CaptureBoundary) {
                    self.context_closed = true;
                    self.context_ack_pending = true;
                }
                if matches!(message, Message::Frame(_)) {
                    self.busy = false;
                }
                Ok(Some(message))
            }
            Err(TryRecvError::Empty) => Ok(None),
            Err(TryRecvError::Disconnected) if self.sender.is_none() => Ok(None),
            Err(TryRecvError::Disconnected) => Err("RENDER_OWNER_EXIT".into()),
        }
    }
    pub(crate) fn stop(&mut self) {
        self.stopping
            .store(true, std::sync::atomic::Ordering::Release);
        if let Some(visual) = &self.visual {
            visual.close();
        }
        if let Some(sender) = self.sender.take() {
            let _ = sender.try_send(Command::Wake);
        }
    }
    pub(crate) fn finished(&self) -> bool {
        self.thread.as_ref().is_none_or(|t| t.is_finished())
    }
    pub(crate) fn join(mut self) -> Result<State, String> {
        self.stop();
        self.thread
            .take()
            .ok_or("RENDER_OWNER_ALREADY_JOINED")?
            .join()
            .map_err(|_| "RENDER_OWNER_PANIC".into())
    }
}
impl Drop for RenderOwner {
    fn drop(&mut self) {
        self.stop();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

pub(crate) fn diagnostic(event: &scheduling_probe::ProbeEvent) -> bool {
    use scheduling_probe::ProbeEvent::*;
    matches!(
        event,
        ControllerGpu(_)
            | RendererGpu(_)
            | FrameUploads(_)
            | ControllerUploads(_)
            | MeshUploads(_)
            | StaticUploads(_)
            | RendererUploads(_)
            | RendererResources(_)
    )
}
impl State {
    pub(crate) fn retire_ui_painter(&mut self) -> Result<Option<Value>, String> {
        self.ui_items.clear();
        self.output.server.replace_ui(&[]);
        self.ui_painter
            .take()
            .map(ui_context::PaintOwner::close)
            .transpose()
    }
    pub(crate) fn resize(&mut self, size: PhysicalSize<u32>) {
        self.display.changed();
        self.viewport = size;
        self.output.server.resize(size);
    }

    pub(crate) fn clear_frame(&mut self) {
        self.output.server.invalidate_draws();
        self.ui_items.clear();
        self.ui_stamp = None;
        self.context_ready = false;
        self.context_identity = None;
        self.reported_ui = None;
        self.render_snapshot = None;
        self.output.server.clear_frame();
    }
    pub(crate) fn visibility(&mut self, visible: bool) {
        self.display.changed();
        self.presentation_visible = visible;
        if !visible {
            if let Some(profile) = &mut self.output.complete_frame_profile {
                profile.boundary("not-visible");
            }
            self.output.server.hide();
        }
    }
}

#[cfg(test)]
#[path = "render_restore_context_tests.rs"]
mod restore_context_tests;

#[cfg(test)]
#[path = "render_ui_restore_gpu_tests.rs"]
mod ui_restore_gpu_tests;

#[cfg(test)]
#[path = "render_ui_terminal_tests.rs"]
mod ui_terminal_tests;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocked_initialization_keeps_input_and_cancel_nonblocking_and_cannot_revive() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(){}};",
        );
        host.render_startup = Some(Instant::now());
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (entered_tx, entered) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .initialize_operation(move |state| {
                state.work.startup = json!({"status":"test-held"});
                entered_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Initialized)
            })
            .unwrap();
        host.render_owner = Some(owner);
        entered.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(host.enqueue_player_input("input:move", 1.));
        let started = Instant::now();
        host.request_native_cancel().unwrap();
        assert!(started.elapsed() < Duration::from_millis(100));
        assert!(!host.native_worker.as_ref().unwrap().scheduled());
        assert!(!host.render_owner.as_ref().unwrap().finished());
        host.complete_render_initialization().unwrap();
        assert!(!host.native_worker.as_ref().unwrap().scheduled());
        release.send(()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while !host.poll_native_cancel().unwrap() {
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(1));
        }
        assert!(
            host.application.is_closed() && host.native_worker.is_none() && host.render_owner.is_none()
        );
        assert_eq!(host.tick, 0);
        assert!(host.interaction.pending.is_empty());
        assert_eq!(host.interaction.audit.report()["accepted"], 1);
        assert_eq!(host.interaction.audit.report()["cancelled"], 1);
        assert_eq!(host.interaction.audit.report()["applied"], 0);
        assert_eq!(
            host.render_service_report.as_ref().unwrap()["startup"]["status"],
            "cancelled-after-initialization"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn initialization_failure_and_panic_never_publish_ready() {
        for panic in [false, true] {
            let mut host = host();
            let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
            owner
                .initialize_operation(move |state| {
                    state.work.startup = json!({"status":"test"});
                    if panic {
                        panic!("startup-injection")
                    }
                    Err("RENDER_STARTUP_INJECTED".into())
                })
                .unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            while !owner.finished() {
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(1));
            }
            assert!(matches!(owner.poll().unwrap(), Some(Message::Failed(_))));
            let state = owner.join().unwrap();
            assert!(state.work.retired);
            assert!(state.output.server.renderer_released());
            assert_eq!(
                state.fatal_error.as_deref(),
                Some(if panic {
                    "RENDER_OWNER_PANIC"
                } else {
                    "RENDER_STARTUP_INJECTED"
                })
            );
        }
    }
    #[test]
    fn startup_inputs_keep_sequence_order_and_apply_once_after_ready() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')||0);}};",
        );
        host.render_startup = Some(Instant::now());
        host.smoke_tick = Some(1);
        host.interaction.audit.enable_capture();
        assert!(host.enqueue_player_input("input:move", 3.));
        assert!(host.enqueue_player_input("input:move", 6.));
        assert_eq!(host.interaction.pending[0]["auditSequence"], 1);
        assert_eq!(host.interaction.pending[1]["auditSequence"], 2);
        host.render_owner =
            Some(RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap());
        host.complete_render_initialization().unwrap();
        assert!(host.interaction.pending.is_empty());
        let control = host
            .native_worker
            .as_ref()
            .unwrap()
            .scheduled_control()
            .unwrap();
        // This shared persistence fixture starts paused; initialization must preserve it.
        assert!(control.paused());
        assert_eq!(control.report()["pendingInputs"], 2);
        assert_eq!(
            control.adopt_initial_inputs(&mut vec![]).unwrap_err(),
            "NATIVE_INITIAL_INPUT_STATE"
        );
        control.step().unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while host.tick < 1 {
            host.poll_native_commits().unwrap();
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(1));
        }
        let snapshot = host.view.snapshot.as_ref().unwrap().observe();
        let actor = snapshot["payload"]["drawables"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["objectId"] == "fixture:actor")
            .unwrap();
        assert_eq!(actor["transform2d"]["position"], json!([6., 0.]));
        let audit = host.interaction.audit.report();
        assert_eq!(audit["accepted"], 2);
        assert_eq!(audit["submitted"], 2);
        assert_eq!(audit["applied"], 2);
        let applied: Vec<_> = audit["events"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|e| e["stage"] == "applied")
            .map(|e| e["sequence"].as_u64().unwrap())
            .collect();
        assert_eq!(applied, vec![1, 2]);
        host.close_native_window().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn ready_notification_consumes_ordered_commit_without_waiting_for_idle() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')||0);}};",
        );
        host.render_owner =
            Some(RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap());
        host.render_startup = Some(Instant::now());
        host.complete_render_initialization().unwrap();
        let control = host
            .native_worker
            .as_ref()
            .unwrap()
            .scheduled_control()
            .unwrap();
        assert!(host.enqueue_player_input("input:move", 9.));
        control.step().unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while host.tick < 1 {
            assert!(!host.receive_native_ready().unwrap());
            assert!(Instant::now() < deadline);
            thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(host.native_commit_identity.as_ref().unwrap().tick, 1);
        assert_eq!(host.interaction.audit.report()["applied"], 1);
        assert_eq!(host.native_display_schedule.report()["redraws"], 0);
        host.request_native_cancel().unwrap();
        assert!(!host.receive_native_ready().unwrap());
        assert_eq!(
            host.tick, 1,
            "a late notification cannot revive cancelled authority"
        );
        host.close_native_window().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn prepared_ticks_reach_render_without_window_receipt_or_draw_requests() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')||0);}};",
        );
        host.render_owner =
            Some(RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap());
        host.render_startup = Some(Instant::now());
        host.complete_render_initialization().unwrap();
        let control = host
            .native_worker
            .as_ref()
            .unwrap()
            .scheduled_control()
            .unwrap();
        let channel = control.visual().unwrap();
        // One initial context, then no window poll, ACK, redraw or context update.
        let frame = Frame {
            snapshot: host.view.snapshot.clone(),
            update: None,
            invalidations: 0,
            tick: 0,
            visible: true,
            smoke_ready: false,
            applied_inputs: 0,
            ui: None,
            host_cpu: Duration::ZERO,
            queued: Instant::now(),
            viewport: PhysicalSize::new(1280, 720),
        };
        host.render_owner.as_mut().unwrap().frame(frame).unwrap();
        control.stop_at(Some(7));
        control.input("input:move", 7., "test").unwrap();
        control.resume().unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while channel.report()["published"] != 7 || channel.report()["pending"] != false {
            assert!(Instant::now() < deadline, "{}", control.report());
            thread::sleep(Duration::from_millis(1));
        }
        let (tx, rx) = mpsc::channel();
        host.render_owner
            .as_mut()
            .unwrap()
            .control(move |state| {
                tx.send((state.tick, state.applied_inputs, state.work.frames))
                    .unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        let (tick, inputs, draws) = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(tick, 7);
        assert_eq!(inputs, 1);
        assert!(draws > 0);
        assert_eq!(host.tick, 0);
        assert_eq!(control.report()["queuedDeliveries"], 7);
        assert_eq!(control.report()["audioLane"]["pending"], 7);
        assert!(
            control.report()["deliveryBudget"]["reservedBytes"]
                .as_u64()
                .unwrap()
                <= 32 * 1024 * 1024
        );
        while host.tick < 7 {
            host.poll_native_commits().unwrap();
            assert!(Instant::now() < deadline);
        }
        assert_eq!(host.interaction.audit.applied_count(), 1);
        assert_eq!(host.audio.identity.as_ref().unwrap().tick, 7);
        host.native_display_schedule.redraw_started(Instant::now());
        control.step().unwrap();
        while host.tick < 8 {
            host.poll_native_commits().unwrap();
            assert!(Instant::now() < deadline);
            thread::yield_now();
        }
        assert_eq!(
            host.native_display_schedule.decision(
                Instant::now() + Duration::from_secs(1),
                true,
                false
            ),
            native_display_schedule::Decision::Idle,
            "A reliable Tick without UI changes must not recapture window state"
        );
        host.close_native_window().unwrap();
        assert_eq!(channel.report()["closed"], true);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn independent_display_redraws_hidden_restore_and_resize_without_new_tick() {
        let mut host = host();
        let mut state = host.make_render_state();
        let id = ai_game_runtime::commit::CommitIdentity::initial(
            "session:display",
            "revision",
            0,
        );
        let mut snapshot = json!({"payload":{}});
        ai_game_presentation::frame::stamp(&mut snapshot, &id);
        let snapshot = Snapshot::from(snapshot);
        state.render_snapshot = Some(snapshot.clone());
        state.context_identity = Some(id);
        state.context_ready = true;
        state.visual = Some(
            visual_delivery::Channel::new(snapshot, None, Arc::default(), Arc::new(|| {}))
                .unwrap(),
        );
        let now = Instant::now();
        state.display.redraw_started(now);
        state.visibility(false);
        assert!(
            state
                .automatic_frame(now + Duration::from_secs(1))
                .0
                .is_none()
        );
        state.visibility(true);
        state.smoke_ready = false;
        assert!(
            state
                .automatic_frame(now + Duration::from_secs(2))
                .0
                .unwrap()
                .smoke_ready,
            "Ordinary direct presentation must count before the window receives started"
        );
        assert!(
            state
                .automatic_frame(now + Duration::from_secs(3))
                .0
                .is_none()
        );
        state.smoke_frames = Some(2);
        state.resize(PhysicalSize::new(640, 480));
        assert!(
            !state
                .automatic_frame(now + Duration::from_secs(4))
                .0
                .unwrap()
                .smoke_ready,
            "Finite capture must retain its explicit readiness boundary"
        );
        // A bounded fixed-Tick capture keeps its explicit display demand after
        // simulation stops; ordinary profiles do not synthesize this demand.
        state.smoke_tick = Some(0);
        state.smoke_ready = true;
        state.smoke_frames = Some(2);
        assert!(
            state
                .automatic_frame(now + Duration::from_secs(5))
                .0
                .is_some()
        );
        state.frames_presented = 1;
        assert!(
            state
                .automatic_frame(now + Duration::from_secs(6))
                .0
                .is_some()
        );
        state.frames_presented = 2;
        assert!(
            state
                .automatic_frame(now + Duration::from_secs(7))
                .0
                .is_none()
        );
    }
    #[test]
    fn unpresented_context_cpu_is_accounted_at_render_retirement() {
        let mut host = host();
        host.render_output.as_mut().unwrap().complete_frame_profile =
            Some(complete_frame_profile::Profile::new(1));
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        owner
            .control(|state| {
                state.host_cpu = Duration::from_millis(3);
                Ok(Message::Control)
            })
            .unwrap();
        let state = owner.join().unwrap();
        let report = state.output.complete_frame_profile.unwrap().report();
        assert_eq!(report["observedCpuMs"], 3.);
        assert_eq!(report["discardedCpuMs"], 3.);
        assert_eq!(report["pendingCpuMs"], 0.);
    }
    #[test]
    fn latest_context_does_not_compete_with_a_full_reliable_control_queue() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(){}};",
        );
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        owner
            .enable_visual(
                host.view.snapshot.clone().unwrap(),
                host.render_input.controller.clone(),
                Arc::default(),
            )
            .unwrap();
        let (entered_tx, entered) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                entered_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        entered.recv_timeout(Duration::from_secs(2)).unwrap();
        for _ in 0..16 {
            owner.control(|_| Ok(Message::Control)).unwrap();
        }
        owner
            .frame(Frame {
                snapshot: host.view.snapshot.clone(),
                update: None,
                invalidations: 0,
                tick: 0,
                visible: true,
                smoke_ready: false,
                applied_inputs: 0,
                ui: None,
                host_cpu: Duration::ZERO,
                queued: Instant::now(),
                viewport: PhysicalSize::new(1280, 720),
            })
            .unwrap();
        owner.stop();
        release.send(()).unwrap();
        let state = owner.join().unwrap();
        assert!(state.fatal_error.is_none());
        assert_eq!(state.work.controls, 17);
        assert_eq!(state.work.context_updates, 1);
        assert!(state.work.retired);
        host.close_native_window().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn committed_context_advances_without_window_redraw_and_stops_at_capture_close() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(){}};",
        );
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        owner
            .enable_visual(
                host.view.snapshot.clone().unwrap(),
                host.render_input.controller.clone(),
                Arc::default(),
            )
            .unwrap();
        host.render_owner = Some(owner);
        host.native_display_schedule.redraw_started(Instant::now());
        assert!(
            host.publish_committed_ui(Instant::now()).unwrap(),
            "Even an unchanged/non-active UI projection must advance its context watermark"
        );
        assert_eq!(
            host.native_display_schedule.decision(
                Instant::now() + Duration::from_secs(1),
                true,
                false
            ),
            native_display_schedule::Decision::Idle
        );
        let (tx, rx) = mpsc::channel();
        host.render_owner
            .as_mut()
            .unwrap()
            .control(move |s| {
                tx.send((s.work.context_updates, s.context_identity.clone()))
                    .unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        let (updates, identity) = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(updates, 1);
        assert_eq!(
            identity,
            Some(
                commit_identity::snapshot_identity(
                    host.view.snapshot
                        .as_ref()
                        .map(ai_game_presentation::snapshot::Snapshot::header)
                        .unwrap()
                )
                .unwrap()
            )
        );
        host.render_owner.as_mut().unwrap().context_closed = true;
        assert!(!host.publish_committed_ui(Instant::now()).unwrap());
        host.close_native_window().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn finite_capture_closes_admission_and_acks_all_accepted_context_cost() {
        for cancel in [false, true] {
            let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
                "exports.movement={onFixedUpdate(){}};",
            );
            host.smoke_frames = Some(1);
            let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
            owner
                .enable_visual(
                    host.view.snapshot.clone().unwrap(),
                    host.render_input.controller.clone(),
                    Arc::default(),
                )
                .unwrap();
            owner
                .frame(Frame {
                    snapshot: host.view.snapshot.clone(),
                    update: None,
                    invalidations: 0,
                    tick: 0,
                    visible: false,
                    smoke_ready: true,
                    applied_inputs: 0,
                    ui: None,
                    host_cpu: Duration::from_millis(2),
                    queued: Instant::now(),
                    viewport: PhysicalSize::new(1280, 720),
                })
                .unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            // Wait for the request without consuming it: exercise receipt in
            // submit_render_frame itself, including its deferred admission cost.
            let (tx, rx) = mpsc::channel();
            loop {
                let tx = tx.clone();
                owner
                    .control(move |s| {
                        tx.send(s.capture_requested).unwrap();
                        Ok(Message::Control)
                    })
                    .unwrap();
                if rx.recv_timeout(Duration::from_secs(2)).unwrap() {
                    break;
                }
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(1));
            }
            if cancel {
                owner.stop();
                let state = owner.join().unwrap();
                assert!(state.capture_requested && !state.capture_ready && state.work.retired);
                assert_eq!(state.work.frames, 0);
            } else {
                host.render_deferred_admission = Duration::from_millis(3);
                host.render_owner = Some(owner);
                host.submit_render_frame().unwrap();
                assert!(host.render_deferred_admission.is_zero());
                assert!(host.render_owner.as_ref().unwrap().context_closed);
                host.submit_render_frame().unwrap();
                assert!(host.render_deferred_admission.is_zero());
                let (tx, rx) = mpsc::channel();
                host.render_owner
                    .as_mut()
                    .unwrap()
                    .control(move |s| {
                        s.presentation_visible = false;
                        tx.send((s.capture_ready, s.host_cpu, s.work.context_updates))
                            .unwrap();
                        Ok(Message::Control)
                    })
                    .unwrap();
                let (ready, cpu, updates) = rx.recv_timeout(Duration::from_secs(2)).unwrap();
                assert!(ready);
                assert!(cpu >= Duration::from_millis(5));
                assert_eq!(updates, 1);
                host.finish_render_owner().unwrap();
            }
            host.close_native_window().unwrap();
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn render_failure_cannot_skip_simulation_and_ui_retirement() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(){}};",
        );
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        owner
            .control(|_| panic!("render-shutdown-injection"))
            .unwrap();
        host.render_owner = Some(owner);
        assert_eq!(
            host.close_native_window().unwrap_err(),
            "RENDER_OWNER_PANIC"
        );
        assert!(
            host.application.is_closed()
                && host.native_worker.is_none()
                && host.audio.device.is_none()
                && host.render_owner.is_none()
        );
        assert_eq!(
            host.render_service_report.as_ref().unwrap()["retired"],
            true
        );
        std::fs::remove_dir_all(root).unwrap();
    }
    fn host() -> GameHost {
        let (program, scene) = crate::application_execution_tests::tests::fixture();
        let package=serde_json::from_value(json!({"schemaVersion":"3.0.0","sdkVersion":"game-sdk/2","kind":"ai-game-studio/player-package",
            "project":{"id":"fixture:render-owner","name":"Render owner","version":"1"},"scene":scene,
            "runtime":{"tickRate":60,"manifest":{},"modules":[],"memoryBytes":67108864,"stackBytes":1048576,"native":program}})).unwrap();
        GameHost::new(package, PathBuf::new())
    }
    #[test]
    fn blocked_render_does_not_block_authoritative_input_or_audio_admission() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(ctx){ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readInput('input:move')||0);}};",
        );
        let worker = host.native_worker.as_mut().unwrap();
        let control = worker
            .activate_dispatch(0, host.interaction.audit.clone())
            .unwrap();
        control.enable_audio_lane().unwrap();
        host.audio.identity = Some(worker.initial_identity().clone());
        host.application.schedule.bind(control.clone());
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (entered_tx, entered) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                entered_tx.send(thread::current().id()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        assert_ne!(
            entered.recv_timeout(Duration::from_secs(2)).unwrap(),
            thread::current().id()
        );
        host.render_owner = Some(owner);
        assert!(host.enqueue_player_input("input:move", 1.));
        control.step().unwrap();
        let end = Instant::now() + Duration::from_secs(2);
        while host.tick < 1 {
            assert!(Instant::now() < end);
            host.poll_native_commits().unwrap();
            thread::yield_now();
        }
        assert_eq!(host.audio.identity.as_ref().unwrap().tick, 1);
        assert_eq!(host.interaction.audit.applied_count(), 1);
        assert!(!host.render_owner.as_ref().unwrap().finished());
        release.send(()).unwrap();
        host.finish_render_owner().unwrap();
        assert_eq!(
            host.render_service_report.as_ref().unwrap()["retired"],
            true
        );
        host.close_native_window().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn reliable_controls_are_fifo_bounded_and_stop_joins_actual_owner() {
        let mut host = host();
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (ready_tx, ready) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                ready_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        ready.recv_timeout(Duration::from_secs(2)).unwrap();
        for tick in 1..=16 {
            owner
                .control(move |state| {
                    assert_eq!(state.tick, tick - 1);
                    state.tick = tick;
                    Ok(Message::Control)
                })
                .unwrap();
        }
        assert_eq!(
            owner.control(|_| Ok(Message::Control)).unwrap_err(),
            "RENDER_COMMAND_CAPACITY"
        );
        owner.stop();
        assert!(!owner.finished());
        release.send(()).unwrap();
        let state = owner.join().unwrap();
        assert_eq!(state.tick, 16);
        assert_eq!(state.work.controls, 17);
        assert!(state.work.retired);
        assert_ne!(state.work.interaction_thread, state.work.render_thread);
    }
    #[test]
    fn panic_is_reported_and_owner_retires_without_successful_frame() {
        let mut host = host();
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let snapshot = Snapshot::from(json!({"tick":1,"payload":{}}));
        let old = Arc::downgrade(&snapshot.0);
        owner
            .control(move |state| {
                state.retired_snapshot = Some(snapshot);
                panic!("render-owner-injection")
            })
            .unwrap();
        let state = owner.join().unwrap();
        assert_eq!(state.fatal_error.as_deref(), Some("RENDER_OWNER_PANIC"));
        assert_eq!(state.work.frames, 0);
        assert!(state.work.retired);
        assert!(state.retired_snapshot.is_none());
        assert!(old.upgrade().is_none());
    }
    #[test]
    fn shared_snapshot_mutation_never_changes_an_in_flight_version() {
        let mut current = Snapshot::from(json!({"tick":1,"payload":{"value":5}}));
        let in_flight = current.clone();
        assert!(Arc::ptr_eq(&current.0, &in_flight.0));
        current.make_mut()["tick"] = json!(2);
        assert_eq!(in_flight.header()["tick"], 1);
        assert_eq!(current.header()["tick"], 2);
        assert_eq!(current.observe()["payload"], in_flight.observe()["payload"]);
    }
    #[test]
    fn previous_snapshot_retires_before_complete_frame_accounting_for_every_outcome() {
        for outcome in [
            complete_frame_profile::Outcome::Deferred,
            complete_frame_profile::Outcome::Discarded("test-failure"),
            complete_frame_profile::Outcome::Presented {
                sampled: true,
                capture: false,
            },
        ] {
            let mut host = host();
            host.render_output.as_mut().unwrap().complete_frame_profile =
                Some(complete_frame_profile::Profile::new(1));
            let mut state = host.make_render_state();
            let snapshot = Snapshot::from(json!({"tick":7,"payload":{"drawables":[]}}));
            let old = Arc::downgrade(&snapshot.0);
            state.retired_snapshot = Some(snapshot);
            state.host_cpu = Duration::from_millis(2);
            let started = Instant::now() - Duration::from_millis(1);
            state.finish_frame_profile(Some(started), outcome);
            assert!(old.upgrade().is_none());
            assert!(state.retired_snapshot.is_none());
            assert!(state.host_cpu.is_zero());
            let profile = state
                .output
                .complete_frame_profile
                .as_ref()
                .unwrap()
                .report();
            assert_eq!(profile["observedCallbacks"], 1);
            assert!(profile["observedCpuMs"].as_f64().unwrap() >= 3.);
        }
    }
    #[test]
    fn busy_window_admission_cost_is_retained_at_retirement() {
        let mut host = host();
        host.render_output.as_mut().unwrap().complete_frame_profile =
            Some(complete_frame_profile::Profile::new(1));
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (ready_tx, ready) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                ready_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        ready.recv_timeout(Duration::from_secs(2)).unwrap();
        owner.busy = true;
        host.render_owner = Some(owner);
        host.submit_render_frame().unwrap();
        assert!(!host.render_deferred_admission.is_zero());
        let expected = host.render_deferred_admission;
        release.send(()).unwrap();
        host.finish_render_owner().unwrap();
        let report = host
            .render_output
            .as_mut()
            .unwrap()
            .complete_frame_profile
            .as_ref()
            .unwrap()
            .report();
        assert_eq!(report["observedCpuMs"], expected.as_secs_f64() * 1000.);
        assert_eq!(report["discardedCpuMs"], report["observedCpuMs"]);
        assert_eq!(report["pendingCpuMs"], 0.);
    }
    #[test]
    fn missing_committed_visual_is_terminal_and_accounts_cpu_without_scene_fallback() {
        let mut host = host();
        host.render_output.as_mut().unwrap().complete_frame_profile =
            Some(complete_frame_profile::Profile::new(1));
        let mut state = host.make_render_state();
        assert!(host.render_output.is_none());
        state.draw();
        assert_eq!(
            state.fatal_error.as_deref(),
            Some("VISUAL_COMMITTED_SNAPSHOT_REQUIRED")
        );
        assert!(state.exit_requested);
        assert_eq!(state.frames_presented, 0);
        let report = state
            .output
            .complete_frame_profile
            .as_ref()
            .unwrap()
            .report();
        assert_eq!(report["completedPresentations"], 0);
        assert_eq!(report["pendingCpuMs"], 0.);
    }
    #[test]
    fn busy_redraw_retries_only_after_actual_frame_completion() {
        let mut host = host();
        let snapshot_owner = crate::ExecutionOwner::open(
            host.package.runtime.native.as_ref().unwrap(),
            &host.package.scene,
        )
        .unwrap();
        host.view.snapshot = Some(
            snapshot_owner
                .visual
                .snapshot(snapshot_owner.source())
                .into(),
        );
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (entered_tx, entered) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                entered_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        entered.recv_timeout(Duration::from_secs(2)).unwrap();
        owner
            .frame(Frame {
                snapshot: host.view.snapshot.clone(),
                update: None,
                invalidations: 0,
                tick: 0,
                visible: true,
                smoke_ready: false,
                applied_inputs: 0,
                ui: None,
                host_cpu: Duration::ZERO,
                queued: Instant::now(),
                viewport: PhysicalSize::new(1280, 720),
            })
            .unwrap();
        host.render_owner = Some(owner);
        assert!(
            host.render_output.is_none(),
            "the active renderer has sole ownership"
        );
        let now = Instant::now();
        host.native_display_schedule
            .redraw_started(now - Duration::from_millis(100));
        host.native_display_schedule.changed();
        assert_eq!(
            host.native_display_schedule.decision(now, true, false),
            crate::native_display_schedule::Decision::Request
        );
        host.submit_render_frame().unwrap();
        assert_eq!(
            host.native_display_schedule.report()["waitingForRender"],
            true
        );
        assert_eq!(
            host.native_display_schedule
                .decision(Instant::now(), true, true),
            crate::native_display_schedule::Decision::Idle
        );
        release.send(()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        while host.render_owner.as_ref().unwrap().busy {
            host.poll_render_owner().unwrap();
            assert!(Instant::now() < deadline);
            thread::yield_now();
        }
        assert_eq!(
            host.native_display_schedule.report()["waitingForRender"],
            false
        );
        assert_eq!(
            host.native_display_schedule
                .decision(Instant::now(), true, false),
            crate::native_display_schedule::Decision::Request
        );
        host.finish_render_owner().unwrap();
    }
    #[test]
    fn single_frame_credit_rejects_a_second_frame_without_waiting() {
        let mut host = host();
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (ready_tx, ready) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                ready_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        ready.recv_timeout(Duration::from_secs(2)).unwrap();
        let frame = || Frame {
            snapshot: None,
            update: None,
            invalidations: 0,
            tick: 0,
            visible: true,
            smoke_ready: false,
            applied_inputs: 0,
            ui: None,
            host_cpu: Duration::ZERO,
            queued: Instant::now(),
            viewport: PhysicalSize::new(1280, 720),
        };
        owner.frame(frame()).unwrap();
        assert_eq!(
            owner.frame(frame()).unwrap_err(),
            "RENDER_FRAME_ALREADY_IN_FLIGHT"
        );
        release.send(()).unwrap();
        let state = owner.join().unwrap();
        assert_eq!(state.work.frames, 1);
        assert!(state.work.retired);
    }
    #[test]
    fn replacement_waits_for_render_barrier_without_blocking_the_interaction_owner() {
        let (mut host, root, _) = crate::native_persistence_window::tests::app_with_code(
            "exports.movement={onFixedUpdate(ctx){}};",
        );
        let worker = host.native_worker.as_mut().unwrap();
        let control = worker
            .activate_dispatch(0, host.interaction.audit.clone())
            .unwrap();
        control.enable_audio_lane().unwrap();
        host.audio.identity = Some(worker.initial_identity().clone());
        host.application.schedule.bind(control.clone());
        let mut owner = RenderOwner::start(host.make_render_state(), Arc::new(|| {})).unwrap();
        let (ready_tx, ready) = mpsc::channel();
        let (release, blocked) = mpsc::channel();
        owner
            .control(move |_| {
                ready_tx.send(()).unwrap();
                blocked.recv_timeout(Duration::from_secs(5)).unwrap();
                Ok(Message::Control)
            })
            .unwrap();
        ready.recv_timeout(Duration::from_secs(2)).unwrap();
        host.render_owner = Some(owner);
        control
            .save("save:render-barrier", "campaign", false)
            .unwrap();
        let end = Instant::now() + Duration::from_secs(3);
        while host
            .application.persistence
            .receipts
            .back()
            .is_none_or(|r| r["status"] != "saved")
        {
            assert!(Instant::now() < end);
            host.poll_native_commits().unwrap();
            thread::yield_now();
        }
        let previous = host.native_commit_identity.clone();
        control
            .save("load:render-barrier", "campaign", true)
            .unwrap();
        while !host.application.replacement.awaiting_render() {
            assert!(Instant::now() < end);
            host.poll_native_commits().unwrap();
            thread::yield_now();
        }
        assert_eq!(host.native_commit_identity, previous);
        assert!(!host.poll_native_commits().unwrap());
        assert_eq!(
            host.application.persistence.receipts.back().unwrap()["status"],
            "saved"
        );
        release.send(()).unwrap();
        while host.application.replacement.awaiting_render() {
            assert!(Instant::now() < end);
            host.poll_render_owner().unwrap();
            thread::yield_now();
        }
        assert_eq!(
            host.application.persistence.receipts.back().unwrap()["status"],
            "loaded"
        );
        assert_ne!(host.native_commit_identity, previous);
        assert!(host.render_frame_changed);
        host.close_native_window().unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
}
