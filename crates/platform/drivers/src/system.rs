use ai_game_platform_api::system::System;
use std::{io, path::PathBuf};
#[derive(Debug)]
pub struct NativeSystem;
impl System for NativeSystem {
    fn executable() -> io::Result<PathBuf> {
        std::env::current_exe()
    }
    fn data_home() -> Option<PathBuf> {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        { return crate::mobile::roots().ok().map(|r| r.data.clone()); }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        data_home_for(std::env::consts::OS, |key| std::env::var_os(key).map(PathBuf::from))
    }
}

// Cold platform path policy only; Storage still owns names and save envelopes.
fn data_home_for(os: &str, get: impl Fn(&str) -> Option<PathBuf>) -> Option<PathBuf> {
    match os {
        // Preserve the existing Windows fallback order exactly.
        "windows" => get("LOCALAPPDATA").or_else(|| get("XDG_DATA_HOME"))
            .or_else(|| get("HOME").map(|p| p.join(".local/share"))),
        "linux" => get("XDG_DATA_HOME").filter(|p| p.is_absolute())
            .or_else(|| get("HOME").filter(|p| p.is_absolute()).map(|p| p.join(".local/share"))),
        "macos" => get("HOME").filter(|p| p.is_absolute()).map(|p| p.join("Library/Application Support")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_data_paths_follow_the_selected_os_and_preserve_windows_order() {
        let root=std::env::current_dir().unwrap();
        let env=|key: &str|Some(root.join(key));
        assert_eq!(data_home_for("windows",env),Some(root.join("LOCALAPPDATA")));
        assert_eq!(data_home_for("linux",env),Some(root.join("XDG_DATA_HOME")));
        assert_eq!(data_home_for("macos",env),Some(root.join("HOME/Library/Application Support")));
        assert_eq!(data_home_for("linux",|key|Some(if key=="XDG_DATA_HOME"{PathBuf::from("relative")}else{root.clone()})),Some(root.join(".local/share")));
        assert_eq!(data_home_for("macos",|_|Some(PathBuf::from("relative"))),None);
        assert_eq!(data_home_for("unknown",env),None);
    }
}
