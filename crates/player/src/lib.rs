//! Mobile entry consumes the same Player implementation; desktop library is empty.
#![forbid(unsafe_code)]
#![cfg(target_os = "android")]
include!("app.rs");

#[cfg(target_os = "android")]
pub fn run_android(app: winit::platform::android::activity::AndroidApp) -> Result<(), String> {
    presentation_observation::install();
    let _timeline = render_timeline::Owner::new("interaction");
    entry::mobile::run_android(app)
}
