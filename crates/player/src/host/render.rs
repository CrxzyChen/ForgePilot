//! Window composition and lifecycle receipts; renderer owns its own state.
use crate::render_service_owner::*;
use crate::*;
impl GameHost {
    pub(crate) fn make_render_state(&mut self) -> State {
        let mut output = self
            .render_output
            .take()
            .expect("render output transferred once");
        output.server.settings.scene_entry = self.scene_entry.clone();
        output.server.settings.camera_surface = self.package.camera_surface.clone();
        output.server.settings.shadow_focus = self.package.shadow_focus.clone();
        self.render_input.install_shared(
            output.server.controller_frame().cloned(),
            output.server.shared_versions(),
        );
        self.render_frame_changed = false;
        State::new(
            output,
            Start {
                texture_preparation: self.package.texture_preparation.clone(),
                mesh_lod_preparation: self.package.mesh_lod_preparation.clone(),
                project_id: self.package.project.id.clone(),
                asset_root: self.asset_root.clone(),
                window: self.window.clone(),
                window_input_probe: self.window_input_probe.clone(),
                commit_ledger: self.commit_ledger.clone(),
                smoke_frames: self.smoke_frames,
                smoke_tick: self.smoke_tick,
                smoke_capture: self.smoke_capture.clone(),
                render_snapshot: self.view.snapshot.clone(),
                tick: self.tick,
                presentation_visible: self.presentation_visible,
                gpu_profile_limit: self.gpu_profile_limit,
                frames_presented: self.frames_presented,
            },
        )
    }

    pub(crate) fn complete_render_initialization(&mut self) -> Result<(), String> {
        let _phase = crate::game_host_profile::scope("startup.activate");
        // A late successful device creation is never authority to revive a closed host.
        if self.application.cancel_requested_at().is_some() || self.application.is_closed() {
            return Ok(());
        }
        self.render_startup.ok_or("RENDER_STARTUP_READY_STATE")?;
        self.application.schedule
            .restored(Instant::now(), &mut self.last_tick);
        if let Some(worker) = &mut self.native_worker {
            let paused = self.application.schedule.paused();
            self.interaction.sync_game_route(worker.initial_game_pause().map(|c|ai_game_runtime::input::GameRoute {session:worker.initial_identity().session.clone(),revision:c.route_revision}));
            let control = worker.activate_dispatch(self.tick, self.interaction.audit.clone())?;
            control.adopt_initial_inputs(&mut self.interaction.pending)?;
            if let Some(channel) = self
                .audio
                .device
                .as_mut()
                .map(|audio| audio.attach_direct(worker.initial_identity().clone()))
                .transpose()?
                .flatten()
            {
                control.enable_direct_audio(channel)?;
            } else {
                control.enable_audio_lane()?;
            }
            let snapshot = self.view.snapshot
                .clone()
                .ok_or("VISUAL_INITIAL_SNAPSHOT")?;
            // Startup transferred the initial controller to RenderOwner. Its
            // immutable DTO is captured once, with no recurring palette copy.
            let owner = self.render_owner.as_mut().ok_or("RENDER_OWNER_MISSING")?;
            let visual = owner.enable_visual(
                snapshot,
                self.render_input.controller.clone(),
                self.render_input.versions.clone(),
            )?;
            control.enable_visual(visual)?;
            self.audio.identity = Some(worker.initial_identity().clone());
            control.stop_at(self.smoke_tick.or(self.commit_profile_limit));
            self.application.schedule.bind(control.clone());
            if !paused {
                self.application.schedule
                    .resume(Instant::now(), &mut self.last_tick)
                    .map_err(str::to_owned)?;
            }
            if let Some(host) = &self.native_game_host {
                let wake = self
                    .native_game_host_proxy
                    .as_ref()
                    .ok_or("NATIVE_HOST_WAKE_MISSING")?
                    .clone();
                let close = wake.clone();
                host.start(
                    control,
                    move || {
                        wake.send_event(scheduling_probe::ProbeEvent::NativeReady(
                            render_timeline::Wake::capture(),
                        ))
                        .map_err(|_| ())
                    },
                    move || {
                        close
                            .send_event(scheduling_probe::ProbeEvent::NativeClose {
                                sent: Instant::now(),
                            })
                            .map_err(|_| ())
                    },
                )?;
            }
        }
        self.render_startup = None;
        self.native_display_schedule.changed();
        if let Some(probe) = &self.window_input_probe {
            probe.emit(
                "render-startup",
                self.tick,
                json!({"stage":"activated","owner":"interaction"}),
            );
        }
        Ok(())
    }
    pub(crate) fn start_render_owner(&mut self) -> Result<(), String> {
        let state = self.make_render_state();
        let proxy = self
            .render_proxy
            .as_ref()
            .ok_or("RENDER_WAKE_MISSING")?
            .clone();
        let wake = Arc::new(move || {
            let _ = proxy.send_event(scheduling_probe::ProbeEvent::NativeReady(
                render_timeline::Wake::capture(),
            ));
        });
        self.render_owner = Some(RenderOwner::start(state, wake)?);
        Ok(())
    }
    pub(crate) fn poll_render_owner(&mut self) -> Result<bool, String> {
        self.poll_render_owner_inner(false)
    }
    fn acknowledge_render_context(&mut self) -> Result<(), String> {
        let Some(owner) = &mut self.render_owner else {
            return Ok(());
        };
        if !owner.needs_context_ack() {
            return Ok(());
        }
        let cpu = std::mem::take(&mut self.render_deferred_admission);
        if let Err(error) = owner.finish_context(cpu) {
            self.render_deferred_admission += cpu;
            return Err(error);
        }
        Ok(())
    }
    pub(super) fn poll_render_owner_inner(
        &mut self,
        defer_context_ack: bool,
    ) -> Result<bool, String> {
        let _phase = crate::game_host_profile::scope("render.consume");
        let mut exit = false;
        loop {
            let Some(owner) = &mut self.render_owner else {
                return Ok(exit);
            };
            let Some(message) = owner.poll()? else { break };
            match message {
                Message::CaptureBoundary => {}
                Message::StartupSurface(instance) => {
                    #[cfg(any(target_os="android",target_os="ios"))]
                    if self.mobile.surface_suspended {self.mobile.startup=Some(instance);continue;}
                    let _phase = crate::game_host_profile::scope("startup.surface-acquisition");
                    if self.application.cancel_requested_at().is_some() || self.application.is_closed() {
                        continue;
                    }
                    if self.render_startup.is_none() {
                        return Err("RENDER_STARTUP_SURFACE_STATE".into());
                    }
                    let surface = ai_game_platform_drivers::graphics::Graphics::surface(
                        &instance,
                        self.window.as_ref(),
                    )?;
                    self.render_owner
                        .as_mut()
                        .unwrap()
                        .initialize_device(surface)?;
                }
                Message::Initialized => {
                    self.complete_render_initialization()?;
                }
                Message::Frame(result) => {
                    if let Some(hit) = &result.ui_view {
                        if self.view.presented(hit, result.ui_commit.as_ref())? {
                            // Only a focus change needs new UI paint. Installing
                            // visible hit-test authority is not new scene demand.
                            self.native_display_schedule.changed();
                        }
                    }
                    self.native_display_schedule.render_ready();
                    if let (Some(ui), Some(report)) = (&mut self.view.ui, result.ui_paint) {
                        ui.painted(report);
                    }
                    self.frames_presented = result.frames;
                    // Autonomous rendering owns its GPU-completion demand.
                    // Sending it back through Winit duplicated each UI context.
                    self.render_pending = result.pending
                        && self
                            .render_owner
                            .as_ref()
                            .is_some_and(|owner| !owner.autonomous());
                    if let Some(observation) = &mut self.native_host_observation {
                        for (tick, at) in result.presented {
                            observation.presented_at(tick, at);
                        }
                    }
                    if let Some(error) = result.error {
                        return Err(error);
                    }
                    if self.application.cancel_requested_at().is_none()
                        && !self.application.is_closed()
                        && let Some((instance, generation)) = result.surface_recovery
                    {
                        #[cfg(any(target_os="android",target_os="ios"))]
                        if self.mobile.surface_suspended {continue;}
                        // Raw window handles are acquired only on the interaction owner.
                        let surface = ai_game_platform_drivers::graphics::Graphics::surface(
                            &instance,
                            self.window.as_ref(),
                        )?;
                        self.render_owner
                            .as_mut()
                            .unwrap()
                            .control(move |state| state.restore_surface(surface, generation))?;
                    }
                    exit |= result.exit;
                }
                Message::Control => {}
                Message::Replacement(ticket, result, ui_entries, paint_report) => {
                    self.complete_render_replacement(ticket, result, ui_entries, paint_report)?;
                }
                Message::Failed(error) => {
                    self.application.replacement.fail(&error);
                    return Err(error);
                }
            }
        }
        if !defer_context_ack {
            self.acknowledge_render_context()?;
        }
        Ok(exit)
    }
    pub(crate) fn submit_render_frame(&mut self) -> Result<(), String> {
        // Finite collection has explicitly closed context admission. This is a
        // lifecycle boundary, before paint capture or any frame admission work.
        if self
            .render_owner
            .as_ref()
            .is_some_and(|owner| owner.context_closed())
        {
            return Ok(());
        }
        let host_started = Instant::now();
        let result = self.admit_render_frame(host_started);
        if !matches!(result, Ok(true)) {
            self.render_deferred_admission += host_started.elapsed();
        }
        if result.is_ok() {
            self.acknowledge_render_context()?;
        }
        result.map(|_| ())
    }
    fn admit_render_frame(&mut self, host_started: Instant) -> Result<bool, String> {
        if self.poll_render_owner_inner(true)? {
            self.render_exit = true;
            return Ok(false);
        }
        if self
            .render_owner
            .as_ref()
            .is_some_and(|owner| owner.context_closed())
        {
            return Ok(false);
        }
        self.native_display_schedule.redraw_started(Instant::now());
        if self.native_worker.is_some()
            && !self.application.is_closed()
            && self.application.cancel_requested_at().is_none()
            && self.fatal_error.is_none()
        {
            self.poll_native_commits()?;
        }
        if self.render_startup.is_some()
            || self.application.replacement.awaiting_render()
            || self.native_projection_recovery.is_some()
            || self.application.is_closed()
            || self.application.cancel_requested_at().is_some()
        {
            return Ok(false);
        }
        let Some(owner) = &self.render_owner else {
            return Ok(false);
        };
        if owner.busy() {
            crate::render_timeline::point("window.render-busy", self.tick);
            self.native_display_schedule.defer_for_render();
            return Ok(false);
        }
        self.refresh_presentation_visibility();
        if !self.presentation_visible {
            return Ok(false);
        }
        self.publish_render_context(host_started)
    }
    /// Committed UI already has an authoritative identity. Prepare and publish
    /// its bounded context immediately; do not wait for a second window redraw.
    pub(crate) fn publish_committed_ui(&mut self, started: Instant) -> Result<bool, String> {
        if self.render_startup.is_some()
            || self.application.replacement.awaiting_render()
            || self.native_projection_recovery.is_some()
            || self.application.is_closed()
            || self.application.cancel_requested_at().is_some()
            || self
                .render_owner
                .as_ref()
                .is_none_or(|o| !o.autonomous() || o.context_closed())
        {
            return Ok(false);
        }
        self.publish_render_context(started)
    }
    fn publish_render_context(&mut self, host_started: Instant) -> Result<bool, String> {
        crate::render_timeline::point("window.ui-paint-start", self.tick);
        let ui = self.view.prepare_ui()?;
        crate::render_timeline::point("window.ui-paint-ready", self.tick);
        let update = if std::mem::take(&mut self.render_frame_changed) {
            Some(self.render_input.take_update())
        } else {
            None
        };
        let frame = Frame {
            snapshot: self.view.snapshot.clone(),
            update,
            invalidations: self.render_input.take_invalidations(),
            tick: self.tick,
            visible: self.presentation_visible,
            smoke_ready: (self.started || self.gpu_profile_limit.is_some())
                && (!self.native_probe_inputs || self.interaction.audit.applied_count() == 256)
                && self.smoke_tick.is_none_or(|t| self.tick == t)
                && (self.native_worker.is_none()
                    || self.scheduling_probe.proxy.is_none()
                    || (self.scheduling_probe.held_ms.is_some()
                        && self.scheduling_probe.receipts.len() == 4)),
            applied_inputs: self.interaction.audit.applied_count(),
            ui,
            host_cpu: host_started.elapsed() + std::mem::take(&mut self.render_deferred_admission),
            queued: Instant::now(),
            viewport: self
                .window
                .as_ref()
                .map_or(PhysicalSize::new(1280, 720), |w| w.inner_size()),
        };
        crate::render_timeline::point("window.render-admit", self.tick);
        self.render_owner.as_mut().unwrap().frame(frame)?;
        Ok(true)
    }
    pub(crate) fn finish_render_owner(&mut self) -> Result<(), String> {
        let Some(owner) = self.render_owner.take() else {
            return Ok(());
        };
        let state = owner.join()?.retired();
        let error = state.error.clone();
        if let (Some(ui), Some(report)) = (&mut self.view.ui, state.ui_paint) {
            ui.painted(report);
        }
        self.render_ui_retired_entries = state.ui_entries;
        self.render_service_report = Some(state.work);
        self.frames_presented = state.frames;
        self.render_output = Some(state.output);
        let pending = std::mem::take(&mut self.render_deferred_admission);
        if !pending.is_zero()
            && let Some(profile) = self
                .render_output
                .as_mut()
                .and_then(|o| o.complete_frame_profile.as_mut())
        {
            profile.record(
                pending,
                self.tick,
                complete_frame_profile::Outcome::Discarded("render-admission-retired"),
            );
        }
        error.map_or(Ok(()), Err)
    }
}
