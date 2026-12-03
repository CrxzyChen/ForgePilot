//! Compile-time platform facts. This is not a device or product qualification.
use serde_json::{Value, json};

pub fn profile() -> Value {
    let os=std::env::consts::OS;
    let abi=if cfg!(target_env="msvc") {"msvc"} else if cfg!(target_env="gnu") {"gnu"} else if cfg!(target_os="macos") {"darwin"} else if cfg!(target_os="android") {"android"} else if cfg!(all(target_os="ios",target_abi="sim")) {"ios-simulator"} else if cfg!(target_os="ios") {"ios"} else {"other"};
    json!({
        "version":"native-target/1", "os":os, "arch":std::env::consts::ARCH, "abi":abi,
        "facts":"COMPILED_NOT_DEVICE_PROBED", "deviceQualification":"NOT_QUALIFIED",
        "graphics":{"compiledBackendMask":wgpu::Instance::enabled_backend_features().bits(),"selection":"auto or explicitly admitted backend; Rendering owns feature tiers"},
        "audio":{"backend":crate::audio::endpoint::backend_name(),"identity":"native endpoint, never display label","loopback":cfg!(target_os="windows")},
        "window":{"multiWindow":crate::window::ports::capabilities().multi_window,"ime":crate::window::ports::capabilities().ime,"clipboard":crate::window::ports::capabilities().clipboard},
        "input":{"keyboardPointer":true,"gamepad":crate::input::supported(),"virtualKeyboard":crate::mobile::supported()},
        "wait":"monotonic deadline and owned wake channel",
        "headless":{"binary":"game-runtime","argument":"--headless","runtime":"ai-game-runtime","window":false,"gpu":false,"audioDevice":false,"desktopDelivery":!crate::mobile::supported()}
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn compiled_target_facts_do_not_claim_device_or_cross_target_qualification() {
        let v=super::profile();
        assert_eq!(v["version"],"native-target/1");
        assert_eq!(v["os"],std::env::consts::OS);
        assert_eq!(v["facts"],"COMPILED_NOT_DEVICE_PROBED");
        assert_eq!(v["deviceQualification"],"NOT_QUALIFIED");
        assert_eq!(v["headless"]["runtime"],"ai-game-runtime");
        for key in ["window","gpu","audioDevice"] {assert_eq!(v["headless"][key],false);}
    }
}
