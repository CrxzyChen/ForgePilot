//! Build-time provenance only. No file/process dependency enters Core or a Tick.
use sha2::{Digest, Sha256};
use std::{env, fs, path::{Path, PathBuf}};
fn collect(root: &Path, files: &mut Vec<PathBuf>) {
    if !root.exists() { return; }
    for entry in fs::read_dir(root).expect("capability source directory") {
        let entry = entry.expect("capability source entry");
        let path = entry.path();
        if path.is_dir() {
            if !matches!(entry.file_name().to_str(), Some("target" | "node_modules" | ".git")) {
                collect(&path, files);
            }
        } else if matches!(path.extension().and_then(|e| e.to_str()),
            Some("rs" | "wgsl" | "toml" | "json" | "ts" | "c" | "cpp" | "h" | "hpp" | "lock" | "m" | "java" | "xml" | "plist" | "mjs" | "html" | "css")) {
            files.push(path);
        }
    }
}
fn main() {
    let manifest = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let root = manifest.parent().unwrap().parent().unwrap();
    let mut files = Vec::new();
    for name in ["crates", "schemas", "studio/compiler", "studio/contracts", "sdk",
        "third-party/rapier2d", "third-party/rapier3d", "third-party/parry3d",
        "third-party/recastnavigation-rs", "third-party/wgpu-hal", "third-party/cpal", "packaging/mobile", "packaging/web"] {
        let path = root.join(name);
        println!("cargo:rerun-if-changed={}", path.display());
        collect(&path, &mut files);
    }
    for name in ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", ".cargo/config.toml"] {
        files.push(root.join(name));
    }
    files.sort(); files.dedup();
    let mut hash = Sha256::new();
    for path in files {
        println!("cargo:rerun-if-changed={}", path.display());
        let name = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
        let bytes = fs::read(&path).expect("capability source bytes");
        hash.update((name.len() as u64).to_le_bytes()); hash.update(name.as_bytes());
        hash.update((bytes.len() as u64).to_le_bytes()); hash.update(bytes);
    }
    println!("cargo:rustc-env=ENGINE_CAPABILITY_SOURCE_SHA256={:x}", hash.finalize());
    println!("cargo:rustc-env=ENGINE_CAPABILITY_TARGET={}", env::var("TARGET").unwrap());
    println!("cargo:rustc-env=ENGINE_CAPABILITY_CONFIGURATION={}", env::var("PROFILE").unwrap());
}
