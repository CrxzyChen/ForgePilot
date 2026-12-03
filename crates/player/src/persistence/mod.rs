//! Concrete Host Storage capability and inspection fixture.
pub(crate) struct Context;
impl ai_game_storage::Context for Context {
    type Root = std::path::Path;
    type OwnedRoot = std::path::PathBuf;
    type Files = ai_game_platform_drivers::files::NativeFiles;
    fn save_mark(stage: ai_game_storage::context::Stage) {
        ai_game_application::observation::save::mark(stage);
    }
    fn restore_mark(stage: &'static str) {
        ai_game_application::observation::restore::mark(stage);
    }
    fn restore_accumulate(stage: &'static str) {
        ai_game_application::observation::restore::accumulate(stage);
    }
}
#[cfg(test)]
pub(crate) mod testing {
    pub(crate) use ai_game_storage::inspection::Injection;
    pub(crate) type Storage = ai_game_storage::inspection::Fixture<super::Context>;
}
