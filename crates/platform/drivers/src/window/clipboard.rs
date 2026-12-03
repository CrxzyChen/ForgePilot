//! Bounded Unicode clipboard port. Other backends explicitly report unsupported.
use ai_game_platform_api::window::Error;
pub const LIMIT: usize = 16_384;
#[cfg(not(target_os = "windows"))]
pub fn read(_: &winit::window::Window) -> Result<String, Error> {
    Err(Error::Unsupported)
}
#[cfg(not(target_os = "windows"))]
pub fn write(_: &winit::window::Window, _: &str) -> Result<(), Error> {
    Err(Error::Unsupported)
}
#[cfg(target_os = "windows")]
pub use native::{read, write};
// The sole Driver FFI exception. Each handle stays inside the open clipboard guard;
// GlobalSize bounds the borrowed slice, locks are balanced, and ownership transfers
// only after SetClipboardData succeeds. No pointer or handle escapes this module.
#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
mod native {
    use super::*;
    use windows_sys::Win32::{
        Foundation::GlobalFree,
        System::{DataExchange::*, Memory::*},
    };
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    const UNICODE: u32 = 13;
    struct Open;
    impl Drop for Open {
        fn drop(&mut self) {
            unsafe {
                CloseClipboard();
            }
        }
    }
    fn open(window: &winit::window::Window) -> Result<Open, Error> {
        let RawWindowHandle::Win32(h) = window
            .window_handle()
            .map_err(|_| Error::Unavailable)?
            .as_raw()
        else {
            return Err(Error::Unsupported);
        };
        if unsafe { OpenClipboard(h.hwnd.get() as _) } == 0 {
            Err(Error::Unavailable)
        } else {
            Ok(Open)
        }
    }
    pub fn read(window: &winit::window::Window) -> Result<String, Error> {
        let _open = open(window)?;
        unsafe {
            let h = GetClipboardData(UNICODE);
            if h.is_null() {
                return Err(Error::Unavailable);
            }
            let n = GlobalSize(h) / 2;
            if n == 0 || n > LIMIT + 1 {
                return Err(Error::Limit);
            }
            let p = GlobalLock(h) as *const u16;
            if p.is_null() {
                return Err(Error::Unavailable);
            }
            let data = std::slice::from_raw_parts(p, n);
            let end = data.iter().position(|c| *c == 0);
            let result = end
                .ok_or(Error::InvalidText)
                .and_then(|n| String::from_utf16(&data[..n]).map_err(|_| Error::InvalidText));
            GlobalUnlock(h);
            let text = result?;
            if text.len() > LIMIT {
                return Err(Error::Limit);
            }
            Ok(text)
        }
    }
    pub fn write(window: &winit::window::Window, text: &str) -> Result<(), Error> {
        if text.len() > LIMIT {
            return Err(Error::Limit);
        }
        if text.contains('\0') {
            return Err(Error::InvalidText);
        }
        let data: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
        let _open = open(window)?;
        unsafe {
            let h = GlobalAlloc(GMEM_MOVEABLE, data.len() * 2);
            if h.is_null() {
                return Err(Error::Unavailable);
            }
            let p = GlobalLock(h) as *mut u16;
            if p.is_null() {
                GlobalFree(h);
                return Err(Error::Unavailable);
            }
            std::ptr::copy_nonoverlapping(data.as_ptr(), p, data.len());
            GlobalUnlock(h);
            if EmptyClipboard() == 0 || SetClipboardData(UNICODE, h).is_null() {
                GlobalFree(h);
                return Err(Error::Unavailable);
            }
        }
        Ok(())
    }
}
