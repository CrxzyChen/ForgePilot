use super::*;
pub struct TestContext;
impl JobContext for TestContext {
    type Scope = ();
    type Timing = ();
    fn capture(_: &str) -> (Self, Option<()>) {
        (Self, None)
    }
    fn enter(&self) {}
    fn dependency_wait(_: &str, _: &str) {}
}
impl AudioContext for TestContext {
    type Files = ai_game_platform_drivers::files::NativeFiles;
}
