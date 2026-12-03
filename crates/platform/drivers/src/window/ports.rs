//! OS facts and commands, with no focus/document/pause policy.
use ai_game_platform_api::window::*;
use std::sync::atomic::{AtomicU64, Ordering};
use winit::{monitor::MonitorHandle, window::Window};
static WINDOWS: AtomicU64 = AtomicU64::new(1);
static MONITORS: AtomicU64 = AtomicU64::new(1);
pub fn capabilities() -> Capabilities {
    Capabilities {
        multi_window: cfg!(any(
            target_os = "windows",
            target_os = "macos",
            target_os = "linux"
        )),
        ime: cfg!(any(target_os="windows", target_os="macos", target_os="linux", target_os="android", target_os="ios")),
        clipboard: cfg!(target_os = "windows"),
    }
}
#[derive(Default, Clone)]
pub struct Displays {
    monitors: std::sync::Arc<std::sync::Mutex<Vec<(MonitorHandle, MonitorId)>>>,
}
impl Displays {
    fn id(&mut self, handle: MonitorHandle) -> MonitorId {
        let mut monitors = self.monitors.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, id)) = monitors.iter().find(|(h, _)| *h == handle) {
            return *id;
        }
        let id = MonitorId(MONITORS.fetch_add(1, Ordering::Relaxed));
        monitors.push((handle, id));
        id
    }
    pub fn enumerate(&mut self, window: &Window) -> Vec<Monitor> {
        window
            .available_monitors()
            .map(|m| {
                let p = m.position();
                let s = m.size();
                Monitor {
                    id: self.id(m.clone()),
                    name: m.name(),
                    position: [p.x, p.y],
                    size: Size {
                        width: s.width,
                        height: s.height,
                    },
                    scale: m.scale_factor(),
                    refresh_millihertz: m.refresh_rate_millihertz(),
                }
            })
            .collect()
    }
    pub fn observe(&mut self, window: &Window, previous: Option<Display>) -> Display {
        let s = window.inner_size();
        let scale = window.scale_factor();
        let monitor = window.current_monitor().map(|m| self.id(m));
        let size = Size {
            width: s.width,
            height: s.height,
        };
        let mut d = Display {
            window: previous.map_or_else(
                || WindowId(WINDOWS.fetch_add(1, Ordering::Relaxed)),
                |p| p.window,
            ),
            monitor,
            size,
            scale,
            generation: previous.map_or(1, |p| p.generation),
        };
        if previous.is_some_and(|p| p.scale != scale || p.monitor != monitor || p.size != size) {
            d.generation += 1;
        }
        d
    }
}
pub fn ime(window: &Window, enabled: bool, rect: [f64; 4]) -> Result<(), Error> {
    if !capabilities().ime {
        return Err(Error::Unsupported);
    }
    if !rect.iter().all(|v| v.is_finite() && v.abs() <= 1e9) || rect[2] < 0. || rect[3] < 0. {
        return Err(Error::InvalidRequest);
    }
    if crate::mobile::supported() {
        return crate::mobile::ime(enabled).map_err(|_| Error::Unavailable);
    }
    window.set_ime_cursor_area(
        winit::dpi::LogicalPosition::new(rect[0], rect[1]),
        winit::dpi::LogicalSize::new(rect[2], rect[3]),
    );
    window.set_ime_allowed(enabled);
    Ok(())
}
pub fn capture(window: &Window, mode: Capture) -> Result<(), Error> {
    let native = match mode {
        Capture::Release => winit::window::CursorGrabMode::None,
        Capture::Confined => winit::window::CursorGrabMode::Confined,
        Capture::Locked => winit::window::CursorGrabMode::Locked,
    };
    window.set_cursor_grab(native).map_err(|e| match e {
        winit::error::ExternalError::NotSupported(_) => Error::Unsupported,
        _ => Error::Unavailable,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unsupported_multiwindow_and_invalid_counts_are_explicit() {
        let c = Capabilities {
            multi_window: false,
            ime: false,
            clipboard: false,
        };
        assert_eq!(c.admit_windows(2), Err(Error::Unsupported));
        assert_eq!(c.admit_windows(1), Ok(()));
        assert_eq!(c.admit_windows(0), Err(Error::InvalidRequest));
        assert_eq!(c.admit_windows(9), Err(Error::InvalidRequest));
    }
    #[test]
    fn ime_normalization_preserves_utf8_range_without_physical_key_inference() {
        let e = super::super::event(
            winit::event::WindowEvent::Ime(winit::event::Ime::Preedit("中文".into(), Some((0, 6)))),
            || panic!("text must not query scale"),
        );
        assert_eq!(
            e,
            ai_game_platform_api::input::WindowEvent::Ime(
                ai_game_platform_api::input::Ime::Preedit("中文".into(), Some((0, 6)))
            )
        );
    }
}
