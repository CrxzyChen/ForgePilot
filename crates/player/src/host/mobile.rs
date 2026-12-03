//! Mobile Host wiring. OS facts enter Application policy; Server owners retire
//! their own native resources. No World state is accessed by an OS callback.
use super::GameHost;
use ai_game_platform_api::mobile::Event;
use ai_game_application::lifecycle::Event as Life;
use ai_game_platform_drivers::{graphics::Graphics, mobile};
use winit::event_loop::ActiveEventLoop;

#[derive(Default)]
pub(crate) struct State {
    #[cfg(target_os="android")]
    pub startup_contacts:std::collections::BTreeSet<(ai_game_platform_api::input::devices::Device,u64)>,
    pub surface_suspended:bool,
    pub startup:Option<wgpu::Instance>,
    pub resume:Option<ai_game_rendering::service::SurfaceResume>,
}
impl GameHost {
    fn speech_signal(&mut self, source: &str, physical: &'static str, value: f64) -> Result<(), String> {
        if !self.entry_pending() && !self.application.is_closed()
            && (!self.application.lifecycle.blocked() || value == 0.) {
            self.device_signal(ai_game_interaction::devices::Signal {
                source: source.into(), physical, value, ui: None,
            })?;
        }
        Ok(())
    }
    pub(super) fn suspend_mobile_surface(&mut self) -> Result<(),String> {
        if self.mobile.surface_suspended {return Ok(());}
        self.mobile.surface_suspended=true;
        if let Some(owner)=&mut self.render_owner {
            match owner.suspend_native_surface() {
                Ok(lease)=>self.mobile.resume=lease,
                Err(error)=>{
                    // Android forbids returning while a render surface survives.
                    // Joining the actual owner is required even on barrier failure.
                    drop(self.render_owner.take());
                    return Err(error);
                }
            }
        }
        Ok(())
    }
    pub(super) fn resume_mobile_surface(&mut self) -> Result<(),String> {
        self.application.lifecycle.pause_in_background=true;
        if self.exit_requested || self.application.is_closed() || self.application.cancel_requested_at().is_some() {return Ok(());}
        if !self.mobile.surface_suspended {return Ok(());}
        // Consume old surface requests while creation remains disallowed. The
        // barrier guarantees no later frame can produce another stale request.
        self.poll_render_owner_inner(true)?;
        if let Some(owner)=&mut self.render_owner {
            let lease=self.mobile.resume.take();
            let surface=lease.as_ref().map(|lease|Graphics::surface(lease.instance(),self.window.as_ref()))
                .transpose()?.flatten();
            owner.resume_native_surface(lease,surface)?;
            if let Some(instance)=self.mobile.startup.take() {
                owner.initialize_device(Graphics::surface(&instance,self.window.as_ref())?)?;
            }
        }
        self.mobile.surface_suspended=false;Ok(())
    }
    pub(super) fn mobile_policy(&mut self) -> Result<(),String> {
        self.sync_native_audio();
        if !self.application.is_closed() && self.application.cancel_requested_at().is_none() {
            if let Some(device)=&mut self.audio.device {
                device.interrupt(self.application.lifecycle.blocked())?;
            }
        }
        Ok(())
    }
    pub(super) fn poll_mobile(&mut self,event_loop:&ActiveEventLoop) {
        if self.exit_requested {return;}
        let result=(|| -> Result<(),String> {
            for event in mobile::poll().map_err(|e|e.to_string())? {
                match event {
                    Event::Background=>self.apply_lifecycle(Life::Background),
                    Event::Foreground=>self.apply_lifecycle(Life::Foreground),
                    Event::AudioInterrupted(true)=>self.apply_lifecycle(Life::AudioInterrupt),
                    Event::AudioInterrupted(false)=>self.apply_lifecycle(Life::AudioResume),
                    Event::SpeechOutputLevel(level)=>{
                        self.speech_signal("mobile:speech-output",ai_game_interaction::devices::SPEECH_OUTPUT_LEVEL,f64::from(level)/255.)?;
                    }
                    Event::SpeechOutput {level,viseme}=>{
                        self.speech_signal("mobile:speech-viseme",ai_game_interaction::devices::SPEECH_OUTPUT_VISEME,viseme.normalized())?;
                        self.speech_signal("mobile:speech-output",ai_game_interaction::devices::SPEECH_OUTPUT_LEVEL,f64::from(level)/255.)?;
                    }
                    Event::Text{value,..}=>{self.route_text(value)?;},
                    Event::Backspace{..}=>{
                        if !self.application.lifecycle.blocked() && !self.application.is_closed() {
                            if let Some(entry)=&mut self.view.text_entry {
                                if entry.input.ticket().is_some() && entry.input.preedit().0.is_empty() {
                                    entry.document.backspace().map_err(str::to_owned)?;
                                }
                            }
                            self.refresh_text_port();
                        }
                    }
                }
            }
            Ok(())
        })();
        if let Err(error)=result {self.fatal_error.get_or_insert(error);self.request_window_exit(event_loop);}
    }
}
