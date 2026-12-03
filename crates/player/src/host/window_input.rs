//! Host wiring only: device port -> Interaction session -> UI document.
use super::GameHost;
use ai_game_interaction::text::Event;
use ai_game_platform_api::input::{ElementState, KeyCode, PhysicalKey};
use ai_game_platform_drivers::window;
use serde_json::json;
use std::time::Instant;
use winit::event_loop::ActiveEventLoop;
impl GameHost {
    pub(crate) fn request_window_exit(&mut self, event_loop: &ActiveEventLoop) {
        self.accessibility.retire();
        #[cfg(target_os="ios")]
        {
            if self.exit_requested {return;}
            if !self.application.is_closed() {
                if self.application.close_requested_at().is_none() {
                    if let Err(error)=self.begin_native_close(Instant::now()) {self.fatal_error.get_or_insert(error);}
                }
                if !self.application.is_closed() {
                    if let Err(error)=self.poll_native_cancel() {self.fatal_error.get_or_insert(error);}
                    if !self.application.is_closed() {
                        // A retiring worker can emit its last wake before it exits.
                        // UIKit keeps this event loop alive; finish without OS input.
                        event_loop.set_control_flow(winit::event_loop::ControlFlow::WaitUntil(
                            Instant::now()+std::time::Duration::from_millis(2)));
                        return;
                    }
                }
            }
            // UIKit keeps the application process. Retire owned engine resources
            // before acknowledging close; do not pretend EventLoop::exit works.
            self.exit_requested=true;
            self.render_output.take();self.window.take();
            self.mobile.startup.take();self.mobile.resume.take();
            ai_game_platform_drivers::mobile::ios::retire();
            ai_game_platform_drivers::mobile::close();
            if let Some(endpoint)=self.native_game_host.take() {
                if let Err(error)=endpoint.finish(self.tick,self.fatal_error.as_deref()) {self.fatal_error.get_or_insert(error);}
            }
            event_loop.set_control_flow(winit::event_loop::ControlFlow::Wait);return;
        }
        self.exit_requested = true;
        if !self.managed_window {
            crate::window_exit::request(event_loop);
        }
    }
    pub(crate) fn refresh_display(&mut self) {
        if let Some(window) = &self.window {
            self.display = Some(self.displays.observe(window, self.display));
        }
    }
    pub(crate) fn release_text_focus(&mut self) {
        self.text_modifiers = [false; 3];
        self.interaction.shift = false;
        if let Some(entry) = &mut self.view.text_entry {
            entry.input.blur();
        }
        if let Some(window) = &self.window {
            let _ = window::ports::ime(window, false, [0.; 4]);
            let _ = window::ports::capture(window, ai_game_platform_api::window::Capture::Release);
        }
    }
    pub(crate) fn acquire_text_focus(&mut self) {
        if self.application.lifecycle.blocked() || self.application.is_closed() {
            return;
        }
        if let Some(entry) = &mut self.view.text_entry {
            entry.input.focus();
        }
        self.refresh_text_port();
    }
    pub(crate) fn refresh_text_port(&self) {
        if let (Some(window), Some(entry)) = (&self.window, &self.view.text_entry) {
            let _ = window::ports::ime(window, entry.input.ticket().is_some(), entry.candidate());
            // The host's internal plain-text entry is visible in the native title. Game
            // SDK widgets/layout remain a separate contract; no new World row is created.
            let (preedit, _) = entry.input.preedit();
            window.set_title(&format!(
                "{} — {}{}",
                self.package.project.name,
                entry.document.text(),
                preedit
            ));
        }
    }
    pub(crate) fn route_text(
        &mut self,
        event: ai_game_platform_api::input::Ime,
    ) -> Result<bool, String> {
        use ai_game_platform_api::input::Ime;
        let event = match event {
            Ime::Enabled => Event::Enabled,
            Ime::Disabled => Event::Disabled,
            Ime::Preedit(s, r) => Event::Preedit(s, r),
            Ime::Commit(s) => Event::Commit(s),
        };
        self.accept_text(event)
    }
    pub(crate) fn accept_text(&mut self, event: Event) -> Result<bool, String> {
        if self.application.lifecycle.blocked()
            || self.application.is_closed()
            || self.application.cancel_requested_at().is_some()
        {
            return Ok(false);
        }
        self.text_sequence += 1;
        let changed = if let Some(entry) = &mut self.view.text_entry {
            entry
                .text(self.text_sequence, event)
                .map_err(str::to_owned)?
        } else {
            false
        };
        self.refresh_text_port();
        Ok(changed)
    }
    pub(crate) fn route_text_key(
        &mut self,
        event: &ai_game_platform_api::input::KeyboardInput,
        text: Option<String>,
    ) -> bool {
        if self
            .view
            .text_entry
            .as_ref()
            .is_none_or(|e| e.input.ticket().is_none())
        {
            return false;
        }
        if event.state == ElementState::Released {
            if let PhysicalKey::Code(key) = &event.physical_key {
                if let Some(binding) = key.binding() {
                    self.release_player_key(binding);
                }
            }
            return true;
        }
        let command = (self.text_modifiers[0] && !self.text_modifiers[1]) || self.text_modifiers[2];
        if let PhysicalKey::Code(key) = &event.physical_key {
            let result = if command && *key == KeyCode::KeyA {
                let e = self.view.text_entry.as_mut().unwrap();
                e.document
                    .select(0..e.document.text().len())
                    .map_err(str::to_owned)
            } else if command && matches!(key, KeyCode::KeyC | KeyCode::KeyX) {
                self.clipboard_copy(*key == KeyCode::KeyX)
            } else if command && *key == KeyCode::KeyV {
                self.clipboard_paste()
            } else if *key == KeyCode::Backspace
                && self
                    .view
                    .text_entry
                    .as_ref()
                    .unwrap()
                    .input
                    .preedit()
                    .0
                    .is_empty()
            {
                self.view
                    .text_entry
                    .as_mut()
                    .unwrap()
                    .document
                    .backspace()
                    .map_err(str::to_owned)
            } else {
                Ok(())
            };
            if let Err(error) = result {
                eprintln!(
                    "{}",
                    json!({"version":"window-input-rejection/1","code":error})
                );
            }
        }
        if ai_game_interaction::text::key_text_allowed(
            self.text_modifiers[0],
            self.text_modifiers[1],
            self.text_modifiers[2],
        ) {
            if let Some(text) = text.filter(|s| !s.chars().any(char::is_control)) {
                if let Err(error) = self.accept_text(Event::KeyText(text)) {
                    eprintln!(
                        "{}",
                        json!({"version":"window-input-rejection/1","code":error})
                    );
                }
            }
        }
        self.refresh_text_port();
        true
    }
    pub(crate) fn clipboard_copy(&mut self, cut: bool) -> Result<(), String> {
        let entry = self.view.text_entry.as_mut().ok_or("TEXT_FOCUS_MISSING")?;
        window::clipboard::write(
            self.window.as_ref().ok_or("WINDOW_MISSING")?,
            entry.document.selected(),
        )
        .map_err(|e| e.to_string())?;
        if cut {
            entry.document.replace("").map_err(str::to_owned)?;
        }
        Ok(())
    }
    pub(crate) fn clipboard_paste(&mut self) -> Result<(), String> {
        let text = window::clipboard::read(self.window.as_ref().ok_or("WINDOW_MISSING")?)
            .map_err(|e| e.to_string())?;
        self.view
            .text_entry
            .as_mut()
            .ok_or("TEXT_FOCUS_MISSING")?
            .document
            .replace(&text)
            .map_err(str::to_owned)?;
        self.refresh_text_port();
        Ok(())
    }
    pub(crate) fn apply_lifecycle(&mut self, event: ai_game_application::lifecycle::Event) {
        let result = self.application.lifecycle.apply(
            event,
            &mut self.application.schedule,
            Instant::now(),
            &mut self.last_tick,
        );
        match result {
            Ok(true) if self.application.lifecycle.blocked() => {
                self.update_presentation_visibility(false);
                self.release_text_focus();
                let _ = self.route_native_ui(ai_game_ui::interaction::Input::Blur);
                if event == ai_game_application::lifecycle::Event::Close {
                    self.devices.cancel();self.semantic_replay=None;
                    // Close cancels accepted batches through the execution owner;
                    // it must not accept an additional release into the retiring world.
                    self.interaction.terminate();
                } else {
                    self.release_player_focus();
                }
            }
            Ok(true) => self.refresh_presentation_visibility(),
            Err(e) => {
                self.fatal_error.get_or_insert(e.into());
            }
            _ => {}
        }
        #[cfg(any(target_os="android",target_os="ios"))]
        if let Err(error)=self.mobile_policy() {self.fatal_error.get_or_insert(error);}
    }
}
