fn main() {
    println!("cargo:rerun-if-changed=src/camera_windows.cpp");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref()==Ok("windows") {
        cc::Build::new().cpp(true).file("src/camera_windows.cpp").flag("/std:c++17").flag("/EHsc").compile("aigame_camera");
        for lib in ["mfplat","mfreadwrite","mfuuid","mf","ole32"] {println!("cargo:rustc-link-lib={lib}");}
    }
    println!("cargo:rerun-if-changed=src/mobile/ios.m");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref()==Ok("ios") {
        cc::Build::new().file("src/mobile/ios.m").flag("-fobjc-arc").compile("aigame_mobile_ios");
        println!("cargo:rustc-link-lib=framework=UIKit");
        println!("cargo:rustc-link-lib=framework=AVFAudio");
        println!("cargo:rustc-link-lib=framework=Foundation");
    }
}
