//! Native composition of the Audio service and existing CPU-job observation.
use ai_game_resources::context::JobContext;
pub struct Context(ai_game_rendering::content::job_context::ContentJobContext);
impl JobContext for Context {
    type Scope = <ai_game_rendering::content::job_context::ContentJobContext as JobContext>::Scope;
    type Timing =
        <ai_game_rendering::content::job_context::ContentJobContext as JobContext>::Timing;
    fn capture(key: &str) -> (Self, Option<Self::Timing>) {
        let (context, timing) =
            ai_game_rendering::content::job_context::ContentJobContext::capture(key);
        (Self(context), timing)
    }
    fn enter(&self) -> Self::Scope {
        self.0.enter()
    }
    fn dependency_wait(key: &str, busy: &str) {
        ai_game_rendering::content::job_context::ContentJobContext::dependency_wait(key, busy)
    }
}
impl ai_game_audio::context::AudioContext for Context {
    type Files = ai_game_platform_drivers::files::NativePackageFiles;
}
pub type Server<D> = ai_game_audio::AudioServer<D, Context>;
pub type Cache = ai_game_audio::residency::AudioResidency<Context>;
pub type Controller<B> = ai_game_audio::device::Controller<B, Context>;
pub fn identity() -> Result<String, String> {
    ai_game_runtime::admission::session_id().map_err(|e| format!("{e:?}"))
}

pub type LegacyDevice =
    ai_game_audio::stream::LegacyStream<ai_game_platform_drivers::audio::DefaultStream>;
pub type SelectedDevice =
    ai_game_audio::stream::SelectedStream<ai_game_platform_drivers::audio::endpoint::SelectedEndpoint>;
pub type NativeBackend =
    ai_game_audio::stream::DeviceBackend<ai_game_platform_drivers::audio::endpoint::NativeEndpoints>;
pub fn native_backend() -> NativeBackend {
    ai_game_audio::stream::DeviceBackend(
        ai_game_platform_drivers::audio::endpoint::NativeEndpoints::new(identity),
    )
}
