//! Composition only: native facts -> Interaction -> visible UI / semantic queue.
use super::GameHost;
use ai_game_platform_api::input::devices::{PadEvent, Phase, Touch};
use ai_game_interaction::gestures::Source;
use ai_game_interaction::thumb_controls::{Finger, Hit, ZONE};
impl GameHost {
    pub(crate) fn device_signal(
        &mut self,
        s: ai_game_interaction::devices::Signal,
    ) -> Result<bool, String> {
        let consumed = match s.ui {
            Some(input) => self.route_native_ui(input)?,
            None => false,
        };
        let (tick, blocked) = self.input_boundary();
        let control = self
            .native_worker
            .as_ref()
            .and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        self.interaction.sample(
            &s.source,
            s.physical,
            if consumed { 0. } else { s.value },
            tick,
            blocked,
            control
                .as_ref()
                .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
        );
        Ok(consumed)
    }
    pub(crate) fn route_pad(&mut self, event: PadEvent) -> Result<(), String> {
        #[cfg(target_os="android")]
        if ai_game_platform_drivers::mobile::android::startup_blocked() && !matches!(event,PadEvent::Connected{..}|PadEvent::Removed{..}) {return Ok(())}
        if !matches!(event, PadEvent::Connected { .. } | PadEvent::Removed { .. })
            && (self.entry_pending() || self.application.is_closed() || self.application.lifecycle.blocked())
        {
            return Ok(());
        }
        for s in self.devices.pad(event).map_err(str::to_owned)? {
            self.device_signal(s)?;
        }
        Ok(())
    }
    pub(crate) fn route_touch(&mut self, event: Touch) -> Result<(), String> {
        #[cfg(target_os="android")]
        {
            let contact=(event.device,event.contact);
            if ai_game_platform_drivers::mobile::android::startup_blocked() {
                if matches!(event.phase,Phase::End|Phase::Cancel) {self.mobile.startup_contacts.remove(&contact);}
                else {self.mobile.startup_contacts.insert(contact);}
                return Ok(());
            }
            if self.mobile.startup_contacts.contains(&contact) {
                if matches!(event.phase,Phase::Start|Phase::End|Phase::Cancel) {self.mobile.startup_contacts.remove(&contact);}
                if event.phase!=Phase::Start {return Ok(())}
            }
        }
        if self.entry_pending() || self.application.is_closed() || self.application.lifecycle.blocked() {
            return Ok(());
        }
        let scale = self.window.as_ref().map_or(1., |w| w.scale_factor());
        let was_primary = self.devices.primary_contact(event);
        let mut consumed = false;
        let signal = self.devices.touch(event, scale).map_err(str::to_owned)?;
        if self.interaction.surface_points_enabled() && self.devices.contact_count() > 1 {
            self.interaction.cancel_surface();
            self.flush_focus_releases();
        }
        if self.interaction.thumbs_enabled() {
            if event.phase == Phase::Start && signal.is_none() { return Ok(()); }
            self.route_thumb(Finger::Touch(event.device, event.contact), event.phase, event.position)?;
            if let Some(mut s) = signal && self.interaction.is_bound(s.physical) {
                s.ui = None;
                self.device_signal(s)?;
            }
            return Ok(());
        }
        if let Some(s) = signal {
            consumed = self.device_signal(s)?;
        } else if event.phase == Phase::Start {
            return Ok(());
        }
        if self.interaction.surface_enabled() {
            if self.devices.contact_count() > 1 {
                self.interaction.cancel_surface();
            } else if was_primary || self.devices.primary_contact(event) {
                self.route_surface_gesture(Source::Touch, event.phase, event.position, consumed);
            }
        }
        Ok(())
    }
    pub(crate) fn route_thumb(&mut self, finger: Finger, phase: Phase, position: [f64; 2]) -> Result<(), String> {
        let Some(window) = &self.window else { return Ok(()); };
        let scale = window.scale_factor();
        let height = f64::from(window.inner_size().height) / scale;
        let point = position.map(|v| v / scale);
        let (tick, blocked) = self.input_boundary();
        let zone = (phase == Phase::Start).then(|| self.interaction.binding(ZONE)).flatten();
        let hit = if phase == Phase::Start {
            self.view.ui.as_ref().map_or(Hit::Background, |ui| ui.thumb_hit(point, zone.as_deref()))
        } else { Hit::Background };
        let control = self.native_worker.as_ref().and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        let input = self.interaction.thumb_event(finger, phase, point, height, hit, tick, blocked,
            control.as_ref().map(|_| &send as &ai_game_interaction::actions::Sink<'_>));
        if let Some(input) = input { self.route_native_ui(input)?; }
        self.sync_stick_visual();
        Ok(())
    }
    pub(crate) fn sync_stick_visual(&mut self) {
        if let Some(ui) = &mut self.view.ui && ui.set_stick_visual(self.interaction.stick_visual()) {
            self.native_display_schedule.changed();
        }
    }
    pub(crate) fn reset_touch_viewport(&mut self) {
        self.interaction.reset_pointer_motion();
        if self.interaction.thumbs_enabled() {
            self.interaction.reset_thumbs();
            let _ = self.route_native_ui(ai_game_ui::interaction::Input::PointerCancel);
            self.flush_focus_releases();
            self.sync_stick_visual();
        }
    }
    pub(crate) fn route_surface_gesture(&mut self, source: Source, phase: Phase, position: [f64; 2], consumed: bool) {
        if !self.interaction.surface_enabled() { return; }
        let Some(size) = self.window.as_ref().map(|w| w.inner_size()) else { return; };
        let (tick, blocked) = self.input_boundary();
        let control = self.native_worker.as_ref().and_then(|w| w.scheduled_control());
        let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
            control.as_ref().unwrap().input_batch(actions, origin)
        };
        self.interaction.surface_event(source, phase, position, [size.width, size.height], consumed, tick, blocked,
            control.as_ref().map(|_| &send as &ai_game_interaction::actions::Sink<'_>));
    }
    pub(crate) fn replay_semantic(
        &mut self,
        t: ai_game_interaction::recording::Tape,
    ) -> Result<(), String> {
        if self.semantic_replay.is_some()
            || self.interaction.held_count() != 0
            || self.input_boundary().1.is_some()
        {
            return Err("INPUT_REPLAY_BUSY".into());
        }
        t.admit(
            self.interaction.mapping_revision(),
            self.interaction.mapping_identity(),
            |a| self.interaction.kind(a).map(str::to_owned),
        )
        .map_err(str::to_owned)?;
        self.semantic_replay_revision = self.interaction.mapping_revision();
        let first = t.entries[0].tick;
        self.semantic_replay = Some((self.tick, first, t.entries.into()));
        Ok(())
    }
    pub(crate) fn poll_semantic_replay(&mut self) {
        if self.semantic_replay.is_some()
            && self.semantic_replay_revision != self.interaction.mapping_revision()
        {
            self.release_player_focus();
            return;
        }
        if self.input_boundary().1.is_some() {
            return;
        }
        if let Some((start, first, mut queue)) = self.semantic_replay.take() {
            while let Some(e) = queue.front() {
                if self.tick.saturating_sub(start) < e.tick - first {
                    break;
                }
                let (tick, blocked) = self.input_boundary();
                let control = self
                    .native_worker
                    .as_ref()
                    .and_then(|w| w.scheduled_control());
                let send = |actions: &[ai_game_interaction::actions::Action], origin: &str| {
                    control.as_ref().unwrap().input_batch(actions, origin)
                };
                if !self.interaction.replay_sample(
                    &e.action,
                    e.value,
                    tick,
                    blocked,
                    control
                        .as_ref()
                        .map(|_| &send as &ai_game_interaction::actions::Sink<'_>),
                ) {
                    break;
                }
                queue.pop_front();
            }
            if !queue.is_empty() {
                self.semantic_replay = Some((start, first, queue));
            }
        }
    }
}
