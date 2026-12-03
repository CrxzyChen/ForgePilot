//! Window-side persistence scheduling. Worker ownership keeps I/O off Winit.
use crate::GameHost;
use ai_game_presentation::frame::CommittedFrame;
use ai_game_presentation::frame::PersistenceReceipt;
use serde_json::{Value, json};
use std::time::Instant;

impl GameHost {
    pub(super) fn accept_native_persistence_frame(
        &mut self,
        frame: &mut CommittedFrame,
    ) -> Result<(), String> {
        self.application.persistence.accept_frame(
            frame,
            self.native_worker.as_ref().is_some_and(|w| w.scheduled()),
        )
    }
    pub(super) fn poll_native_commits(&mut self) -> Result<bool, String> {
        let _phase = crate::game_host_profile::scope("commit.poll");
        if self.application.replacement.awaiting_render() {
            return Ok(false);
        }
        self.check_projection_deadline(Instant::now())?;
        if self.native_commit_identity.is_none() {
            let worker = self.native_worker.as_ref().ok_or("NATIVE_WORKER_MISSING")?;
            self.interaction.sync_game_route(worker.initial_game_pause().map(|c|ai_game_runtime::input::GameRoute {session:worker.initial_identity().session.clone(),revision:c.route_revision}));
            self.native_commit_identity = Some(
                self.native_worker
                    .as_ref()
                    .ok_or("NATIVE_WORKER_MISSING")?
                    .initial_identity()
                    .clone(),
            );
        }
        let scheduled = self
            .native_worker
            .as_ref()
            .ok_or("NATIVE_WORKER_MISSING")?
            .scheduled();
        let mut changed = false;
        // At most the bounded handoff capacity per dispatch; preserve exact order.
        for _ in 0..if scheduled { 8 } else { 1 } {
            self.poll_native_audio_lane()?;
            let frame = self.native_worker.as_mut().unwrap().poll()?;
            let mut consumed = frame.is_some();
            if let Some(frame) = frame {
                changed = true;
                if !scheduled {
                    self.application.schedule.completed(Instant::now());
                }
                self.receive_native_frame(frame)?;
            }
            if let Some(receipt) = self.native_worker.as_mut().unwrap().poll_persistence()? {
                consumed = true;
                changed |= receipt.snapshot.is_some();
                self.receive_native_persistence(receipt)?;
            }
            if let Some(refresh) = self
                .native_worker
                .as_mut()
                .unwrap()
                .poll_projection_refresh()?
            {
                consumed = true;
                changed = true;
                self.receive_projection_refresh(refresh)?;
            }
            if !consumed || self.application.replacement.awaiting_render() {
                break;
            }
        }
        Ok(changed)
    }

    pub(crate) fn commit_native_persistence(
        &mut self,
        result: PersistenceReceipt,
    ) -> Result<(), String> {
        let _phase = crate::game_host_profile::scope("commit.restore-install");
        let kind = if result.snapshot.is_some() {
            ai_game_runtime::commit::CommitKind::Replacement
        } else {
            ai_game_runtime::commit::CommitKind::Control
        };
        self.validate_native_commit(
            &result.identity,
            result.tick,
            kind,
            result.snapshot.as_ref(),
            None,
            result.audio.as_ref(),
        )?;
        // Request ownership is checked before retiring renderer/UI resources;
        // consume the request only when the corresponding result is installed.
        self.application.persistence.validate_receipt(&result.receipt)?;
        if result.snapshot.is_some() {self.accessibility.clear();}
        if result.snapshot.is_some() {self.audio_input.retire("scene-replaced")?;}
        if result.snapshot.is_some() {self.media.retire("scene-replaced",self.render_owner.as_mut(),self.render_output.as_mut())?;}
        let ticket = if result.snapshot.is_some() {
            Some(
                self.application.replacement
                    .begin(&result, self.render_owner.is_some())?,
            )
        } else {
            None
        };
        if let (Some(ticket), Some(owner)) = (ticket.as_ref(), self.render_owner.as_mut()) {
            crate::render_timeline::point("window.restore-barrier-queued", result.tick);
            let ticket = ticket.clone();
            if let Err(error) = owner.control(move |state| state.replace_scene(ticket, result)) {
                self.application.replacement.fail(&error);
                return Err(error);
            }
            return Ok(());
        }
        self.install_native_persistence(result, ticket, None)
    }
    pub(crate) fn complete_render_replacement(
        &mut self,
        ticket: ai_game_application::replacement::Ticket,
        result: PersistenceReceipt,
        ui_entries: usize,
        paint_report: Option<Value>,
    ) -> Result<(), String> {
        // A foreign/duplicate completion must not mutate the current UI or inputs.
        self.application.replacement.rendered(&ticket, &result)?;
        self.validate_native_commit(
            &result.identity,
            result.tick,
            ai_game_runtime::commit::CommitKind::Replacement,
            result.snapshot.as_ref(),
            None,
            result.audio.as_ref(),
        )
        .map_err(|error| {
            self.application.replacement.fail(&error);
            error
        })?;
        self.application.persistence
            .validate_receipt(&result.receipt)
            .map_err(|error| {
                self.application.replacement.fail(&error);
                error
            })?;
        if let (Some(ui), Some(report)) = (&mut self.view.ui, paint_report) {
            ui.painted(report);
        }
        self.install_native_persistence(result, Some(ticket), Some(ui_entries))
    }
    fn install_native_persistence(
        &mut self,
        mut result: PersistenceReceipt,
        ticket: Option<ai_game_application::replacement::Ticket>,
        ui_entries: Option<usize>,
    ) -> Result<(), String> {
        let installed: Result<(), String> = (|| {
            let replacement = result.snapshot.is_some();
            let install_started = Instant::now();
            if replacement {
                crate::render_timeline::point("window.restore-install-start", result.tick);
            }
            self.application.persistence.admit_receipt(&result.receipt)?;
            let recovery = self.application.replacement.is_recovery(&result.receipt);
            if let Some(snapshot) = result.snapshot {
                let source = result.ui.take().ok_or("NATIVE_UI_REPLACEMENT_MISSING")?;
                let mut next_ui = crate::ui_context::UiContext::open::<crate::ui_files::UiFiles>(
                    &source,
                    &self.asset_root,
                    crate::ui_configuration::observe_from_environment()?,
                )?;
                if let (Some(ui), Some(window)) = (&mut next_ui, &self.window) {
                    let size = window.inner_size();
                    ui.resize([size.width, size.height], window.scale_factor())?;
                }
                // Admission above must succeed before touching the current owner.
                // UI2 replacement uses the same explicit lease boundary as close;
                // dropping it by assignment would hide outstanding frame leases.
                let retiring_ui2 = matches!(
                    &self.view.ui,
                    Some(crate::ui_context::UiContext::V2(_))
                );
                self.retire_native_ui(ui_entries)?;
                if retiring_ui2 {
                    result.receipt["nativeUiRetirement"] = json!(self.native_ui_retirement);
                }
                self.view.ui = next_ui;
                self.interaction.shift = false;
                // Offscreen diagnostics own output locally; ordinary replacement already ran on RenderOwner.
                if let Some(output) = &mut self.render_output {
                    if let Some(receipt) = output
                        .server
                        .replace_offscreen_scene(&snapshot, result.controller.as_ref())?
                    {
                        result.receipt["sceneResources"] = receipt;
                    }
                }
                if let Some(actions) = result.input_actions.take() {
                    self.interaction.replace_context(actions);
                }
                // Old-world input is explicitly cancelled, never replayed in the
                // restored world. Physical state is sampled into a new input frame.
                self.interaction
                    .audit
                    .cancelled(&self.interaction.pending, self.tick);
                let mut cancelled = result.receipt["cancelledInputs"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
                cancelled.extend(std::mem::take(&mut self.interaction.pending));
                result.receipt["cancelledInputs"] = json!(cancelled);
                self.interaction.sync_game_route(result.game_pause.map(|c|ai_game_runtime::input::GameRoute {session:result.identity.session.clone(),revision:c.route_revision}));
                if self.entry_pending() {
                    self.interaction.cancel_devices();
                    self.devices.cancel();
                }
                self.interaction.clear_release_fence();
                self.application.persistence.pending.clear();
                self.application.persistence.last_inputs.clear();
                self.tick = result.tick;
                // The committed session changes pose/cadence identity, not the verified
                // resource version or device. Presentation fences old candidates itself.
                self.render_input.install(result.controller.take(), None);
                if let Some(output) = &mut self.render_output {
                    output
                        .server
                        .replace_controller(self.render_input.controller.clone());
                }
                self.view.replace_snapshot(Some(snapshot.into()));
                self.render_frame_changed = true;
                if let Some(audio) = result.audio.take() {
                    let resources = self.view.snapshot
                        .as_ref()
                        .map(ai_game_presentation::snapshot::Snapshot::header)
                        .and_then(|s| s["payload"]["resources"].as_array())
                        .cloned()
                        .unwrap_or_default();
                    self.accept_native_audio(audio, Some(resources));
                }
                self.application.schedule
                    .restored(Instant::now(), &mut self.last_tick);
                if self.application.cancel_requested_at().is_none() {
                    for input in self.interaction.resample() {
                        let action = input.action;
                        let value = input.value;
                        if let Some(control) = self
                            .native_worker
                            .as_ref()
                            .and_then(|w| w.scheduled_control())
                        {
                            control.input(&action, value, "restore_sync")?;
                            continue;
                        }
                        if self.interaction.pending.len() >= 256 {
                            return Err("NATIVE_INPUT_QUEUE_LIMIT".into());
                        }
                        let sequence = self.interaction.audit.accept(
                            &action,
                            value,
                            self.tick,
                            self.interaction.pending.len() + 1,
                            "restore_sync",
                        );
                        self.interaction.pending.push(json!({"action":action,"value":value,"tick":self.tick,"auditSequence":sequence}));
                    }
                }
                if let Some(control) = self
                    .native_worker
                    .as_ref()
                    .and_then(|w| w.scheduled_control())
                {
                    if self.application.cancel_requested_at().is_none()
                        && let Some(visual) = control.visual()
                    {
                        visual.install(
                            self.view.snapshot
                                .clone()
                                .ok_or("VISUAL_REPLACEMENT_MISSING")?,
                            self.render_input.controller.clone(),
                            self.render_input.versions.clone(),
                        )?;
                    }
                    control.restored()?;
                }
            }
            self.application.persistence.complete(&result.receipt);
            let resume = self.application.replacement.complete_receipt(&result.receipt);
            if resume && self.application.cancel_requested_at().is_none() {
                self.application.schedule
                    .resume(Instant::now(), &mut self.last_tick)?;
            }
            if recovery {
                self.refresh_native_recovery_title();
                eprintln!(
                    "{}",
                    json!({"kind":"native-recovery/1","receipt":result.receipt,"tick":self.tick})
                );
            }
            if let (Some(probe), Some(retirement)) = (
                &self.window_input_probe,
                result.receipt.get("nativeUiRetirement"),
            ) {
                probe.emit(
                    "ui-retired",
                    self.tick,
                    json!({
                        "originSession":result.receipt["originSession"],
                        "requestId":result.receipt["requestId"],
                        "retirement":retirement,
                    }),
                );
            }
            if self.audio.identity.is_some() {
                self.audio.identity = Some(result.identity.clone());
            }
            self.native_commit_identity = Some(result.identity);
            if replacement {
                crate::render_timeline::point("window.restore-identity-ready", self.tick);
            }
            let refresh = ticket
                .as_ref()
                .map(|ticket| self.application.replacement.installed(ticket))
                .transpose()?
                .flatten();
            // The retired renderer can consume the new visual state only after its
            // matching UI context. Publish here, including while simulation is paused.
            if replacement && !self.publish_committed_ui(install_started)? {
                self.native_display_schedule.changed();
            }
            self.application.persistence.record(result.receipt);
            self.sync_native_audio();
            self.report_native_debug("persistence");
            if let Some(refresh) = refresh {
                self.receive_projection_refresh(refresh)?;
            }
            Ok(())
        })();
        if let Err(error) = &installed {
            if ticket.is_some() {
                self.application.replacement.fail(error);
            }
        }
        installed
    }
    pub(super) fn dispatch_native_persistence(&mut self) -> Result<bool, String> {
        let worker = self.native_worker.as_mut().ok_or("NATIVE_WORKER_MISSING")?;
        if worker.in_flight() {
            return Ok(true);
        }
        let Some((session, id)) = self.application.persistence.pending.front() else {
            return Ok(false);
        };
        worker.submit_sdk_persistence(session, id)?;
        self.application.persistence.in_flight = self.application.persistence.pending.pop_front();
        Ok(true)
    }
    pub(super) fn cancel_native_persistence(&mut self, inflight: bool) {
        self.application.persistence.cancel(inflight);
    }
    pub(super) fn begin_native_close(&mut self, sent: Instant) -> Result<(), String> {
        self.apply_lifecycle(ai_game_application::lifecycle::Event::Close);
        self.application.request_close(sent, self.tick,
            self.native_worker.as_ref().is_some_and(|w| w.in_flight()));
        if self.native_worker.is_some() {
            self.request_native_cancel()?;
        } else {
            self.close_native_window()?;
            self.application.complete_close();
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "../native_persistence_window_test.rs"]
pub(crate) mod tests;
