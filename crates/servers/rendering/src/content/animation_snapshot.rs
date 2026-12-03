//! Integrity checks for owned animation import files. Semantic GLB reconstruction is separate.
#![allow(dead_code)]
use ai_game_platform_api::files::Files;
use ai_game_platform_drivers::files::NativeFiles;
use ai_game_platform_drivers::files::NativePackageFiles;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    path::{Component, Path},
};
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn read_verified(
    root: &Path,
    path: &str,
    expected_hash: &str,
    limit: usize,
) -> Result<Vec<u8>, String> {
    if expected_hash.len() != 64
        || !expected_hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return Err("Invalid animation resource hash".into());
    }
    crate::animation_frame_io::read_verified(root, path, expected_hash, limit)
}
pub fn read_verified_shared(
    root: &Path,
    path: &str,
    expected_hash: &str,
    limit: usize,
) -> Result<std::sync::Arc<[u8]>, String> {
    crate::static_mesh_gpu::validate_hash(expected_hash)?;
    crate::animation_frame_io::read_verified_shared(root, path, expected_hash, limit)
}
pub fn read(root: &Path, path: &str, limit: usize) -> Result<Vec<u8>, String> {
    crate::animation_frame_io::read(root, path, limit)
}
pub fn read_uncached(root: &Path, path: &str, limit: usize) -> Result<Vec<u8>, String> {
    if path.len() > 1024
        || !path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_./-".contains(&b))
        || Path::new(path)
            .components()
            .any(|p| !matches!(p, Component::Normal(_)))
        || path
            .split('/')
            .any(|p| p.is_empty() || p == "." || p == "..")
    {
        return Err("Invalid snapshot path".into());
    }
    let root = NativeFiles::canonicalize(root).map_err(|e| e.to_string())?;
    let mut resolved = root.clone();
    for part in Path::new(path).components() {
        resolved.push(part);
        let metadata = NativeFiles::symlink_metadata(&resolved).map_err(|e| e.to_string())?;
        if metadata.symlink {
            return Err("Snapshot path contains link".into());
        }
        #[cfg(windows)]
        if metadata.reparse {
            return Err("Snapshot path contains reparse point".into());
        }
    }
    let path = NativeFiles::canonicalize(&resolved).map_err(|e| e.to_string())?;
    if !path.starts_with(root) {
        return Err("Snapshot path escapes project".into());
    }
    let metadata = NativeFiles::metadata(&path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > limit as u64 {
        return Err("Snapshot file budget/type".into());
    }
    let reader =
        ai_game_resources::source::open::<NativePackageFiles>(&path).map_err(|e| e.to_string())?;
    let bytes =
        ai_game_resources::source::read_stream(reader, limit, metadata.len() as usize, || false)
            .map_err(|error| match error {
                ai_game_resources::source::Error::Io(error) => error.to_string(),
                _ => "Snapshot changed during read".into(),
            })?;
    if bytes.len() != metadata.len() as usize {
        return Err("Snapshot changed during read".into());
    }
    crate::animation_frame_io::record_physical_read(bytes.len());
    Ok(bytes)
}
pub(crate) fn read_event_file(root: &Path, event_path: &str) -> Result<Vec<u8>, String> {
    let root = NativeFiles::canonicalize(root).map_err(|e| e.to_string())?;
    let mut path = root.clone();
    for segment in event_path.split('/') {
        path.push(segment);
        let meta = NativeFiles::symlink_metadata(&path).map_err(|e| e.to_string())?;
        if meta.symlink {
            return Err("Event path contains link".into());
        }
        #[cfg(windows)]
        if meta.reparse {
            return Err("Event path contains reparse point".into());
        }
    }
    let path = NativeFiles::canonicalize(&path).map_err(|e| e.to_string())?;
    if !path.starts_with(&root) || !NativeFiles::metadata(&path).is_ok_and(|m| m.is_file()) {
        return Err("Event path is not a project file".into());
    }
    let bytes = ai_game_resources::source::read::<NativePackageFiles>(&path, 256 * 1024, || false)
        .map_err(|error| match error {
            ai_game_resources::source::Error::Io(error) => error.to_string(),
            _ => "Event resource byte budget".into(),
        })?;
    Ok(bytes)
}
pub fn verify(root: &Path, path: &str, animation_id: &str) -> Result<String, String> {
    let bytes = read(root, path, 4 * 1024 * 1024)?;
    let descriptor: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    let import_id = descriptor["importId"]
        .as_str()
        .ok_or("Missing import identity")?;
    let base = format!(
        "models/imports/animation-{}",
        &hash(import_id.as_bytes())[..32]
    );
    let source_limit = match descriptor["schemaVersion"].as_str() {
        Some("1.0.0") if descriptor.get("materialMode").is_none() => 4 * 1024 * 1024,
        Some("1.1.0") if descriptor["materialMode"] == "standard-pbr" => 4 * 1024 * 1024,
        Some("2.0.0")
            if descriptor.get("materialMode").is_none()
                || descriptor["materialMode"] == "standard-pbr" =>
        {
            crate::animation_resource::SOURCE_SAFETY_BYTES
        }
        _ => return Err("Invalid animation snapshot version/material mode".into()),
    };
    if path != format!("{base}/animation.import.json")
        || import_id.len() > 160
        || descriptor["kind"] != "animation-import-snapshot"
        || descriptor["animationId"] != animation_id
        || !descriptor["ticksPerSecond"]
            .as_u64()
            .is_some_and(|v| (1..=1000).contains(&v))
        || !matches!(
            descriptor["missingNormals"].as_str(),
            Some("reject" | "generate-flat")
        )
    {
        return Err("Invalid animation snapshot metadata".into());
    }
    let dependencies = descriptor["dependencies"]
        .as_array()
        .ok_or("Missing snapshot dependencies")?;
    if dependencies.len() > 256 {
        return Err("Snapshot dependency budget".into());
    }
    let mut total = bytes.len();
    let mut paths = BTreeSet::new();
    let mut record = |value: &Value, expected: String, limit: usize| -> Result<(), String> {
        if value["path"] != expected || !paths.insert(expected.clone()) {
            return Err("Unexpected snapshot file path".into());
        }
        let length = value["bytes"].as_u64().ok_or("Invalid snapshot length")?;
        let digest = value["sha256"].as_str().ok_or("Missing snapshot hash")?;
        if length > limit as u64
            || digest.len() != 64
            || !digest
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("Invalid snapshot record".into());
        }
        total = total
            .checked_add(length as usize)
            .filter(|v| *v <= 272 * 1024 * 1024)
            .ok_or("Snapshot total byte budget")?;
        let bytes = read(root, &expected, limit)?;
        if bytes.len() != length as usize || hash(&bytes) != digest {
            return Err("Animation snapshot file changed".into());
        }
        Ok(())
    };
    record(
        &descriptor["source"],
        format!("{base}/source.glb"),
        128 * 1024 * 1024,
    )?;
    record(
        &descriptor["mapping"],
        format!("{base}/identities.json"),
        source_limit,
    )?;
    record(
        &descriptor["animation"],
        format!("{base}/source.animation-source.json"),
        source_limit,
    )?;
    let mut uris = BTreeSet::new();
    for entry in dependencies {
        let uri = entry["sourcePath"]
            .as_str()
            .ok_or("Missing snapshot dependency URI")?;
        if uri.len() > 1024 || !uris.insert(uri) {
            return Err("Invalid dependency URI".into());
        }
        record(
            entry,
            format!("{base}/dependencies/{}", hash(uri.as_bytes())),
            128 * 1024 * 1024,
        )?;
    }
    Ok(hash(&bytes))
}

#[cfg(test)]
mod tests {
    #[test]
    fn snapshot_versions_separate_metadata_and_source_safety() {
        use serde_json::json;
        let root =
            std::env::temp_dir().join(format!("animation-source-envelope-{}", std::process::id()));
        let id = "import:budget-test";
        let base = format!(
            "models/imports/animation-{}",
            &super::hash(id.as_bytes())[..32]
        );
        std::fs::create_dir_all(root.join(&base)).unwrap();
        let write = |name: &str, bytes: &[u8]| {
            let path = format!("{base}/{name}");
            std::fs::write(root.join(&path), bytes).unwrap();
            json!({"path":path,"bytes":bytes.len(),"sha256":super::hash(bytes)})
        };
        let source = write("source.glb", b"source");
        let mapping = write("identities.json", &vec![b' '; 4 * 1024 * 1024 + 1]);
        let animation = write("source.animation-source.json", b"{}");
        let mut descriptor = json!({"schemaVersion":"2.0.0","materialMode":"standard-pbr",
            "kind":"animation-import-snapshot","importId":id,"animationId":"animation:budget-test",
            "ticksPerSecond":60,"missingNormals":"reject","source":source,"mapping":mapping,
            "animation":animation,"dependencies":[],"meshResourceId":"mesh:test","snapshotHash":"0".repeat(64)});
        let path = format!("{base}/animation.import.json");
        let store = |v: &serde_json::Value| {
            std::fs::write(root.join(&path), serde_json::to_vec(v).unwrap()).unwrap()
        };
        store(&descriptor);
        assert!(super::verify(&root, &path, "animation:budget-test").is_ok());
        descriptor["schemaVersion"] = "1.1.0".into();
        store(&descriptor);
        assert!(
            super::verify(&root, &path, "animation:budget-test").is_err(),
            "old envelopes retain their original 4 MiB limit"
        );
        descriptor["schemaVersion"] = "2.0.0".into();
        for mode in [json!(null), json!("unlit")] {
            descriptor["materialMode"] = mode;
            store(&descriptor);
            assert!(super::verify(&root, &path, "animation:budget-test").is_err());
        }
        descriptor.as_object_mut().unwrap().remove("materialMode");
        store(&descriptor);
        assert!(super::verify(&root, &path, "animation:budget-test").is_ok());
        descriptor["mapping"]["sha256"] = "0".repeat(64).into();
        store(&descriptor);
        assert!(super::verify(&root, &path, "animation:budget-test").is_err());
        descriptor["schemaVersion"] = "3.0.0".into();
        store(&descriptor);
        assert!(super::verify(&root, &path, "animation:budget-test").is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    #[ignore = "requires owned imported snapshot fixture"]
    fn verifies_persisted_snapshot() {
        let root = std::path::PathBuf::from(std::env::var("AIGAME_SNAPSHOT_ROOT").unwrap());
        let path = std::env::var("AIGAME_SNAPSHOT_PATH").unwrap();
        let bytes = std::fs::read(root.join(&path)).unwrap();
        let descriptor: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        let id = descriptor["animationId"].as_str().unwrap();
        assert_eq!(
            super::verify(&root, &path, id).unwrap(),
            super::hash(&bytes)
        );
        assert!(super::verify(&root, &path, "animation:wrong").is_err());
        let source_path = root.join(descriptor["source"]["path"].as_str().unwrap());
        let original = std::fs::read(&source_path).unwrap();
        let mut changed = original.clone();
        changed[0] ^= 1;
        std::fs::write(&source_path, changed).unwrap();
        let result = super::verify(&root, &path, id);
        std::fs::write(&source_path, original).unwrap();
        assert!(result.is_err());
        assert!(super::verify(&root, &path, id).is_ok());
    }
}
