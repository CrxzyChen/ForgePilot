use ai_game_ui::interaction::Input;
use serde_json::json;
impl crate::GameHost {
    /// UI2 requires its painter's retirement receipt when detached. The local
    /// offscreen path closes CPU paint and derived GPU cache entries here.
    /// UI1 keeps post-close state only for the local recovery diagnostics.
    /// An attached Studio host must release it before acknowledging retirement.
    /// A submitted-frame lease failure is terminal, not success.
    pub(crate) fn retire_native_ui(
        &mut self,
        retired_entries: Option<usize>,
    ) -> Result<(), String> {
        if let Some(report) = &self.native_ui_retirement
            && report["status"] == "failed"
        {
            return Err(report["code"]
                .as_str()
                .unwrap_or("NATIVE_UI_CLOSE_FAILED")
                .into());
        }
        if self.native_game_host.is_none()
            && matches!(
                &self.view.ui,
                Some(crate::ui_context::UiContext::V1(_))
            )
        {
            return Ok(());
        }
        self.interaction.shift = false;
        let Some(ui) = self.view.ui.take() else {
            return Ok(());
        };
        let before = ui.report();
        match ui.close() {
            Ok(after) => {
                let textures = retired_entries
                    .or_else(|| self.render_ui_retired_entries.take())
                    .or_else(|| {
                        self.render_output
                            .as_mut()
                            .and_then(|o| o.server.retire_ui())
                    });
                self.native_ui_retirement = Some(
                    json!({"status":"completed","before":before,"after":after,
                    "gpuCacheEntriesRetired":textures,"scope":"UI CPU owner and derived texture-cache entries only; excludes submitted GPU work and driver residency."}),
                );
                Ok(())
            }
            Err(error) => {
                self.native_ui_retirement = Some(
                    json!({"status":"failed","code":error,"before":before,
                    "scope":"External frame leases prevented proven retirement; no zero-residency claim."}),
                );
                Err(error)
            }
        }
    }
    pub(crate) fn route_native_ui(&mut self, input: Input) -> Result<bool, String> {
        if self.application.replacement.failure().is_some()
            || self.application.is_closed()
            || self.application.cancel_requested_at().is_some()
        {
            return Ok(self.view.ui.is_some());
        }
        let Some(ui) = self.view.ui.as_mut() else {
            return Ok(false);
        };
        let (routed, action) = ui.input(input)?;
        // View-local input changes do not produce a World commit. Request a
        // coalesced context capture so scrolling and focus reach Rendering;
        // the presented receipt remains the only hit-test authority.
        if routed.consumed || matches!(input, Input::Blur | Input::PointerCancel | Input::PointerDown(_) | Input::PointerUp(_)) {
            self.native_display_schedule.changed();
        }
        if let Some(action) = action {
            let session = self
                .native_commit_identity
                .as_ref()
                .map(|i| i.session.as_str())
                .ok_or("NATIVE_UI_SESSION_MISSING")?;
            let target = ui.target(
                routed
                    .activated
                    .as_deref()
                    .ok_or("NATIVE_UI_TARGET_INVALID")?,
                session,
            );
            let (tick, blocked) = self.input_boundary();
            let control = self
                .native_worker
                .as_ref()
                .and_then(|w| w.scheduled_control());
            let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
                control.as_ref().unwrap().input_batch(actions, origin)
            };
            // A full queue rejects the whole gesture; it does not kill the game.
            self.interaction.activate(
                &action,
                target,
                tick,
                blocked,
                control
                    .as_ref()
                    .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
            );
        }
        Ok(routed.consumed)
    }
    pub(crate) fn sync_native_ui_viewport(&mut self) -> Result<(), String> {
        let _phase = crate::game_host_profile::scope("ui.viewport-os-query");
        if let Some(window) = &self.window {
            let size = window.inner_size();
            self.view.resize([size.width, size.height], window.scale_factor())?;
        }
        Ok(())
    }
}
