//! Only the Android glue symbol lives here. No duplicate Player or runtime.
#[cfg(target_os = "android")]
// SAFETY: android-activity owns this single Rust-ABI entry and passes AndroidApp.
// There is no pointer conversion or unsafe operation in the application body.
#[allow(unsafe_code)]
#[unsafe(no_mangle)]
fn android_main(app: winit::platform::android::activity::AndroidApp) {
    if let Err(error) = ai_game_player::run_android(app) {
        eprintln!("[mobile-player] {error}");
    }
}
