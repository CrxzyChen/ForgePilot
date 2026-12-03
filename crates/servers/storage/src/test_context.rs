pub(crate) struct TestContext;
impl crate::Context for TestContext {
    type Root = std::path::Path;
    type OwnedRoot = std::path::PathBuf;
    type Files = ai_game_platform_drivers::files::NativeFiles;
}
pub(crate) type Storage = crate::inspection::Fixture<TestContext>;
