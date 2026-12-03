//! Ordinary window/session composition. Every window reuses the same GameHost;
//! IDs route events, and only retirement of the last window exits the OS loop.
use crate::{GameHost, scheduling_probe::ProbeEvent};
#[cfg(test)]
use std::time::Instant;
use winit::{
    application::ApplicationHandler,
    event::WindowEvent,
    event_loop::{ActiveEventLoop, ControlFlow, EventLoop},
    window::WindowId,
};
pub(crate) struct Router<'a> {
    pub primary: &'a mut GameHost,
    pub others: Vec<GameHost>,
    pads: ai_game_platform_drivers::input::Gamepads,
    rumble_owner: Option<u64>,
}
pub(crate) fn count(args: &[std::ffi::OsString]) -> Result<usize, String> {
    let values: Vec<_> = args
        .iter()
        .enumerate()
        .filter(|(_, a)| *a == "--window-count")
        .collect();
    let count = match values.as_slice() {
        [] => 1,
        [(i, _)] => args
            .get(i + 1)
            .and_then(|s| s.to_str())
            .and_then(|s| s.parse().ok())
            .ok_or("PLATFORM_WINDOW_InvalidRequest")?,
        _ => return Err("PLATFORM_WINDOW_InvalidRequest".into()),
    };
    ai_game_platform_drivers::window::ports::capabilities()
        .admit_windows(count)
        .map_err(|e| e.to_string())?;
    Ok(count)
}
impl<'a> Router<'a> {
    pub fn new(
        primary: &'a mut GameHost,
        event_loop: &EventLoop<ProbeEvent>,
        count: usize,
    ) -> Result<Self, String> {
        primary.managed_window = true;
        let mut router = Self {
            primary,
            others: Vec::new(),
            pads: Default::default(),
            rumble_owner: None,
        };
        for _ in 1..count {
            let mut app = GameHost::new(
                router.primary.package.clone(),
                router.primary.asset_root.clone(),
            );
            app.managed_window = true;
            app.displays = router.primary.displays.clone();
            app.save_root = router.primary.save_root.clone();
            app.render_proxy = Some(event_loop.create_proxy());
            if let (Some(a), Some(b)) = (&mut app.render_output, &router.primary.render_output) {
                a.server.select_features(router.primary.package.runtime.native.as_ref().map(ai_game_application::source::rendering_features::admit).transpose()?.flatten())?;
                a.server.settings.quality = b.server.settings.quality;
                a.server.settings.resource_budget = b.server.settings.resource_budget.clone();
            }
            if let Err(error) = crate::bootstrap::assemble(
                &mut app,
                event_loop,
                &[],
                crate::bootstrap::Options {
                    window_hold: false,
                    native_probe_close: false,
                    native_probe_cancel: false,
                    native_input_action: None,
                    audio_cursor_requested: false,
                    ordinary_window_trace: false,
                    audio_cursor_trace: None,
                },
            ) {
                let _ = app.close_native_window();
                let _ = router.retire();
                let _ = router.primary.close_native_window();
                return Err(error);
            }
            router.others.push(app);
        }
        Ok(router)
    }
    fn each(&mut self) -> impl Iterator<Item = &mut GameHost> {
        std::iter::once(&mut *self.primary).chain(self.others.iter_mut())
    }
    fn target(&mut self, id: u64) -> Option<&mut GameHost> {
        self.each()
            .find(|a| !a.exit_requested && a.display.is_some_and(|d| d.window.0 == id))
    }
    pub fn retire(&mut self) -> Result<(), String> {
        self.pads.stop_all();
        let mut result = Ok(());
        for app in &mut self.others {
            let r = app.close_native_window();
            app.window.take();
            result = result
                .and(r)
                .and(app.fatal_error.clone().map_or(Ok(()), Err));
        }
        result
    }
}
fn merge(a: ControlFlow, b: ControlFlow) -> ControlFlow {
    match (a, b) {
        (ControlFlow::Poll, _) | (_, ControlFlow::Poll) => ControlFlow::Poll,
        (ControlFlow::WaitUntil(a), ControlFlow::WaitUntil(b)) => ControlFlow::WaitUntil(a.min(b)),
        (ControlFlow::WaitUntil(a), _) | (_, ControlFlow::WaitUntil(a)) => {
            ControlFlow::WaitUntil(a)
        }
        _ => ControlFlow::Wait,
    }
}
impl ApplicationHandler<ProbeEvent> for Router<'_> {
    fn resumed(&mut self, e: &ActiveEventLoop) {
        for a in self.each().filter(|a| !a.exit_requested) {
            a.resumed(e);
        }
    }
    fn suspended(&mut self, e: &ActiveEventLoop) {
        self.pads.stop_all();
        for a in self.each().filter(|a| !a.exit_requested) {
            a.suspended(e);
        }
    }
    fn window_event(&mut self, e: &ActiveEventLoop, id: WindowId, event: WindowEvent) {
        if matches!(event,WindowEvent::Focused(false)|WindowEvent::CloseRequested|WindowEvent::Occluded(true)) {self.pads.stop_all();self.rumble_owner=None;}
        if let Some(a) = self
            .each()
            .find(|a| a.window.as_ref().is_some_and(|w| w.id() == id))
        {
            a.window_event(e, id, event);
        }
    }
    fn device_event(
        &mut self,
        e: &ActiveEventLoop,
        id: winit::event::DeviceId,
        event: winit::event::DeviceEvent,
    ) {
        for a in self.each().filter(|a| !a.exit_requested) {
            a.device_event(e, id, event.clone());
        }
    }
    fn user_event(&mut self, e: &ActiveEventLoop, event: ProbeEvent) {
        match event {
            ProbeEvent::ApplicationControl(request) => {
                let app = &mut self.primary;
                let result = if request.resume {
                    app.application
                        .lifecycle
                        .user_resume(
                            &mut app.application.schedule,
                            std::time::Instant::now(),
                            &mut app.last_tick,
                        )
                        .map_err(str::to_owned)
                } else {
                    app.application
                        .lifecycle
                        .user_pause(&mut app.application.schedule, std::time::Instant::now());
                    Ok(())
                };
                let _ = request.reply.send(result);
            }
            ProbeEvent::WindowCommand(request) => {
                let result = if request.command == crate::window_commands::Command::InputDevices {
                    Ok(serde_json::json!({"version":"device-input/1","backend":if ai_game_platform_drivers::input::supported(){"xinput"}else{"unsupported"},"devices":self.pads.devices(),"activeRumbles":self.pads.active_rumbles(),"polls":self.pads.polls(),"stopErrors":self.pads.stop_errors(),"physicalQualification":"NOT_RUN"}))
                } else if let crate::window_commands::Command::InputRumble{request:r}=request.command {
                    if self.target(request.window).is_some_and(|a|!a.application.lifecycle.blocked() && !a.application.is_closed() && a.window.as_ref().is_some_and(|w|w.has_focus())) {
                        let result=self.pads.rumble(r,std::time::Instant::now()).map(|_|serde_json::json!({"version":"device-output/1","accepted":true})).map_err(|e|e.to_string());
                        if result.is_ok(){self.rumble_owner=Some(request.window);}result
                    } else {Err("INPUT_FOCUS_REQUIRED".into())}
                } else if request.command == crate::window_commands::Command::List {
                    Ok(
                        serde_json::json!({"windows":self.each().filter(|a|!a.exit_requested).map(crate::window_commands::summary).collect::<Vec<_>>()}),
                    )
                } else {
                    self.target(request.window)
                        .ok_or_else(|| "WINDOW_ID_UNKNOWN".to_owned())
                        .and_then(|a| crate::window_commands::execute(a, e, request.command))
                };
                let _ = request.reply.send(result);
            }
            ProbeEvent::NativeReady(wake) => {
                if let Some(w) = wake {
                    w.received();
                }
                for a in self.each().filter(|a| !a.exit_requested) {
                    a.user_event(e, ProbeEvent::NativeReady(None));
                }
            }
            ProbeEvent::NativeClose { sent } => {
                for a in self.each().filter(|a| !a.exit_requested) {
                    a.user_event(e, ProbeEvent::NativeClose { sent });
                }
            }
            other => self.primary.user_event(e, other),
        }
    }
    fn about_to_wait(&mut self, e: &ActiveEventLoop) {
        let events=self.pads.poll(std::time::Instant::now());
        for event in events {
            let connection=matches!(event,ai_game_platform_api::input::devices::PadEvent::Connected{..}|ai_game_platform_api::input::devices::PadEvent::Removed{..});
            for a in self.each().filter(|a|!a.exit_requested) {
                if connection || a.window.as_ref().is_some_and(|w|w.has_focus()) {let _=a.route_pad(event);}
            }
        }
        if let Some(owner)=self.rumble_owner {
            if self.target(owner).is_none_or(|a|a.application.lifecycle.blocked() || a.application.is_closed() || a.application.cancel_requested_at().is_some() || a.application.close_requested_at().is_some() || a.window.as_ref().is_none_or(|w|!w.has_focus())) {self.pads.stop_all();self.rumble_owner=None;}
        }
        let mut flow = ControlFlow::Wait;
        let mut alive = false;
        for a in self.each() {
            if !a.exit_requested {
                e.set_control_flow(ControlFlow::Wait);
                a.about_to_wait(e);
                flow = merge(flow, e.control_flow());
            }
            if a.exit_requested {
                // Primary keeps its final renderer report for the original bootstrap teardown.
                if let Some(w) = &a.window {
                    w.set_visible(false);
                }
            } else {
                alive = true;
            }
        }
        if !self.others.is_empty() && self.primary.exit_requested && self.primary.window.is_some() {
            if let Err(err) = self.primary.close_native_window() {
                self.primary.fatal_error.get_or_insert(err);
            }
            self.primary.window.take();
        }
        for a in &mut self.others {
            if a.exit_requested && a.window.is_some() {
                if let Err(err) = a.close_native_window() {
                    a.fatal_error.get_or_insert(err);
                }
                a.window.take();
            }
        }
        if alive {
            if let Some(deadline)=self.pads.deadline(){flow=merge(flow,ControlFlow::WaitUntil(deadline));}
            e.set_control_flow(flow);
        } else {
            self.pads.stop_all();
            crate::window_exit::request(e);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn coalesced_wait_uses_earliest_live_window_without_busy_polling() {
        let t = Instant::now();
        assert_eq!(
            merge(ControlFlow::Wait, ControlFlow::Wait),
            ControlFlow::Wait
        );
        assert_eq!(
            merge(
                ControlFlow::WaitUntil(t),
                ControlFlow::WaitUntil(t + std::time::Duration::from_secs(1))
            ),
            ControlFlow::WaitUntil(t)
        );
        assert_eq!(
            merge(ControlFlow::Wait, ControlFlow::Poll),
            ControlFlow::Poll
        );
    }
}
