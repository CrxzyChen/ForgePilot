//! Package-level admission; PCM decoding and WAV policy belong to Audio Server.
pub(crate) use ai_game_audio::wave::read_wave;
pub(crate) use ai_game_audio::wave::{MAX_DECODED_BYTES, MAX_TOTAL_DECODED_BYTES, decode_wave};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};
pub fn validate(program: &Value, root: &Path) -> Result<usize, String> {
    validate_with_budget(program, root, MAX_DECODED_BYTES, MAX_TOTAL_DECODED_BYTES)
}

fn validate_with_budget(
    program: &Value,
    root: &Path,
    per_resource: u64,
    total: u64,
) -> Result<usize, String> {
    if matches!(
        program["version"].as_str(),
        Some("native-player/15" | "native-player/16")
    ) {
        return crate::audio::delivery_resources::validate(program, root, per_resource, total);
    }
    let mut sources = vec![program];
    if let Some(scenes) = program.get("scene_catalog").and_then(Value::as_object) {
        sources.extend(scenes.values().map(|scene| &scene["native"]));
    }
    let mut paths = BTreeMap::new();
    // Admit each inactive catalog too; valid entry-scene metadata says nothing
    // about the resource declarations in a scene which has not yet been opened.
    for source in sources {
        let catalog = crate::native_resource_validation::catalog(source)?;
        for entry in catalog.values().filter(|entry| entry["kind"] == "audio") {
            let path = entry["projectPath"]
                .as_str()
                .ok_or("NATIVE_RESOURCE_PATH")?;
            let hash = crate::static_mesh_gpu::artifact_hash(Some(entry))?
                .ok_or("RESOURCE_HASH_INVALID")?;
            if paths
                .insert(path.to_owned(), hash.clone())
                .is_some_and(|old| old != hash)
            {
                return Err("NATIVE_AUDIO_RESOURCE_CONFLICT".into());
            }
        }
    }
    if paths.is_empty() {
        return Ok(0);
    }
    let canonical_root = root
        .canonicalize()
        .map_err(|e| format!("NATIVE_AUDIO_ROOT: {e}"))?;
    let mut remaining = total;
    for (project_path, expected) in &paths {
        let (bytes, decoded_bytes) = read_wave::<ai_game_platform_drivers::files::NativeFiles>(
            &canonical_root,
            project_path,
            expected,
            per_resource.min(remaining),
        )?;
        let result = decode_wave(
            bytes,
            decoded_bytes,
            per_resource.min(remaining),
            |_, _, _, _| {},
        )
        .map_err(|e| format!("{e}: {project_path}"))?;
        remaining = remaining
            .checked_sub(result.decoded_samples * 4)
            .ok_or("AUDIO_DECODED_BUDGET_EXCEEDED")?;
    }
    Ok(paths.len())
}

#[cfg(test)]
#[path = "native_audio_validation_tests.rs"]
mod tests;
