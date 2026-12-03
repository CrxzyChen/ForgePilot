//! Compose UI admission with the existing Platform Files driver.
use ai_game_platform_api::files::Files;
use ai_game_platform_drivers::files::NativePackageFiles;
pub(crate) struct UiFiles;
impl ai_game_presentation::ui::files::ImageFiles for UiFiles {
    type Reader = <NativePackageFiles as Files>::Reader;
    fn canonicalize(path: &std::path::Path) -> std::io::Result<std::path::PathBuf> {
        NativePackageFiles::canonicalize(path)
    }
    fn open_read(path: &std::path::Path) -> std::io::Result<Self::Reader> {
        ai_game_resources::source::open::<NativePackageFiles>(path)
    }
}
